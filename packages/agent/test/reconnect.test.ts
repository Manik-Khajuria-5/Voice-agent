import { EventEmitter } from "node:events";
import type { AgentEvent, ConversationContext } from "@voice-agent/shared";
import { describe, expect, it } from "vitest";
import { BackendClient } from "../src/backend-client";
import type { Responder } from "../src/responder";
import { Session } from "../src/session";

const conversation: ConversationContext = {
  conversationId: "c1",
  user: { id: "u1", name: "Manik" },
  memories: [],
  maxDurationSec: null,
  recentSummaries: [],
};

class FakeSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  events: AgentEvent[] = [];
  send(data: string | Buffer) {
    if (typeof data === "string") this.events.push(JSON.parse(data));
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit("close");
  }
}

const idleResponder: Responder = {
  reply: () => ({
    onText: () => {},
    done: Promise.resolve({ text: "", interrupted: false }),
    abort: () => {},
  }),
};

function createSession(reconnectGraceMs: number) {
  const ended: string[] = [];
  const backend = new BackendClient({
    baseUrl: "http://backend",
    token: "t",
    fetchImpl: async (url, init) => {
      if (url.endsWith("/context")) return Response.json(conversation);
      if (url.endsWith("/end")) ended.push(JSON.parse(String(init?.body)).reason);
      return Response.json({ ok: true });
    },
  });
  const first = new FakeSocket();
  const session = new Session(first, backend, idleResponder, undefined, { reconnectGraceMs });
  return { session, first, ended };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("Session reconnect", () => {
  it("resumes on a new socket within the grace period", async () => {
    const { session, first, ended } = createSession(50);
    await session.start();
    first.close();
    const second = new FakeSocket();
    session.attach(second);
    await sleep(80);
    expect(session.isEnded).toBe(false);
    expect(ended).toEqual([]);
    expect(second.events[0]).toMatchObject({ type: "ready", conversationId: "c1" });
  });

  it("ends the conversation when nobody reconnects", async () => {
    const { session, first, ended } = createSession(20);
    await session.start();
    first.close();
    await sleep(60);
    expect(session.isEnded).toBe(true);
    expect(ended).toEqual(["client_disconnected"]);
  });
});
