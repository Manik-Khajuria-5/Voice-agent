import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { WebSocket } from "ws";
import { TwilioSocket, waitForTwilioStart } from "../src/twilio-socket";

class FakeTwilio extends EventEmitter {
  readyState = 1;
  sent: Record<string, unknown>[] = [];
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
    this.emit("close");
  }
  frame(value: unknown) {
    this.emit("message", Buffer.from(JSON.stringify(value)));
  }
}

const asSocket = (fake: FakeTwilio) => fake as unknown as WebSocket;

describe("TwilioSocket", () => {
  it("reads the start frame with its custom parameters", async () => {
    const fake = new FakeTwilio();
    const started = waitForTwilioStart(asSocket(fake));
    fake.frame({ event: "connected" });
    fake.frame({
      event: "start",
      start: { streamSid: "MZ1", callSid: "CA1", customParameters: { token: "t" } },
    });
    expect(await started).toEqual({
      streamSid: "MZ1",
      callSid: "CA1",
      customParameters: { token: "t" },
    });
  });

  it("turns inbound media into binary audio messages", () => {
    const fake = new FakeTwilio();
    const socket = new TwilioSocket(asSocket(fake), "MZ1");
    const received: [Buffer, boolean][] = [];
    socket.on("message", (data: Buffer, isBinary: boolean) => received.push([data, isBinary]));
    fake.frame({ event: "media", media: { payload: Buffer.from([1, 2, 3]).toString("base64") } });
    expect(received).toEqual([[Buffer.from([1, 2, 3]), true]]);
  });

  it("sends audio as media and barge-in as clear", () => {
    const fake = new FakeTwilio();
    const socket = new TwilioSocket(asSocket(fake), "MZ1");
    socket.send(Buffer.from([255, 127]));
    socket.send(JSON.stringify({ type: "audio_clear" }));
    socket.send(JSON.stringify({ type: "assistant_delta", seq: 1, text: "hi" }));
    expect(fake.sent).toEqual([
      {
        event: "media",
        media: { payload: Buffer.from([255, 127]).toString("base64") },
        streamSid: "MZ1",
      },
      { event: "clear", streamSid: "MZ1" },
    ]);
  });

  it("closes when the call stops", () => {
    const fake = new FakeTwilio();
    const socket = new TwilioSocket(asSocket(fake), "MZ1");
    let closed = false;
    socket.on("close", () => {
      closed = true;
    });
    fake.frame({ event: "stop" });
    expect(closed).toBe(true);
  });
});
