import { describe, expect, it } from "vitest";
import { deepgramUrl, TranscriptAssembler } from "../src/speech/recognizer";

function results(transcript: string, isFinal: boolean, speechFinal = false) {
  return {
    type: "Results" as const,
    is_final: isFinal,
    speech_final: speechFinal,
    channel: { alternatives: [{ transcript }] },
  };
}

function collect() {
  const partials: string[] = [];
  const utterances: string[] = [];
  const assembler = new TranscriptAssembler({
    onPartial: (text) => partials.push(text),
    onUtterance: (text) => utterances.push(text),
  });
  return { assembler, partials, utterances };
}

describe("TranscriptAssembler", () => {
  it("joins final segments into one utterance on speech_final", () => {
    const { assembler, partials, utterances } = collect();
    assembler.handle(results("what is", false));
    assembler.handle(results("what is the", true));
    assembler.handle(results("weather", false));
    assembler.handle(results("weather today", true, true));
    expect(partials).toEqual(["what is", "what is the", "what is the weather"]);
    expect(utterances).toEqual(["what is the weather today"]);
  });

  it("emits pending text on UtteranceEnd and ignores empty utterances", () => {
    const { assembler, utterances } = collect();
    assembler.handle({ type: "UtteranceEnd" });
    assembler.handle(results("hello", true));
    assembler.handle({ type: "UtteranceEnd" });
    assembler.handle(results("", true, true));
    expect(utterances).toEqual(["hello"]);
  });
});

describe("deepgramUrl", () => {
  it("requests interim results with endpointing", () => {
    const url = new URL(deepgramUrl({ apiKey: "k", sampleRate: 8000, encoding: "mulaw" }));
    expect(url.searchParams.get("sample_rate")).toBe("8000");
    expect(url.searchParams.get("encoding")).toBe("mulaw");
    expect(url.searchParams.get("interim_results")).toBe("true");
  });
});
