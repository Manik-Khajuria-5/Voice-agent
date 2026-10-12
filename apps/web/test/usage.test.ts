import { describe, expect, it } from "vitest";
import { agentUsageRows, platformUsageRows } from "../lib/usage";

describe("usage pricing", () => {
  it("prices agent usage and drops empty meters", () => {
    const rows = agentUsageRows({
      llmModel: "claude-haiku-5-5",
      llmInputTokens: 2_000_000,
      llmOutputTokens: 0,
      sttSeconds: 120,
      ttsCharacters: 0,
    });
    expect(rows.map((row) => row.kind)).toEqual(["llm", "stt"]);
    expect(rows[0]?.costUsd).toBeCloseTo(0.2);
  });

  it("bills sandbox time and rounds phone minutes up", () => {
    const rows = platformUsageRows({ durationSec: 61, channel: "phone_in", sandboxId: "sbx" });
    expect(rows.map((row) => [row.kind, row.quantity])).toEqual([
      ["e2b", 61],
      ["twilio", 2],
    ]);
    expect(platformUsageRows({ durationSec: 61, channel: "web", sandboxId: null })).toEqual([]);
  });
});
