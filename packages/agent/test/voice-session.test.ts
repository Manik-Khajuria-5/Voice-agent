import type { AgentEvent, ConversationContext, Turn } from "@voice-agent/shared";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { BackendClient } from "../src/backend-client";
import type { ReplyStream, Responder } from "../src/responder";
import { createAgentServer } from "../src/server";
import { Session } from "../src/session";
import type { RecognizerHandlers } from "../src/speech/recognizer";
import type { SpeechStream, SpeechSynthesizer, WordTiming } from "../src/speech/synthesizer";

const conversation: ConversationContext = {
  conversationId: "c1",
  user: { id: "u1", name: "Manik" },
  memories: [],
  maxDurationSec: null,
  recentSummaries: [],
};

const replyText = "Hello there, my friend. This is a long answer that keeps going.";

const instantResponder: Responder = {
  reply(): ReplyStream {
    const handlers: ((delta: string) => void)[] = [];
    const done = new Promise<{ text: string; interrupted: boolean }>((resolve) =>
      setTimeout(() => {
        for (const handler of handlers) handler(replyText);
        resolve({ text: replyText, interrupted: false });
      }, 5),
    );
    return { onText: (handler) => handlers.push(handler), done, abort: () => {} };
  },
};

const sampleRate = 8000;
let audioSecondsPerSentence = 0.05;
const spokenSentences: string[] = [];

class FakeSynthesizer implements SpeechSynthesizer {
  readonly sampleRate = sampleRate;
  readonly bytesPerSecond = sampleRate * 2;
  start(): SpeechStream {
    const audio: ((pcm: Buffer) => void)[] = [];
    const wordHandlers: ((words: WordTiming[]) => void)[] = [];
    let offset = 0;
    let resolve = () => {};
    const done = new Promise<void>((r) => {
      resolve = r;
    });
    return {
      push: (text) => {
        spokenSentences.push(text);
        const words = text.split(" ").map((word, index) => ({
          word,
          start: offset + index * 0.01,
          end: offset + index * 0.01 + 0.01,
        }));
        offset += audioSecondsPerSentence;
        for (const handler of wordHandlers) handler(words);
        const pcm = Buffer.alloc(Math.round(this.bytesPerSecond * audioSecondsPerSentence));
        for (const handler of audio) handler(pcm);
      },
      finish: () => resolve(),
      cancel: () => resolve(),
      onAudio: (handler) => audio.push(handler),
      onWords: (handler) => wordHandlers.push(handler),
      done,
    };
  }
  close() {}
}

const saved: Turn[] = [];
let recognizer: RecognizerHandlers | null = null;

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
        return Response.json({ ok: true });
      },
    });
    const voice = {
      inputSampleRate: 16000,
      createRecognizer: (handlers: RecognizerHandlers) => {
        recognizer = handlers;
        return { send: () => {}, close: () => {} };
      },
      createSynthesizer: () => new FakeSynthesizer(),
    };
    void new Session(socket, backend, instantResponder, voice).start();
  },
);

afterAll(() => server.close());
afterEach(() => {
  saved.length = 0;
  spokenSentences.length = 0;
  recognizer = null;
});

const listening = server.listen();
const waitFor = async (check: () => boolean) => {
  for (let index = 0; index < 200 && !check(); index++) await new Promise((r) => setTimeout(r, 10));
};

async function speakToAgent() {
  const socket = new WebSocket(`ws://localhost:${await listening}/web?token=tok`);
  const events: AgentEvent[] = [];
  const audioFrames: Buffer[] = [];
  socket.on("message", (data, isBinary) => {
    if (isBinary) audioFrames.push(data as Buffer);
    else events.push(JSON.parse(data.toString()));
  });
  await new Promise((resolve) => socket.once("open", resolve));
  await waitFor(() => events.some((event) => event.type === "ready"));
  socket.send(Buffer.alloc(640));
  await waitFor(() => recognizer !== null);
  recognizer?.onUtterance("tell me something");
  return { socket, events, audioFrames };
}

describe("voice Session", () => {
  it("speaks the reply sentence by sentence and saves the full text", async () => {
    audioSecondsPerSentence = 0.05;
    const { socket, events, audioFrames } = await speakToAgent();
    await waitFor(() => events.some((event) => event.type === "assistant_done"));
    expect(events.find((event) => event.type === "ready")).toMatchObject({
      audio: { inputSampleRate: 16000, outputSampleRate: sampleRate },
    });
    expect(spokenSentences).toEqual([
      "Hello there, my friend.",
      "This is a long answer that keeps going.",
    ]);
    expect(audioFrames).toHaveLength(2);
    expect(saved.map((turn) => [turn.role, turn.content, turn.interrupted])).toEqual([
      ["user", "tell me something", false],
      ["assistant", replyText, false],
    ]);
    socket.close();
  });

  it("stops playback on barge-in and saves only what was heard", async () => {
    audioSecondsPerSentence = 5;
    const { socket, events } = await speakToAgent();
    await waitFor(() => spokenSentences.length === 2);
    await new Promise((r) => setTimeout(r, 30));
    recognizer?.onPartial("wait a second");
    await waitFor(() => events.some((event) => event.type === "assistant_done"));
    expect(events.some((event) => event.type === "audio_clear")).toBe(true);
    expect(events.find((event) => event.type === "assistant_done")).toMatchObject({
      text: "Hello there, my friend.",
      interrupted: true,
    });
    socket.close();
  });
});
