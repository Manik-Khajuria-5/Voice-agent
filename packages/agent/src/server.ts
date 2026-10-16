import { createServer, type IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { parseAuthFrame } from "@voice-agent/shared";
import { type RawData, type WebSocket, WebSocketServer } from "ws";
import { type AuthorizedConnection, createTicketVerifier, type TicketVerifier } from "./authorize";
import type { AgentConfig } from "./config";
import type { SessionSocket } from "./session";
import { TwilioSocket, waitForTwilioStart } from "./twilio-socket";

export type Transport = "web" | "twilio";

export type ConnectionHandler = (
  socket: SessionSocket,
  connection: AuthorizedConnection,
  transport: Transport,
) => void;

export type ServerOptions = {
  authTimeoutMs?: number;
  maxPendingSockets?: number;
  verifier?: TicketVerifier;
};

export const unauthorizedCloseCode = 4401;

function requestUrl(request: IncomingMessage) {
  return new URL(request.url ?? "/", "http://agent.local");
}

function reject(socket: Duplex, status: string) {
  socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
}

function waitForAuthFrame(ws: WebSocket, timeoutMs: number) {
  return new Promise<string | null>((resolve) => {
    const finish = (ticket: string | null) => {
      clearTimeout(timer);
      ws.off("message", onMessage);
      ws.off("close", onClose);
      resolve(ticket);
    };
    const onMessage = (data: RawData, isBinary: boolean) =>
      finish(isBinary ? null : (parseAuthFrame(data.toString())?.ticket ?? null));
    const onClose = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    ws.on("message", onMessage);
    ws.on("close", onClose);
  });
}

export function createAgentServer(
  config: AgentConfig,
  onConnection: ConnectionHandler,
  options: ServerOptions = {},
) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });
  const verify = options.verifier ?? createTicketVerifier(config);
  const authTimeoutMs = options.authTimeoutMs ?? 5000;
  const maxPending = options.maxPendingSockets ?? 32;
  const allowedOrigins = new Set(config.allowedOrigins);
  let pending = 0;

  const server = createServer((request, response) => {
    if (requestUrl(request).pathname === "/health") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ok: true }));
      return;
    }
    response.writeHead(404).end();
  });

  async function authenticate(ws: WebSocket, transport: Transport) {
    pending++;
    try {
      let ticket: string | null | undefined;
      let socket: SessionSocket = ws;
      if (transport === "twilio") {
        const start = await waitForTwilioStart(ws, authTimeoutMs);
        ticket = start?.customParameters.ticket;
        if (start) socket = new TwilioSocket(ws, start.streamSid);
      } else {
        ticket = await waitForAuthFrame(ws, authTimeoutMs);
      }
      const connection = await verify(ticket, transport === "twilio" ? "phone" : "web");
      if (!connection) {
        ws.close(unauthorizedCloseCode, "unauthorized");
        return;
      }
      onConnection(socket, connection, transport);
    } finally {
      pending--;
    }
  }

  server.on("upgrade", (request, socket, head) => {
    const { pathname } = requestUrl(request);
    const transport: Transport | null =
      pathname === "/web" ? "web" : pathname === "/twilio" ? "twilio" : null;
    if (!transport) return reject(socket, "404 Not Found");
    if (transport === "web" && !allowedOrigins.has(request.headers.origin ?? "")) {
      return reject(socket, "403 Forbidden");
    }
    if (pending >= maxPending) return reject(socket, "503 Service Unavailable");
    sockets.handleUpgrade(request, socket, head, (ws) => void authenticate(ws, transport));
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
