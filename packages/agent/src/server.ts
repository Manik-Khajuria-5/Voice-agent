import { createServer, type IncomingMessage } from "node:http";
import type { AgentTokenClaims } from "@voice-agent/shared";
import { type WebSocket, WebSocketServer } from "ws";
import { authorize } from "./authorize";
import type { AgentConfig } from "./config";

export type ConnectionHandler = (
  socket: WebSocket,
  claims: AgentTokenClaims,
  token: string,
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

  server.on("upgrade", async (request, socket, head) => {
    const url = requestUrl(request);
    const token = url.searchParams.get("token");
    const claims = url.pathname === "/web" ? await authorize(token, config) : null;
    if (!claims || !token) {
      socket.end("HTTP/1.1 401 Unauthorized\r\n\r\n");
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => onConnection(ws, claims, token));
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
