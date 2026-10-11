import type { ConversationContext } from "@voice-agent/shared";
import { describe, expect, it } from "vitest";
import { ContextManager } from "../src/context-manager";

const conversation: ConversationContext = {
  conversationId: "c1",
  user: { id: "u1", name: "Manik" },
  memories: ["Prefers short answers"],
  maxDurationSec: null,
  recentSummaries: [
    {
      startedAt: "2026-12-05T09:00:00.000Z",
      title: "Interview prep",
      summary: "Practised questions.",
    },
  ],
};

describe("ContextManager", () => {
  it("includes name, memories and summaries in the system prompt", () => {
    const prompt = new ContextManager(conversation).systemPrompt();
    expect(prompt).toContain("Manik");
    expect(prompt).toContain("- Prefers short answers");
    expect(prompt).toContain("2026-12-05 (Interview prep): Practised questions.");
  });

  it("assigns increasing sequence numbers", () => {
    const context = new ContextManager(conversation);
    expect(context.addTurn("user", "a").seq).toBe(0);
    expect(context.addTurn("assistant", "b").seq).toBe(1);
    expect(context.reserveSeq()).toBe(2);
  });

  it("marks interrupted replies", () => {
    const context = new ContextManager(conversation);
    context.addTurn("user", "tell me a story");
    context.addTurn("assistant", "Once upon", { interrupted: true });
    expect(context.messages().at(-1)?.content).toBe("Once upon [interrupted by the user]");
  });

  it("drops the oldest turns when over budget and starts with a user turn", () => {
    const context = new ContextManager(conversation, { tokenBudget: 400 });
    for (let index = 0; index < 20; index++) {
      context.addTurn("user", `question ${index} ${"x".repeat(80)}`);
      context.addTurn("assistant", `answer ${index} ${"y".repeat(80)}`);
    }
    const messages = context.messages();
    expect(messages.length).toBeLessThan(40);
    expect(messages[0]?.role).toBe("user");
    expect(messages.at(-1)?.content).toContain("answer 19");
  });

  it("merges consecutive turns from the same role", () => {
    const context = new ContextManager(conversation);
    context.addTurn("user", "first");
    context.addTurn("user", "second");
    expect(context.messages()).toEqual([{ role: "user", content: "first\nsecond" }]);
  });
});
