import { createServer, type IncomingMessage } from "node:http";
import type { AgentTokenClaims } from "@voice-agent/shared";
import { type WebSocket, WebSocketServer } from "ws";
import { authorize } from "./authorize";
import type { AgentConfig } from "./config";
import type { SessionSocket } from "./session";
import { TwilioSocket, waitForTwilioStart } from "./twilio-socket";

export type Transport = "web" | "twilio";

export type ConnectionHandler = (
  socket: SessionSocket,
  claims: AgentTokenClaims,
  token: string,
  transport: Transport,
) => void;

function requestUrl(request: IncomingMessage) {
  return new URL(request.url ?? "/", "http://agent.local");
}

export function createAgentServer(config: AgentConfig, onConnection: ConnectionHandler) {
  const sockets = new WebSocketServer({ noServer: true });

  const server = createServer((request, response) => {
    if (requestUrl(request).pathname === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    response.writeHead(404).end();
  });

  async function acceptTwilio(ws: WebSocket) {
    const start = await waitForTwilioStart(ws);
    const token = start?.customParameters.token ?? null;
    const claims = await authorize(token, config);
    if (!start || !claims || !token) {
      ws.close(1008, "unauthorized");
      return;
    }
    onConnection(new TwilioSocket(ws, start.streamSid), claims, token, "twilio");
  }

  server.on("upgrade", async (request, socket, head) => {
    const url = requestUrl(request);
    if (url.pathname === "/twilio") {
      sockets.handleUpgrade(request, socket, head, (ws) => void acceptTwilio(ws));
      return;
    }
    const token = url.searchParams.get("token");
    const claims = url.pathname === "/web" ? await authorize(token, config) : null;
    if (!claims || !token) {
      socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => onConnection(ws, claims, token, "web"));
  });

  return {
    listen: () =>
      new Promise<number>((resolve) => {
        server.listen(config.port, () => {
          const address = server.address();
          resolve(typeof address === "object" && address ? address.port : config.port);
        });
      }),
    close: () =>
      new Promise<void>((resolve) => {
        for (const client of sockets.clients) client.terminate();
        server.close(() => resolve());
      }),
  };
}
