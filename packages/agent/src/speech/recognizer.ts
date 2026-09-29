import WebSocket from "ws";

export type RecognizerHandlers = {
  onPartial: (text: string) => void;
  onUtterance: (text: string) => void;
  onError: (error: Error) => void;
};

export interface SpeechRecognizer {
  send(audio: Buffer): void;
  close(): void;
}

export type RecognizerFactory = (handlers: RecognizerHandlers) => SpeechRecognizer;

type DeepgramMessage =
  | {
      type: "Results";
      is_final?: boolean;
      speech_final?: boolean;
      channel?: { alternatives?: { transcript?: string }[] };
    }
  | { type: "UtteranceEnd" }
  | { type: "SpeechStarted" }
  | { type: "Error"; description?: string; message?: string }
  | { type: "Metadata" };

export class TranscriptAssembler {
  private finalized: string[] = [];

  constructor(private readonly handlers: Pick<RecognizerHandlers, "onPartial" | "onUtterance">) {}

  handle(message: DeepgramMessage) {
    if (message.type === "UtteranceEnd") {
      this.emitUtterance();
      return;
    }
    if (message.type !== "Results") return;
    const text = message.channel?.alternatives?.[0]?.transcript?.trim() ?? "";
    if (message.is_final) {
      if (text) this.finalized.push(text);
      if (message.speech_final) {
        this.emitUtterance();
        return;
      }
    }
    const partial = [...this.finalized, message.is_final ? "" : text].join(" ").trim();
    if (partial) this.handlers.onPartial(partial);
  }

  private emitUtterance() {
    const text = this.finalized.join(" ").trim();
    this.finalized = [];
    if (text) this.handlers.onUtterance(text);
  }
}

export type DeepgramOptions = {
  apiKey: string;
  model?: string;
  sampleRate?: number;
  encoding?: "linear16" | "mulaw";
  endpointingMs?: number;
};

const keepAliveMs = 8000;

export function deepgramUrl(options: DeepgramOptions): string {
  const params = new URLSearchParams({
    model: options.model ?? "nova-3",
    encoding: options.encoding ?? "linear16",
    sample_rate: String(options.sampleRate ?? 16000),
    channels: "1",
    interim_results: "true",
    smart_format: "true",
    endpointing: String(options.endpointingMs ?? 300),
    utterance_end_ms: "1000",
    vad_events: "true",
  });
  return `wss://api.deepgram.com/v1/listen?${params}`;
}

export function createDeepgramRecognizer(options: DeepgramOptions): RecognizerFactory {
  return (handlers) => {
    const socket = new WebSocket(deepgramUrl(options), {
      headers: { authorization: `Token ${options.apiKey}` },
    });
    const assembler = new TranscriptAssembler(handlers);
    const pending: Buffer[] = [];
    let closed = false;

    const keepAlive = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "KeepAlive" }));
    }, keepAliveMs);

    socket.on("open", () => {
      for (const chunk of pending.splice(0)) socket.send(chunk);
    });
    socket.on("message", (data, isBinary) => {
      if (isBinary) return;
      try {
        const message = JSON.parse(data.toString()) as DeepgramMessage;
        if (message.type === "Error") {
          handlers.onError(new Error(message.description ?? message.message ?? "Deepgram error"));
          return;
        }
        assembler.handle(message);
      } catch (error) {
        handlers.onError(error as Error);
      }
    });
    socket.on("error", (error) => handlers.onError(error));
    socket.on("close", () => clearInterval(keepAlive));

    return {
      send(audio) {
        if (closed) return;
        if (socket.readyState === WebSocket.OPEN) socket.send(audio);
        else if (socket.readyState === WebSocket.CONNECTING) pending.push(audio);
      },
      close() {
        if (closed) return;
        closed = true;
        clearInterval(keepAlive);
        if (socket.readyState === WebSocket.OPEN) {
          socket.send(JSON.stringify({ type: "CloseStream" }));
          setTimeout(() => socket.close(), 500).unref();
        } else {
          socket.terminate();
        }
      },
    };
  };
}
