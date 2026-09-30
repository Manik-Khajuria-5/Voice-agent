import { describe, expect, it } from "vitest";
import { PlaybackTracker } from "../src/speech/playback-tracker";

function tracker() {
  let now = 1000;
  const playback = new PlaybackTracker(48000, () => now);
  return { playback, advance: (ms: number) => (now += ms) };
}

describe("PlaybackTracker", () => {
  it("reports nothing spoken before audio starts", () => {
    const { playback } = tracker();
    expect(playback.started).toBe(false);
    expect(playback.spokenText("Hello there")).toBe("");
    expect(playback.remainingMs()).toBe(0);
  });

  it("uses word timings to find what was heard", () => {
    const { playback, advance } = tracker();
    playback.addAudio(48000 * 2);
    playback.addWords([
      { word: "Hello", start: 0, end: 0.4 },
      { word: "there,", start: 0.5, end: 0.9 },
      { word: "friend.", start: 1.2, end: 1.8 },
    ]);
    advance(700);
    expect(playback.spokenText("Hello there, friend.")).toBe("Hello there,");
    expect(playback.remainingMs()).toBe(1300);
  });

  it("estimates by duration when timings are missing", () => {
    const { playback, advance } = tracker();
    playback.addAudio(48000);
    advance(500);
    expect(playback.spokenText("one two three four five six")).toBe("one two three");
    advance(2000);
    expect(playback.spokenText("one two three four five six")).toBe("one two three four five six");
  });
});
