import { describe, expect, it } from "vitest";
import { turnSchema } from "../src/internal-api";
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
