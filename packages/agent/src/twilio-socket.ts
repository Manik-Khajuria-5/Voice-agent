import { EventEmitter } from "node:events";
import type { AgentEvent } from "@voice-agent/shared";
import type { RawData, WebSocket } from "ws";

export type TwilioStart = {
  streamSid: string;
  callSid: string;
  customParameters: Record<string, string>;
};

type TwilioFrame =
  | { event: "connected" }
  | { event: "start"; start: TwilioStart }
  | { event: "media"; media: { payload: string; track?: string } }
  | { event: "mark"; mark: { name: string } }
  | { event: "stop" };

export function parseTwilioFrame(data: RawData): TwilioFrame | null {
  try {
    const frame = JSON.parse(data.toString()) as TwilioFrame;
    return typeof frame?.event === "string" ? frame : null;
  } catch {
    return null;
  }
}

export function waitForTwilioStart(socket: WebSocket, timeoutMs = 10_000) {
  return new Promise<TwilioStart | null>((resolve) => {
    const finish = (start: TwilioStart | null) => {
      clearTimeout(timer);
      socket.off("message", onMessage);
      socket.off("close", onClose);
      resolve(start);
    };
    const onMessage = (data: RawData) => {
      const frame = parseTwilioFrame(data);
      if (frame?.event === "start") finish(frame.start);
    };
    const onClose = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    socket.on("message", onMessage);
    socket.on("close", onClose);
  });
}

export class TwilioSocket extends EventEmitter {
  readonly OPEN = 1;

  constructor(
    private readonly socket: WebSocket,
    private readonly streamSid: string,
  ) {
    super();
    socket.on("message", (data) => this.onFrame(data));
    socket.on("close", () => this.emit("close"));
  }

  get readyState(): number {
    return this.socket.readyState;
  }

  send(data: string | Buffer) {
    if (typeof data !== "string") {
      this.write({ event: "media", media: { payload: data.toString("base64") } });
      return;
    }
    const event = JSON.parse(data) as AgentEvent;
    if (event.type === "audio_clear") this.write({ event: "clear" });
  }

  close() {
    this.socket.close();
  }

  private onFrame(data: RawData) {
    const frame = parseTwilioFrame(data);
    if (frame?.event === "media" && (frame.media.track ?? "inbound") === "inbound") {
      this.emit("message", Buffer.from(frame.media.payload, "base64"), true);
    } else if (frame?.event === "stop") {
      this.socket.close();
    }
  }

  private write(frame: Record<string, unknown>) {
    if (this.socket.readyState !== this.OPEN) return;
    this.socket.send(JSON.stringify({ ...frame, streamSid: this.streamSid }));
  }
}
