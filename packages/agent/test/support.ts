import WebSocket from "ws";
import type { TicketVerifier } from "../src/authorize";
import type { AgentConfig } from "../src/config";

export const testOrigin = "http://localhost:3000";

export const testConfig: AgentConfig = {
  port: 0,
  backendUrl: "http://backend",
  ticketVerifyKey: "{}",
  allowedOrigins: [testOrigin],
  tokenSecret: undefined,
  sandboxSession: { token: "tok", conversationId: "c1", userId: "u1" },
  voice: undefined,
};

export const stubVerifier: TicketVerifier = async (ticket, channel) =>
  ticket === "ok" && channel === "web"
    ? { conversationId: "c1", userId: "u1", internalToken: "tok" }
    : null;

export async function openAuthenticated(port: number) {
  const socket = new WebSocket(`ws://localhost:${port}/web`, { origin: testOrigin });
  await new Promise((resolve) => socket.once("open", resolve));
  socket.send(JSON.stringify({ type: "auth", ticket: "ok" }));
  return socket;
}
