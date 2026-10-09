import { describe, expect, it } from "vitest";
import { chunkTurns } from "../lib/chunking";

describe("chunkTurns", () => {
  it("labels turns and skips system messages", () => {
    const chunks = chunkTurns([
      { role: "system", content: "hidden" },
      { role: "user", content: "I am reading Dune." },
      { role: "assistant", content: "Great choice." },
    ]);
    expect(chunks).toEqual(["User: I am reading Dune.\nAssistant: Great choice."]);
  });

  it("splits long conversations and repeats the last turn for context", () => {
    const turns = Array.from({ length: 6 }, (_, index) => ({
      role: index % 2 === 0 ? ("user" as const) : ("assistant" as const),
      content: `turn ${index} ${"x".repeat(40)}`,
    }));
    const chunks = chunkTurns(turns, 120);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(120);
    const [first, second] = chunks;
    expect(second?.startsWith(first?.split("\n").at(-1) ?? "")).toBe(true);
  });
});
