import Anthropic from "@anthropic-ai/sdk";
import type { ChatMessage } from "./context-manager";
import type { AgentTool } from "./past-search";

export type TokenUsage = { inputTokens: number; outputTokens: number };

export type Reply = { text: string; interrupted: boolean; usage?: TokenUsage };

export type ReplyStream = {
  onText: (handler: (delta: string) => void) => void;
  done: Promise<Reply>;
  abort: () => void;
};

export interface Responder {
  readonly model?: string;
  reply(system: string, messages: ChatMessage[], tools?: AgentTool[]): ReplyStream;
}

const refusalReply = "Sorry, I can't help with that one.";
const maxToolRounds = 3;

export class ClaudeResponder implements Responder {
  constructor(
    private readonly client: Anthropic = new Anthropic(),
    readonly model: string = process.env.AGENT_MODEL ?? "claude-haiku-5-5",
  ) {}

  reply(system: string, messages: ChatMessage[], tools: AgentTool[] = []): ReplyStream {
    const handlers: ((delta: string) => void)[] = [];
    let text = "";
    let aborted = false;
    let current: { abort: () => void } | null = null;
    const usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
    const emit = (delta: string) => {
      text += delta;
      for (const handler of handlers) handler(delta);
    };

    const run = async (): Promise<Reply> => {
      const history: Anthropic.MessageParam[] = [...messages];
      for (let round = 0; round <= maxToolRounds; round++) {
        const offerTools = tools.length > 0 && round < maxToolRounds;
        const stream = this.client.messages.stream({
          model: this.model,
          max_tokens: 2048,
          thinking: { type: "disabled" },
          output_config: { effort: "low" },
          system,
          messages: history,
          ...(offerTools ? { tools: tools.map((tool) => tool.definition) } : {}),
        });
        current = stream;
        const roundStart = text.length;
        stream.on("text", (delta) => {
          emit(
            text.length > 0 && text.length === roundStart && !/\s$/.test(text)
              ? ` ${delta}`
              : delta,
          );
        });
        const message = await stream.finalMessage();
        usage.inputTokens +=
          message.usage.input_tokens +
          (message.usage.cache_creation_input_tokens ?? 0) +
          (message.usage.cache_read_input_tokens ?? 0);
        usage.outputTokens += message.usage.output_tokens;
        if (message.stop_reason === "refusal") {
          if (text.length === 0) emit(refusalReply);
          return { text, interrupted: false, usage };
        }
        const calls = message.content.filter(
          (block): block is Anthropic.ToolUseBlock => block.type === "tool_use",
        );
        if (message.stop_reason !== "tool_use" || calls.length === 0) {
          return { text, interrupted: false, usage };
        }
        const filler = tools.find((tool) => tool.definition.name === calls[0]?.name)?.filler;
        if (text.length === roundStart && filler) emit(text.length > 0 ? ` ${filler}` : filler);
        history.push({ role: "assistant", content: message.content });
        history.push({ role: "user", content: await runTools(tools, calls) });
        if (aborted) return { text, interrupted: true, usage };
      }
      return { text, interrupted: false, usage };
    };

    const done = run().catch((error: unknown): Reply => {
      if (aborted || error instanceof Anthropic.APIUserAbortError)
        return { text, interrupted: true, usage };
      throw error;
    });

    return {
      onText: (handler) => handlers.push(handler),
      done,
      abort: () => {
        aborted = true;
        current?.abort();
      },
    };
  }
}

async function runTools(
  tools: AgentTool[],
  calls: Anthropic.ToolUseBlock[],
): Promise<Anthropic.ToolResultBlockParam[]> {
  return Promise.all(
    calls.map(async (call): Promise<Anthropic.ToolResultBlockParam> => {
      const tool = tools.find((candidate) => candidate.definition.name === call.name);
      try {
        if (!tool) throw new Error(`Unknown tool ${call.name}`);
        return { type: "tool_result", tool_use_id: call.id, content: await tool.run(call.input) };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Tool failed";
        return { type: "tool_result", tool_use_id: call.id, is_error: true, content: message };
      }
    }),
  );
}
