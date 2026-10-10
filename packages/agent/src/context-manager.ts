import type { ConversationContext, Turn } from "@voice-agent/shared";

export type ChatMessage = { role: "user" | "assistant"; content: string };

export type ContextManagerOptions = {
  tokenBudget?: number;
  basePrompt?: string;
  now?: () => Date;
};

export const defaultBasePrompt = [
  "You are a friendly, helpful voice assistant talking with the user in real time.",
  "Your replies are spoken aloud, so keep them short and conversational: usually one to three sentences.",
  "Never use markdown, lists, emoji or symbols that cannot be read aloud.",
  "When the user refers to something from an earlier conversation that is not in your context, search your past conversations before answering.",
  "If you still do not know something about the user or a past conversation, say so instead of guessing.",
  "When you use a tool, you may say a brief sentence first. If no tool can express what the user asked for, say so instead of guessing. Do not include internal or system XML tags in your response.",
].join(" ");

const interruptedMarker = " [interrupted by the user]";

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export class ContextManager {
  private readonly turns: Turn[] = [];
  private nextSeq = 0;
  private readonly tokenBudget: number;
  private readonly basePrompt: string;
  private readonly now: () => Date;

  constructor(
    private readonly context: ConversationContext,
    options: ContextManagerOptions = {},
  ) {
    this.tokenBudget = options.tokenBudget ?? 6000;
    this.basePrompt = options.basePrompt ?? defaultBasePrompt;
    this.now = options.now ?? (() => new Date());
  }

  addTurn(
    role: "user" | "assistant",
    content: string,
    details: { interrupted?: boolean; startedAt?: Date } = {},
  ): Turn {
    const turn: Turn = {
      seq: this.nextSeq++,
      role,
      content,
      interrupted: details.interrupted ?? false,
      startedAt: (details.startedAt ?? this.now()).toISOString(),
      endedAt: this.now().toISOString(),
    };
    this.turns.push(turn);
    return turn;
  }

  reserveSeq(): number {
    return this.nextSeq;
  }

  get history(): readonly Turn[] {
    return this.turns;
  }

  systemPrompt(): string {
    const sections = [this.basePrompt, `The user's name is ${this.context.user.name}.`];
    if (this.context.memories.length > 0) {
      sections.push(
        `Things you remember about the user:\n${this.context.memories.map((fact) => `- ${fact}`).join("\n")}`,
      );
    }
    if (this.context.recentSummaries.length > 0) {
      const summaries = this.context.recentSummaries.map(
        (entry) =>
          `- ${entry.startedAt.slice(0, 10)}${entry.title ? ` (${entry.title})` : ""}: ${entry.summary}`,
      );
      sections.push(`Summaries of your recent conversations:\n${summaries.join("\n")}`);
    }
    return sections.join("\n\n");
  }

  messages(): ChatMessage[] {
    let remaining = this.tokenBudget - estimateTokens(this.systemPrompt());
    const selected: ChatMessage[] = [];
    for (let index = this.turns.length - 1; index >= 0; index--) {
      const turn = this.turns[index];
      if (!turn || turn.role === "system") continue;
      const content = turn.interrupted ? `${turn.content}${interruptedMarker}` : turn.content;
      const cost = estimateTokens(content);
      if (cost > remaining && selected.length > 0) break;
      remaining -= cost;
      selected.unshift({ role: turn.role, content });
    }
    return normalize(selected);
  }
}

function normalize(messages: ChatMessage[]): ChatMessage[] {
  const merged: ChatMessage[] = [];
  for (const message of messages) {
    const previous = merged.at(-1);
    if (previous && previous.role === message.role) {
      previous.content = `${previous.content}\n${message.content}`;
    } else {
      merged.push({ ...message });
    }
  }
  while (merged[0]?.role === "assistant") merged.shift();
  return merged;
}
