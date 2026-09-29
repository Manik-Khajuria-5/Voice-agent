import { describe, expect, it } from "vitest";
import { SentenceChunker } from "../src/speech/sentence-chunker";
import { toWordTimings } from "../src/speech/synthesizer";

function feed(chunker: SentenceChunker, deltas: string[]) {
  return deltas.flatMap((delta) => chunker.push(delta));
}

describe("SentenceChunker", () => {
  it("emits sentences once their ending whitespace arrives", () => {
    const chunker = new SentenceChunker();
    const chunks = feed(chunker, [
      "Sure, the weather",
      " today is sunny.",
      " Want more",
      " details?",
    ]);
    expect(chunks).toEqual(["Sure, the weather today is sunny."]);
    expect(chunker.flush()).toBe("Want more details?");
    expect(chunker.flush()).toBeNull();
  });

  it("merges short sentences until the minimum length", () => {
    const chunker = new SentenceChunker(20);
    const chunks = feed(chunker, ["Hi. Okay. Here is the plan. "]);
    expect(chunks).toEqual(["Hi. Okay. Here is the plan."]);
  });

  it("splits long text without punctuation at a soft break", () => {
    const chunker = new SentenceChunker(20, 40);
    const chunks = feed(chunker, [
      "first part of a long thought, then the second part keeps going on",
    ]);
    expect(chunks[0]).toBe("first part of a long thought,");
  });
});

describe("toWordTimings", () => {
  it("zips Cartesia word timestamps", () => {
    expect(toWordTimings({ words: ["Hi", "there"], start: [0, 0.3], end: [0.2, 0.6] })).toEqual([
      { word: "Hi", start: 0, end: 0.2 },
      { word: "there", start: 0.3, end: 0.6 },
    ]);
  });
});
