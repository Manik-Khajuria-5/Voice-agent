import { type AgentEvent, type ClientEvent, parseClientEvent } from "@voice-agent/shared";
import type { WebSocket } from "ws";
import type { BackendClient } from "./backend-client";
import { ContextManager } from "./context-manager";
import type { ReplyStream, Responder } from "./responder";

export class Session {
  private context: ContextManager | null = null;
  private current: ReplyStream | null = null;
  private queue: Promise<void> = Promise.resolve();
  private ended = false;

  constructor(
    private readonly socket: WebSocket,
    private readonly backend: BackendClient,
    private readonly responder: Responder,
  ) {}

  async start() {
    const conversation = await this.backend.getContext();
    this.context = new ContextManager(conversation);
    this.socket.on("message", (data) => {
      const event = parseClientEvent(data.toString());
      if (!event) {
        this.send({ type: "error", message: "invalid event" });
        return;
      }
      if (event.type !== "end") this.current?.abort();
      this.queue = this.queue.then(() => this.handle(event));
    });
    this.socket.on("close", () => void this.end("client_disconnected"));
    this.send({ type: "ready", conversationId: conversation.conversationId, audio: null });
  }

  private async handle(event: ClientEvent) {
    if (event.type === "end") await this.end("user_ended");
    if (event.type === "user_text") await this.onUserText(event.text);
  }

  private async onUserText(text: string) {
    const context = this.context;
    if (!context || this.ended) return;
    const turn = context.addTurn("user", text);
    this.backend.saveTurn(turn);
    this.send({ type: "transcript", role: "user", seq: turn.seq, text, final: true });
    await this.respond(context);
  }

  private async respond(context: ContextManager) {
    const startedAt = new Date();
    const seq = context.reserveSeq();
    const stream = this.responder.reply(context.systemPrompt(), context.messages());
    this.current = stream;
    stream.onText((delta) => this.send({ type: "assistant_delta", seq, text: delta }));
    try {
      const reply = await stream.done;
      if (reply.text.length === 0) return;
      const turn = context.addTurn("assistant", reply.text, {
        interrupted: reply.interrupted,
        startedAt,
      });
      this.backend.saveTurn(turn);
      this.send({
        type: "assistant_done",
        seq: turn.seq,
        text: reply.text,
        interrupted: reply.interrupted,
      });
    } catch (error) {
      console.error("reply failed:", error);
      this.send({ type: "error", message: "The assistant could not reply. Please try again." });
    } finally {
      if (this.current === stream) this.current = null;
    }
  }

  private async end(reason: string) {
    if (this.ended) return;
    this.ended = true;
    this.current?.abort();
    try {
      await this.backend.end(reason);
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
