import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  importTicketSigningKey,
  importTicketVerifyKey,
  signAgentToken,
  signConnectionTicket,
  ticketPublicJwk,
  verifyAgentToken,
  verifyConnectionTicket,
} from "../src/token";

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

function ticketKeys() {
  const { privateKey } = generateKeyPairSync("ed25519");
  const signing = JSON.stringify(privateKey.export({ format: "jwk" }));
  return { signing, verify: ticketPublicJwk(signing) };
}

const claims = { conversationId: "c1", userId: "u1", channel: "web" as const };

describe("connection tickets", () => {
  it("round-trips claims with a unique id", async () => {
    const keys = ticketKeys();
    const signingKey = await importTicketSigningKey(keys.signing);
    const verifyKey = await importTicketVerifyKey(keys.verify);
    const first = await verifyConnectionTicket(
      await signConnectionTicket(claims, signingKey, 60),
      verifyKey,
    );
    const second = await verifyConnectionTicket(
      await signConnectionTicket(claims, signingKey, 60),
      verifyKey,
    );
    expect(first).toMatchObject(claims);
    expect(first.ticketId).not.toBe(second.ticketId);
  });

  it("rejects a ticket from another key pair", async () => {
    const ticket = await signConnectionTicket(
      claims,
      await importTicketSigningKey(ticketKeys().signing),
      60,
    );
    await expect(
      verifyConnectionTicket(ticket, await importTicketVerifyKey(ticketKeys().verify)),
    ).rejects.toThrow();
  });

  it("rejects an expired ticket", async () => {
    const keys = ticketKeys();
    const ticket = await signConnectionTicket(
      claims,
      await importTicketSigningKey(keys.signing),
      1,
    );
    await new Promise((resolve) => setTimeout(resolve, 2100));
    await expect(
      verifyConnectionTicket(ticket, await importTicketVerifyKey(keys.verify)),
    ).rejects.toThrow();
  });

  it("never accepts an agent token as a ticket or a ticket as an agent token", async () => {
    const keys = ticketKeys();
    const agentToken = await signAgentToken(claims, secret);
    const ticket = await signConnectionTicket(
      claims,
      await importTicketSigningKey(keys.signing),
      60,
    );
    await expect(
      verifyConnectionTicket(agentToken, await importTicketVerifyKey(keys.verify)),
    ).rejects.toThrow();
    await expect(verifyAgentToken(ticket, secret)).rejects.toThrow();
  });

  it("refuses a public key where a signing key is needed", async () => {
    await expect(importTicketSigningKey(ticketKeys().verify)).rejects.toThrow();
  });
});
