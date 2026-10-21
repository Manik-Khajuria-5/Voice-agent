import { generateKeyPairSync } from "node:crypto";
import { importTicketSigningKey, signAgentToken, signConnectionTicket } from "@voice-agent/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rows: [] as unknown[], queries: 0 }));

vi.mock("../lib/db", () => {
  const chain = {
    select: () => chain,
    from: () => chain,
    where: () => chain,
    limit: async () => {
      state.queries++;
      return state.rows;
    },
  };
  return { db: chain };
});

const { authenticateAgent } = await import("../lib/internal-auth");

const secret = "s".repeat(40);
const claims = { conversationId: "c1", userId: "u1" };
const saved = { ...process.env };

const request = (authorization?: string) =>
  new Request("http://localhost/api/internal/context", {
    headers: authorization ? { authorization } : {},
  });

beforeEach(() => {
  process.env.AGENT_TOKEN_SECRET = secret;
  state.rows = [{ id: "c1" }];
  state.queries = 0;
});
afterEach(() => {
  process.env = { ...saved };
});

describe("authenticateAgent", () => {
  it("accepts the sandbox credential for a live conversation", async () => {
    const token = await signAgentToken(claims, secret);
    await expect(authenticateAgent(request(`Bearer ${token}`))).resolves.toEqual(claims);
  });

  it("rejects a browser connection ticket without touching the database", async () => {
    const { privateKey } = generateKeyPairSync("ed25519");
    const key = await importTicketSigningKey(JSON.stringify(privateKey.export({ format: "jwk" })));
    const ticket = await signConnectionTicket({ ...claims, channel: "web" }, key, 60);
    await expect(authenticateAgent(request(`Bearer ${ticket}`))).resolves.toBeNull();
    expect(state.queries).toBe(0);
  });

  it("rejects the credential once the conversation is no longer live", async () => {
    state.rows = [];
    const token = await signAgentToken(claims, secret);
    await expect(authenticateAgent(request(`Bearer ${token}`))).resolves.toBeNull();
  });

  it("rejects missing, foreign and malformed credentials", async () => {
    const foreign = await signAgentToken(claims, "o".repeat(40));
    for (const header of [
      undefined,
      "Basic abc",
      `Bearer ${foreign}`,
      "Bearer workload-identity",
    ]) {
      await expect(authenticateAgent(request(header))).resolves.toBeNull();
    }
    expect(state.queries).toBe(0);
  });

  it("ignores workload tokens unless workload identity is configured", async () => {
    delete process.env.E2B_WORKLOAD_IDENTITY;
    const header = Buffer.from(JSON.stringify({ alg: "ES256" })).toString("base64url");
    await expect(authenticateAgent(request(`Bearer ${header}.e30.sig`))).resolves.toBeNull();
    expect(state.queries).toBe(0);
  });
});
