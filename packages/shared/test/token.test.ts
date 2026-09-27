import { describe, expect, it } from "vitest";
import { signAgentToken, verifyAgentToken } from "../src/token";

const secret = "s".repeat(40);

describe("agent tokens", () => {
  it("round-trips claims", async () => {
    const token = await signAgentToken({ conversationId: "c1", userId: "u1" }, secret);
    await expect(verifyAgentToken(token, secret)).resolves.toEqual({
      conversationId: "c1",
      userId: "u1",
    });
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signAgentToken({ conversationId: "c1", userId: "u1" }, "o".repeat(40));
    await expect(verifyAgentToken(token, secret)).rejects.toThrow();
  });

  it("rejects an expired token", async () => {
    const token = await signAgentToken({ conversationId: "c1", userId: "u1" }, secret, "-1s");
    await expect(verifyAgentToken(token, secret)).rejects.toThrow();
  });

  it("refuses short secrets", async () => {
    await expect(signAgentToken({ conversationId: "c", userId: "u" }, "short")).rejects.toThrow();
  });
});
