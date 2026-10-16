import { generateKeyPairSync } from "node:crypto";
import {
  importTicketSigningKey,
  signConnectionTicket,
  ticketPublicJwk,
  verifyAgentToken,
} from "@voice-agent/shared";
import { describe, expect, it } from "vitest";
import { createTicketVerifier } from "../src/authorize";

const { privateKey } = generateKeyPairSync("ed25519");
const signingJwk = JSON.stringify(privateKey.export({ format: "jwk" }));
const ticketVerifyKey = ticketPublicJwk(signingJwk);
const secret = "s".repeat(40);
const sandboxSession = { token: "internal", conversationId: "c1", userId: "u1" };

async function ticket(conversationId = "c1", channel: "web" | "phone" = "web", userId = "u1") {
  const key = await importTicketSigningKey(signingJwk);
  return signConnectionTicket({ conversationId, userId, channel }, key, 60);
}

describe("ticket verifier", () => {
  it("accepts a valid ticket once and hands out the sandbox credential", async () => {
    const verify = createTicketVerifier({
      ticketVerifyKey,
      sandboxSession,
      tokenSecret: undefined,
    });
    const value = await ticket();
    await expect(verify(value, "web")).resolves.toEqual({
      conversationId: "c1",
      userId: "u1",
      internalToken: "internal",
    });
    await expect(verify(value, "web")).resolves.toBeNull();
  });

  it("lets only one of two concurrent uses through", async () => {
    const verify = createTicketVerifier({
      ticketVerifyKey,
      sandboxSession,
      tokenSecret: undefined,
    });
    const value = await ticket();
    const results = await Promise.all([verify(value, "web"), verify(value, "web")]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });

  it("rejects tickets for another conversation, user or channel", async () => {
    const verify = createTicketVerifier({
      ticketVerifyKey,
      sandboxSession,
      tokenSecret: undefined,
    });
    await expect(verify(await ticket("c2"), "web")).resolves.toBeNull();
    await expect(verify(await ticket("c1", "web", "u2"), "web")).resolves.toBeNull();
    await expect(verify(await ticket("c1", "phone"), "web")).resolves.toBeNull();
    await expect(verify(await ticket("c1", "web"), "phone")).resolves.toBeNull();
  });

  it("rejects missing, malformed and internal tokens", async () => {
    const verify = createTicketVerifier({
      ticketVerifyKey,
      sandboxSession,
      tokenSecret: undefined,
    });
    await expect(verify(undefined, "web")).resolves.toBeNull();
    await expect(verify("not-a-jwt", "web")).resolves.toBeNull();
    await expect(verify("internal", "web")).resolves.toBeNull();
  });

  it("rejects an expired ticket", async () => {
    const verify = createTicketVerifier({
      ticketVerifyKey,
      sandboxSession,
      tokenSecret: undefined,
    });
    const key = await importTicketSigningKey(signingJwk);
    const value = await signConnectionTicket(
      { conversationId: "c1", userId: "u1", channel: "web" },
      key,
      1,
    );
    await new Promise((resolve) => setTimeout(resolve, 2100));
    await expect(verify(value, "web")).resolves.toBeNull();
  });

  it("mints a scoped internal token in local mode", async () => {
    const verify = createTicketVerifier({
      ticketVerifyKey,
      sandboxSession: undefined,
      tokenSecret: secret,
    });
    const result = await verify(await ticket("c9", "web", "u9"), "web");
    expect(result?.conversationId).toBe("c9");
    await expect(verifyAgentToken(result?.internalToken ?? "", secret)).resolves.toEqual({
      conversationId: "c9",
      userId: "u9",
    });
  });
});
