import WebSocket from "ws";
import type { CredentialSource } from "./credentials";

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
  credential?: CredentialSource;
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
  const credential = options.credential;
  if (!credential) throw new Error("Deepgram needs a credential");
  return (handlers) => {
    const assembler = new TranscriptAssembler(handlers);
    const pending: Buffer[] = [];
    let closed = false;
    let socket: WebSocket | null = null;

    const keepAlive = setInterval(() => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "KeepAlive" }));
    }, keepAliveMs);

    const attach = (socket: WebSocket) => {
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
    };

    credential()
      .then(({ kind, value }) => {
        if (closed) return;
        socket = new WebSocket(deepgramUrl(options), {
          headers: { authorization: kind === "key" ? `Token ${value}` : `Bearer ${value}` },
        });
        attach(socket);
      })
      .catch((error: Error) => handlers.onError(error));

    return {
      send(audio) {
        if (closed) return;
        if (socket?.readyState === WebSocket.OPEN) socket.send(audio);
        else if (!socket || socket.readyState === WebSocket.CONNECTING) pending.push(audio);
      },
      close() {
        if (closed) return;
        closed = true;
        clearInterval(keepAlive);
        const current = socket;
        if (!current) return;
        if (current.readyState === WebSocket.OPEN) {
          current.send(JSON.stringify({ type: "CloseStream" }));
          setTimeout(() => current.close(), 500).unref();
        } else {
          current.terminate();
        }
      },
    };
  };
}
