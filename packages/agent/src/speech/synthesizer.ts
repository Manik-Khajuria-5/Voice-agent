import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import type { CredentialSource, ProviderCredential } from "./credentials";

export type WordTiming = { word: string; start: number; end: number };

export interface SpeechStream {
  push(text: string): void;
  finish(): void;
  cancel(): void;
  onAudio(handler: (pcm: Buffer) => void): void;
  onWords(handler: (words: WordTiming[]) => void): void;
  readonly done: Promise<void>;
}

export interface SpeechSynthesizer {
  readonly sampleRate: number;
  readonly bytesPerSecond: number;
  start(): SpeechStream;
  close(): void;
}

export type CartesiaOptions = {
  credential: CredentialSource;
  voiceId: string;
  model?: string;
  version?: string;
  sampleRate?: number;
  encoding?: "pcm_s16le" | "pcm_mulaw";
  language?: string;
};

type CartesiaMessage = {
  type: "chunk" | "timestamps" | "done" | "error" | "flush_done";
  context_id?: string;
  data?: string;
  word_timestamps?: { words: string[]; start: number[]; end: number[] };
  message?: string;
  title?: string;
};

type ContextState = {
  audio: ((pcm: Buffer) => void)[];
  words: ((words: WordTiming[]) => void)[];
  resolve: () => void;
  reject: (error: Error) => void;
};

export function toWordTimings(timestamps: {
  words: string[];
  start: number[];
  end: number[];
}): WordTiming[] {
  return timestamps.words.map((word, index) => ({
    word,
    start: timestamps.start[index] ?? 0,
    end: timestamps.end[index] ?? 0,
  }));
}

export class CartesiaSynthesizer implements SpeechSynthesizer {
  readonly sampleRate: number;
  readonly bytesPerSecond: number;
  private socket: WebSocket | null = null;
  private connecting = false;
  private readonly outbox: string[] = [];
  private readonly contexts = new Map<string, ContextState>();

  constructor(private readonly options: CartesiaOptions) {
    this.sampleRate = options.sampleRate ?? 24000;
    this.bytesPerSecond = this.sampleRate * (options.encoding === "pcm_mulaw" ? 1 : 2);
  }

  start(): SpeechStream {
    const contextId = randomUUID();
    const state: ContextState = { audio: [], words: [], resolve: () => {}, reject: () => {} };
    const done = new Promise<void>((resolve, reject) => {
      state.resolve = resolve;
      state.reject = reject;
    });
    this.contexts.set(contextId, state);
    const finishContext = () => {
      this.contexts.delete(contextId);
      state.resolve();
    };
    return {
      push: (text) => this.generate(contextId, text, true),
      finish: () => this.generate(contextId, "", false),
      cancel: () => {
        if (!this.contexts.has(contextId)) return;
        this.write({ context_id: contextId, cancel: true });
        finishContext();
      },
      onAudio: (handler) => state.audio.push(handler),
      onWords: (handler) => state.words.push(handler),
      done,
    };
  }

  close() {
    for (const state of this.contexts.values()) state.resolve();
    this.contexts.clear();
    this.outbox.length = 0;
    this.socket?.close();
    this.socket = null;
  }

  private generate(contextId: string, transcript: string, keepOpen: boolean) {
    if (!this.contexts.has(contextId)) return;
    this.write({
      model_id: this.options.model ?? "sonic-3.6",
      transcript: keepOpen ? `${transcript} ` : transcript,
      voice: { id: this.options.voiceId },
      language: this.options.language ?? "en",
      context_id: contextId,
      output_format: {
        container: "raw",
        encoding: this.options.encoding ?? "pcm_s16le",
        sample_rate: this.sampleRate,
      },
      add_timestamps: true,
      continue: keepOpen,
    });
  }

  private write(message: unknown) {
    const payload = JSON.stringify(message);
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(payload);
      return;
    }
    this.outbox.push(payload);
    this.connect();
  }

  private connect() {
    if (this.socket || this.connecting) return;
    this.connecting = true;
    this.options
      .credential()
      .then((credential) => this.open(credential))
      .catch((error: Error) => this.failAll(error))
      .finally(() => {
        this.connecting = false;
      });
  }

  private open({ kind, value }: ProviderCredential) {
    const version = this.options.version ?? "2026-08-14";
    const url = new URL("wss://api.cartesia.ai/tts/websocket");
    url.searchParams.set("cartesia_version", version);
    if (kind === "token") url.searchParams.set("access_token", value);
    const socket = new WebSocket(url, {
      headers: { "Cartesia-Version": version, ...(kind === "key" ? { "X-API-Key": value } : {}) },
    });
    socket.on("open", () => {
      for (const payload of this.outbox.splice(0)) socket.send(payload);
    });
    socket.on("message", (data) => this.receive(data.toString()));
    socket.on("error", (error) => this.failAll(error));
    socket.on("close", () => {
      if (this.socket === socket) this.socket = null;
      this.failAll(new Error("Cartesia connection closed"));
    });
    this.socket = socket;
  }

  private receive(raw: string) {
    let message: CartesiaMessage;
    try {
      message = JSON.parse(raw) as CartesiaMessage;
    } catch {
      return;
    }
    const state = message.context_id ? this.contexts.get(message.context_id) : undefined;
    if (!state || !message.context_id) return;
    if (message.type === "chunk" && message.data) {
      const pcm = Buffer.from(message.data, "base64");
      for (const handler of state.audio) handler(pcm);
    } else if (message.type === "timestamps" && message.word_timestamps) {
      const words = toWordTimings(message.word_timestamps);
      for (const handler of state.words) handler(words);
    } else if (message.type === "done") {
      this.contexts.delete(message.context_id);
      state.resolve();
    } else if (message.type === "error") {
      this.contexts.delete(message.context_id);
      state.reject(new Error(message.message ?? message.title ?? "Cartesia error"));
    }
  }

  private failAll(error: Error) {
    for (const state of this.contexts.values()) state.reject(error);
    this.contexts.clear();
    this.outbox.length = 0;
  }
}
