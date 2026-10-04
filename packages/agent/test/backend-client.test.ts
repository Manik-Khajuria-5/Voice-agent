import type { Turn } from "@voice-agent/shared";
import { describe, expect, it } from "vitest";
import { BackendClient } from "../src/backend-client";

const turn = (seq: number): Turn => ({
  seq,
  role: "user",
  content: `turn ${seq}`,
  interrupted: false,
  startedAt: "2026-12-07T10:00:00.000Z",
  endedAt: null,
});

function client(responses: number[], calls: { path: string; body: unknown }[]) {
  return new BackendClient({
    baseUrl: "http://backend",
    token: "t",
    baseDelayMs: 1,
    maxAttempts: 3,
    fetchImpl: async (url, init) => {
      calls.push({
        path: url.replace("http://backend", ""),
        body: init?.body && JSON.parse(String(init.body)),
      });
      return new Response("{}", { status: responses.shift() ?? 200 });
    },
  });
}

describe("BackendClient", () => {
  it("saves turns in order", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const backend = client([], calls);
    backend.saveTurn(turn(0));
    backend.saveTurn(turn(1));
    await backend.flush();
    expect(calls.map((call) => (call.body as Turn).seq)).toEqual([0, 1]);
  });

  it("retries server errors", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const backend = client([503, 500, 200], calls);
    backend.saveTurn(turn(0));
    await backend.flush();
    expect(calls).toHaveLength(3);
    expect(backend.pendingTurns).toBe(0);
  });

  it("does not retry client errors", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const backend = client([400, 200], calls);
    backend.saveTurn(turn(0));
    backend.saveTurn(turn(1));
    await backend.flush();
    expect(calls.map((call) => (call.body as Turn).seq)).toEqual([0, 1]);
  });

  it("flushes pending turns before ending", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const backend = client([], calls);
    backend.saveTurn(turn(0));
    await backend.end("user_ended");
    expect(calls.map((call) => call.path)).toEqual(["/api/internal/turns", "/api/internal/end"]);
  });

  it("sends heartbeats until stopped", async () => {
    const calls: { path: string; body: unknown }[] = [];
    const backend = client([], calls);
    const stop = backend.startHeartbeat(5);
    await new Promise((resolve) => setTimeout(resolve, 18));
    stop();
    const sent = calls.length;
    await new Promise((resolve) => setTimeout(resolve, 15));
    expect(sent).toBeGreaterThanOrEqual(2);
    expect(calls.length).toBe(sent);
    expect(new Set(calls.map((call) => call.path))).toEqual(new Set(["/api/internal/heartbeat"]));
  });
});
