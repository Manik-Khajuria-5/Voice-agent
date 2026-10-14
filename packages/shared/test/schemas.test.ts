import { describe, expect, it } from "vitest";
import { searchRequestSchema, turnSchema, usageReportSchema } from "../src/internal-api";
import { parseClientEvent } from "../src/protocol";

describe("parseClientEvent", () => {
  it("accepts known events", () => {
    expect(parseClientEvent('{"type":"user_text","text":"hi"}')).toEqual({
      type: "user_text",
      text: "hi",
    });
  });

  it("returns null for invalid JSON or unknown types", () => {
    expect(parseClientEvent("not json")).toBeNull();
    expect(parseClientEvent('{"type":"hack"}')).toBeNull();
    expect(parseClientEvent('{"type":"user_text","text":""}')).toBeNull();
  });
});

describe("turnSchema", () => {
  it("fills defaults", () => {
    const turn = turnSchema.parse({
      seq: 0,
      role: "user",
      content: "hello",
      startedAt: "2026-12-07T10:00:00.000Z",
    });
    expect(turn.interrupted).toBe(false);
    expect(turn.endedAt).toBeNull();
  });

  it("rejects system turns from the agent", () => {
    expect(
      turnSchema.safeParse({
        seq: 0,
        role: "system",
        content: "x",
        startedAt: "2026-12-07T10:00:00Z",
      }).success,
    ).toBe(false);
  });

  it("rejects negative sequence numbers", () => {
    expect(
      turnSchema.safeParse({
        seq: -1,
        role: "user",
        content: "x",
        startedAt: "2026-12-07T10:00:00Z",
      }).success,
    ).toBe(false);
  });
});

describe("usageReportSchema", () => {
  it("rejects implausible usage numbers", () => {
    const usage = {
      llmModel: "m",
      llmInputTokens: 1,
      llmOutputTokens: 1,
      sttSeconds: 1,
      ttsCharacters: 1,
    };
    expect(usageReportSchema.safeParse(usage).success).toBe(true);
    expect(usageReportSchema.safeParse({ ...usage, sttSeconds: 1e9 }).success).toBe(false);
  });
});

describe("searchRequestSchema", () => {
  it("accepts a query with an optional date range", () => {
    expect(
      searchRequestSchema.parse({ query: " the book I mentioned ", from: "2026-09-01" }),
    ).toEqual({ query: "the book I mentioned", from: "2026-09-01" });
  });

  it("rejects an empty query and a malformed date", () => {
    expect(searchRequestSchema.safeParse({ query: "  " }).success).toBe(false);
    expect(searchRequestSchema.safeParse({ query: "book", to: "last week" }).success).toBe(false);
  });
});
