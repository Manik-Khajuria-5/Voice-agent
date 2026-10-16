import { generateKeyPairSync } from "node:crypto";
import { importTicketSigningKey, signConnectionTicket, ticketPublicJwk } from "@voice-agent/shared";
import { afterAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createAgentServer, unauthorizedCloseCode } from "../src/server";
import { testConfig, testOrigin } from "./support";

const { privateKey } = generateKeyPairSync("ed25519");
const signingJwk = JSON.stringify(privateKey.export({ format: "jwk" }));
const accepted: string[] = [];

const server = createAgentServer(
  { ...testConfig, ticketVerifyKey: ticketPublicJwk(signingJwk) },
  (socket, connection, transport) => {
    accepted.push(`${transport}:${connection.conversationId}:${connection.internalToken}`);
    if (transport === "twilio") socket.close();
    else socket.send(JSON.stringify({ type: "ready" }));
  },
  { authTimeoutMs: 200, maxPendingSockets: 2 },
);
const listening = server.listen();
afterAll(() => server.close());

async function ticket(channel: "web" | "phone" = "web", conversationId = "c1") {
  const key = await importTicketSigningKey(signingJwk);
  return signConnectionTicket({ conversationId, userId: "u1", channel }, key, 60);
}

type Outcome = { ready: boolean; closeCode?: number; rejected?: number };

async function attempt(
  path: string,
  options: { origin?: string; send?: (socket: WebSocket) => void } = {},
): Promise<Outcome> {
  const socket = new WebSocket(`ws://localhost:${await listening}${path}`, {
    origin: options.origin,
  });
  return new Promise((resolve) => {
    socket.on("unexpected-response", (_request, response) =>
      resolve({ ready: false, rejected: response.statusCode }),
    );
    socket.on("error", () => {});
    socket.on("open", () => options.send?.(socket));
    socket.on("message", () => {
      resolve({ ready: true });
      socket.close();
    });
    socket.on("close", (code) => resolve({ ready: false, closeCode: code }));
  });
}

const sendAuth = (value: string) => (socket: WebSocket) =>
  socket.send(JSON.stringify({ type: "auth", ticket: value }));

describe("agent socket authentication", () => {
  it("accepts a web ticket sent in the first frame", async () => {
    const value = await ticket();
    await expect(attempt("/web", { origin: testOrigin, send: sendAuth(value) })).resolves.toEqual({
      ready: true,
    });
    expect(accepted).toContain("web:c1:tok");
  });

  it("refuses to reuse a ticket", async () => {
    const value = await ticket();
    await attempt("/web", { origin: testOrigin, send: sendAuth(value) });
    const again = await attempt("/web", { origin: testOrigin, send: sendAuth(value) });
    expect(again.closeCode).toBe(unauthorizedCloseCode);
  });

  it("rejects a foreign or missing origin before upgrading", async () => {
    const value = await ticket();
    await expect(
      attempt("/web", { origin: "https://evil.example", send: sendAuth(value) }),
    ).resolves.toMatchObject({ rejected: 403 });
    await expect(attempt("/web", { send: sendAuth(value) })).resolves.toMatchObject({
      rejected: 403,
    });
  });

  it("closes sockets that never authenticate or send audio first", async () => {
    await expect(attempt("/web", { origin: testOrigin })).resolves.toMatchObject({
      closeCode: unauthorizedCloseCode,
    });
    const audioFirst = await attempt("/web", {
      origin: testOrigin,
      send: (socket) => socket.send(Buffer.alloc(320)),
    });
    expect(audioFirst.closeCode).toBe(unauthorizedCloseCode);
  });

  it("ignores tickets in the URL", async () => {
    const value = await ticket();
    const outcome = await attempt(`/web?token=${value}&ticket=${value}`, { origin: testOrigin });
    expect(outcome.closeCode).toBe(unauthorizedCloseCode);
  });

  it("rejects tickets for another conversation or channel", async () => {
    const other = await attempt("/web", {
      origin: testOrigin,
      send: sendAuth(await ticket("web", "c2")),
    });
    expect(other.closeCode).toBe(unauthorizedCloseCode);
    const phone = await attempt("/web", {
      origin: testOrigin,
      send: sendAuth(await ticket("phone")),
    });
    expect(phone.closeCode).toBe(unauthorizedCloseCode);
  });

  it("accepts a phone ticket from the Twilio start frame without an origin", async () => {
    const value = await ticket("phone");
    const outcome = await attempt("/twilio", {
      send: (socket) =>
        socket.send(
          JSON.stringify({
            event: "start",
            start: { streamSid: "MZ1", callSid: "CA1", customParameters: { ticket: value } },
          }),
        ),
    });
    expect(outcome.closeCode).not.toBe(unauthorizedCloseCode);
    expect(accepted).toContain("twilio:c1:tok");
  });

  it("returns 404 for unknown paths", async () => {
    await expect(attempt("/admin", { origin: testOrigin })).resolves.toMatchObject({
      rejected: 404,
    });
  });

  it("limits sockets waiting to authenticate", async () => {
    const port = await listening;
    const idle = [0, 1].map(
      () => new WebSocket(`ws://localhost:${port}/web`, { origin: testOrigin }),
    );
    await Promise.all(idle.map((socket) => new Promise((resolve) => socket.once("open", resolve))));
    await expect(attempt("/web", { origin: testOrigin })).resolves.toMatchObject({
      rejected: 503,
    });
    for (const socket of idle) socket.close();
  });
});
