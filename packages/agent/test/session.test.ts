import type { AgentEvent, ConversationContext, Turn } from "@voice-agent/shared";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { BackendClient } from "../src/backend-client";
import type { ReplyStream, Responder } from "../src/responder";
import { createAgentServer } from "../src/server";
import { Session } from "../src/session";

const conversation: ConversationContext = {
  conversationId: "c1",
  user: { id: "u1", name: "Manik" },
  memories: [],
  maxDurationSec: null,
  recentSummaries: [],
};

class SlowResponder implements Responder {
  reply(): ReplyStream {
    const handlers: ((delta: string) => void)[] = [];
    let text = "";
    let resolve: (reply: { text: string; interrupted: boolean }) => void = () => {};
    const done = new Promise<{ text: string; interrupted: boolean }>((r) => {
      resolve = r;
    });
    const words = ["Hello", " there", " friend"];
    const timer = setInterval(() => {
      const word = words.shift();
      if (!word) {
        clearInterval(timer);
        resolve({ text, interrupted: false });
        return;
      }
      text += word;
      for (const handler of handlers) handler(word);
    }, 20);
    return {
      onText: (handler) => handlers.push(handler),
      done,
      abort: () => {
        clearInterval(timer);
        resolve({ text, interrupted: true });
      },
    };
  }
}

const saved: Turn[] = [];
const ended: string[] = [];

const server = createAgentServer(
  {
    port: 0,
    backendUrl: "http://backend",
    tokenSecret: undefined,
    sandboxSession: { token: "tok", conversationId: "c1", userId: "u1" },
    voice: undefined,
  },
  (socket, _claims, token) => {
    const backend = new BackendClient({
      baseUrl: "http://backend",
      token,
      fetchImpl: async (url, init) => {
        if (url.endsWith("/context")) return Response.json(conversation);
        if (url.endsWith("/turns")) saved.push(JSON.parse(String(init?.body)));
        if (url.endsWith("/end")) ended.push(JSON.parse(String(init?.body)).reason);
        return Response.json({ ok: true });
      },
    });
    void new Session(socket, backend, new SlowResponder()).start();
  },
);

afterAll(() => server.close());

afterEach(() => {
  saved.length = 0;
  ended.length = 0;
});

const listening = server.listen();

async function connect() {
  const port = await listening;
  const socket = new WebSocket(`ws://localhost:${port}/web?token=tok`);
  const events: AgentEvent[] = [];
  socket.on("message", (data) => events.push(JSON.parse(data.toString())));
  await new Promise((resolve) => socket.once("open", resolve));
  return { socket, events };
}

const waitFor = async (check: () => boolean) => {
  for (let index = 0; index < 100 && !check(); index++) await new Promise((r) => setTimeout(r, 10));
};

describe("Session", () => {
  it("streams a reply and saves both turns", async () => {
    const { socket, events } = await connect();
    await waitFor(() => events.some((event) => event.type === "ready"));
    socket.send(JSON.stringify({ type: "user_text", text: "hi" }));
    await waitFor(() => events.some((event) => event.type === "assistant_done"));
    socket.send(JSON.stringify({ type: "end" }));
    await waitFor(() => ended.length > 0);
    expect(events.filter((event) => event.type === "assistant_delta")).toHaveLength(3);
    expect(saved.map((turn) => [turn.seq, turn.role, turn.content])).toEqual([
      [0, "user", "hi"],
      [1, "assistant", "Hello there friend"],
    ]);
    expect(ended).toEqual(["user_ended"]);
  });

  it("keeps turn order when the user interrupts a reply", async () => {
    const { socket, events } = await connect();
    await waitFor(() => events.some((event) => event.type === "ready"));
    socket.send(JSON.stringify({ type: "user_text", text: "tell me a story" }));
    await waitFor(() => events.some((event) => event.type === "assistant_delta"));
    socket.send(JSON.stringify({ type: "user_text", text: "stop" }));
    await waitFor(() => events.filter((event) => event.type === "assistant_done").length === 2);
    socket.close();
    await waitFor(() => ended.length > 0);
    expect(saved.map((turn) => [turn.seq, turn.role, turn.interrupted])).toEqual([
      [0, "user", false],
      [1, "assistant", true],
      [2, "user", false],
      [3, "assistant", false],
    ]);
    expect(ended).toEqual(["client_disconnected"]);
  });
});
