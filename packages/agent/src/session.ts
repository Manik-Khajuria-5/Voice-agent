import { type AgentEvent, parseClientEvent, type UsageReport } from "@voice-agent/shared";
import type { RawData } from "ws";
import type { BackendClient } from "./backend-client";
import { ContextManager } from "./context-manager";
import { formatResults, PastConversationSearch } from "./past-search";
import type { ReplyStream, Responder } from "./responder";
import { PlaybackTracker } from "./speech/playback-tracker";
import type { RecognizerFactory, SpeechRecognizer } from "./speech/recognizer";
import { SentenceChunker } from "./speech/sentence-chunker";
import type { SpeechStream, SpeechSynthesizer } from "./speech/synthesizer";

export type VoiceServices = {
  inputSampleRate: number;
  inputBytesPerSample?: number;
  createRecognizer: RecognizerFactory;
  createSynthesizer: () => SpeechSynthesizer;
};

export interface SessionSocket {
  readonly readyState: number;
  readonly OPEN: number;
  send(data: string | Buffer): void;
  close(): void;
  on(event: "message", listener: (data: RawData, isBinary: boolean) => void): unknown;
  on(event: "close", listener: () => void): unknown;
}

export type SessionOptions = {
  greeting?: (name: string) => string;
  reconnectGraceMs?: number;
};

type ActiveReply = { cancel: () => void };

const bargeInWords = 2;

function staticReply(text: string): ReplyStream {
  const handlers: ((delta: string) => void)[] = [];
  const done = Promise.resolve().then(() => {
    for (const handler of handlers) handler(text);
    return { text, interrupted: false };
  });
  return { onText: (handler) => handlers.push(handler), done, abort: () => {} };
}

function toBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data);
  return Buffer.from(data);
}

export class Session {
  private context: ContextManager | null = null;
  private active: ActiveReply | null = null;
  private queue: Promise<void> = Promise.resolve();
  private ended = false;
  private recognizer: SpeechRecognizer | null = null;
  private readonly synthesizer: SpeechSynthesizer | null;
  private voiceMode = false;
  private stopHeartbeat: (() => void) | null = null;
  private timeLimit: NodeJS.Timeout | null = null;
  private audioBytesIn = 0;
  private readonly usage: Omit<UsageReport, "sttSeconds"> = {
    llmModel: "unknown",
    llmInputTokens: 0,
    llmOutputTokens: 0,
    ttsCharacters: 0,
  };
  private readonly pastSearch: PastConversationSearch;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private conversationId = "";

  constructor(
    private socket: SessionSocket,
    private readonly backend: BackendClient,
    private readonly responder: Responder,
    private readonly voice?: VoiceServices,
    private readonly options: SessionOptions = {},
  ) {
    this.synthesizer = voice?.createSynthesizer() ?? null;
    this.pastSearch = new PastConversationSearch(backend);
  }

  async start() {
    const conversation = await this.backend.getContext();
    this.context = new ContextManager(conversation);
    this.stopHeartbeat = this.backend.startHeartbeat();
    if (conversation.maxDurationSec !== null) {
      this.timeLimit = setTimeout(
        () => this.enqueue(() => this.end("time_limit")),
        Math.max(1, conversation.maxDurationSec) * 1000,
      );
      this.timeLimit.unref?.();
    }
    this.conversationId = conversation.conversationId;
    this.bind(this.socket);
    this.sendReady();
    const greeting = this.options.greeting?.(conversation.user.name);
    if (greeting && this.synthesizer) {
      this.voiceMode = true;
      const context = this.context;
      this.enqueue(() => this.respond(context, staticReply(greeting)));
    }
  }

  get isEnded() {
    return this.ended;
  }

  attach(socket: SessionSocket) {
    if (this.ended) {
      socket.close();
      return;
    }
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    const previous = this.socket;
    this.socket = socket;
    if (previous.readyState === previous.OPEN) previous.close();
    this.bind(socket);
    this.sendReady();
  }

  private bind(socket: SessionSocket) {
    socket.on("message", (data, isBinary) => {
      if (socket !== this.socket) return;
      if (isBinary) {
        this.onAudio(toBuffer(data));
        return;
      }
      const event = parseClientEvent(data.toString());
      if (!event) this.send({ type: "error", message: "invalid event" });
      else if (event.type === "interrupt") this.interrupt();
      else if (event.type === "end") this.enqueue(() => this.end("user_ended"));
      else this.submitUserText(event.text);
    });
    socket.on("close", () => {
      if (socket === this.socket) this.onDisconnect();
    });
  }

  private onDisconnect() {
    const graceMs = this.options.reconnectGraceMs ?? 0;
    if (graceMs <= 0 || this.ended) {
      void this.end("client_disconnected");
      return;
    }
    this.interrupt();
    this.reconnectTimer = setTimeout(() => void this.end("client_disconnected"), graceMs);
    this.reconnectTimer.unref?.();
  }

  private sendReady() {
    const audio =
      this.voice && this.synthesizer
        ? {
            inputSampleRate: this.voice.inputSampleRate,
            outputSampleRate: this.synthesizer.sampleRate,
          }
        : null;
    this.send({ type: "ready", conversationId: this.conversationId, audio });
  }

  private enqueue(task: () => Promise<void>) {
    this.queue = this.queue.then(task);
  }

  private interrupt() {
    const active = this.active;
    this.active = null;
    active?.cancel();
  }

  private submitUserText(text: string) {
    this.interrupt();
    this.enqueue(() => this.onUserText(text));
  }

  private onAudio(audio: Buffer) {
    if (!this.voice || this.ended) return;
    this.voiceMode = true;
    this.recognizer ??= this.voice.createRecognizer({
      onPartial: (text) => this.onPartial(text),
      onUtterance: (text) => this.submitUserText(text),
      onError: (error) => console.error("speech recognition failed:", error),
    });
    this.audioBytesIn += audio.length;
    this.recognizer.send(audio);
  }

  private onPartial(text: string) {
    this.send({ type: "user_partial", text });
    this.pastSearch.prefetch(text);
    if (this.active && text.split(/\s+/).length >= bargeInWords) this.interrupt();
  }

  private async onUserText(text: string) {
    const context = this.context;
    if (!context || this.ended) return;
    const turn = context.addTurn("user", text);
    this.backend.saveTurn(turn);
    this.send({ type: "transcript", role: "user", seq: turn.seq, text, final: true });
    await this.respond(context);
  }

  private async respond(context: ContextManager, preset?: ReplyStream) {
    const startedAt = new Date();
    const seq = context.reserveSeq();
    const stream =
      preset ??
      this.responder.reply(await this.promptWithRecall(context), context.messages(), [
        this.pastSearch.tool,
      ]);
    const speech = this.voiceMode && this.synthesizer ? this.synthesizer.start() : null;
    const playback = new PlaybackTracker(this.synthesizer?.bytesPerSecond ?? 1);
    const chunker = new SentenceChunker();
    let cancelled = false;
    let stopWaiting = () => {};
    const reply: ActiveReply = {
      cancel: () => {
        cancelled = true;
        stream.abort();
        speech?.cancel();
        if (playback.started) this.send({ type: "audio_clear" });
        stopWaiting();
      },
    };
    this.active = reply;
    stream.onText((delta) => {
      this.send({ type: "assistant_delta", seq, text: delta });
      if (speech && !cancelled) {
        for (const sentence of chunker.push(delta)) this.speak(speech, sentence);
      }
    });
    speech?.onAudio((pcm) => {
      if (cancelled) return;
      playback.addAudio(pcm.length);
      if (this.socket.readyState === this.socket.OPEN) this.socket.send(pcm);
    });
    speech?.onWords((words) => playback.addWords(words));

    try {
      const result = await stream.done;
      if (result.usage) {
        this.usage.llmModel = this.responder.model ?? "unknown";
        this.usage.llmInputTokens += result.usage.inputTokens;
        this.usage.llmOutputTokens += result.usage.outputTokens;
      }
      let text = result.text;
      let interrupted = result.interrupted || cancelled;
      if (speech) {
        await this.finishSpeech(speech, chunker, () => cancelled);
        if (!cancelled) {
          await new Promise<void>((resolve) => {
            const timer = setTimeout(resolve, playback.remainingMs());
            stopWaiting = () => {
              clearTimeout(timer);
              resolve();
            };
          });
        }
        interrupted = cancelled;
        if (cancelled) text = playback.spokenText(result.text);
      }
      if (text.length === 0) return;
      const turn = context.addTurn("assistant", text, { interrupted, startedAt });
      this.backend.saveTurn(turn);
      this.send({ type: "assistant_done", seq: turn.seq, text, interrupted });
    } catch (error) {
      speech?.cancel();
      console.error("reply failed:", error);
      this.send({ type: "error", message: "The assistant could not reply. Please try again." });
    } finally {
      if (this.active === reply) this.active = null;
    }
  }

  private speak(speech: SpeechStream, text: string) {
    this.usage.ttsCharacters += text.length;
    speech.push(text);
  }

  private usageReport(): UsageReport {
    const bytesPerSecond =
      (this.voice?.inputSampleRate ?? 16000) * (this.voice?.inputBytesPerSample ?? 2);
    return {
      ...this.usage,
      sttSeconds: Math.round((this.audioBytesIn / bytesPerSecond) * 10) / 10,
    };
  }

  private async promptWithRecall(context: ContextManager) {
    const prompt = context.systemPrompt();
    const recalled = await this.pastSearch.takePrefetched();
    if (recalled.length === 0) return prompt;
    return `${prompt}\n\nExcerpts from past conversations that may answer the user:\n${formatResults(recalled)}`;
  }

  private async finishSpeech(
    speech: SpeechStream,
    chunker: SentenceChunker,
    isCancelled: () => boolean,
  ) {
    if (!isCancelled()) {
      const rest = chunker.flush();
      if (rest) this.speak(speech, rest);
      speech.finish();
    }
    try {
      await speech.done;
    } catch (error) {
      console.error("speech synthesis failed:", error);
      this.send({ type: "error", message: "Voice output failed for this reply." });
    }
  }

  private async end(reason: string) {
    if (this.ended) return;
    this.ended = true;
    this.stopHeartbeat?.();
    if (this.timeLimit) clearTimeout(this.timeLimit);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.interrupt();
    this.recognizer?.close();
    this.synthesizer?.close();
    try {
      await this.backend.end(reason, this.usageReport());
    } catch (error) {
      console.error("failed to end conversation:", error);
    }
    this.send({ type: "ended", reason });
    this.socket.close();
  }

  private send(event: AgentEvent) {
    if (this.socket.readyState === this.socket.OPEN) this.socket.send(JSON.stringify(event));
  }
}
