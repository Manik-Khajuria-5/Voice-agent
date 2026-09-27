import Anthropic from "@anthropic-ai/sdk";
import type { ChatMessage } from "./context-manager";

export type Reply = { text: string; interrupted: boolean };

export type ReplyStream = {
  onText: (handler: (delta: string) => void) => void;
  done: Promise<Reply>;
  abort: () => void;
};

export interface Responder {
  reply(system: string, messages: ChatMessage[]): ReplyStream;
}

const refusalReply = "Sorry, I can't help with that one.";

export class ClaudeResponder implements Responder {
  constructor(
    private readonly client: Anthropic = new Anthropic(),
    private readonly model: string = process.env.AGENT_MODEL ?? "claude-haiku-5-5",
  ) {}

  reply(system: string, messages: ChatMessage[]): ReplyStream {
    const stream = this.client.messages.stream({
      model: this.model,
      max_tokens: 2048,
      thinking: { type: "disabled" },
      output_config: { effort: "low" },
      system,
      messages,
    });
    let text = "";
    const handlers: ((delta: string) => void)[] = [];
    stream.on("text", (delta) => {
      text += delta;
      for (const handler of handlers) handler(delta);
    });

    const done = stream.finalMessage().then(
      (message): Reply => {
        if (message.stop_reason === "refusal" && text.length === 0) {
          for (const handler of handlers) handler(refusalReply);
          return { text: refusalReply, interrupted: false };
        }
        return { text, interrupted: false };
      },
      (error: unknown): Reply => {
        if (error instanceof Anthropic.APIUserAbortError) return { text, interrupted: true };
        throw error;
      },
    );

    return {
      onText: (handler) => handlers.push(handler),
      done,
      abort: () => stream.abort(),
    };
  }
}
