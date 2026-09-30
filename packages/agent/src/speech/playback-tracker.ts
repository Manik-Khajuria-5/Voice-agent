import type { WordTiming } from "./synthesizer";

export class PlaybackTracker {
  private startedAt: number | null = null;
  private audioSeconds = 0;
  private readonly words: WordTiming[] = [];

  constructor(
    private readonly bytesPerSecond: number,
    private readonly now: () => number = Date.now,
  ) {}

  get started(): boolean {
    return this.startedAt !== null;
  }

  addAudio(bytes: number) {
    this.startedAt ??= this.now();
    this.audioSeconds += bytes / this.bytesPerSecond;
  }

  addWords(words: WordTiming[]) {
    this.words.push(...words);
  }

  playedSeconds(): number {
    if (this.startedAt === null) return 0;
    return Math.min((this.now() - this.startedAt) / 1000, this.audioSeconds);
  }

  remainingMs(): number {
    if (this.startedAt === null) return 0;
    return Math.max(0, this.audioSeconds * 1000 - (this.now() - this.startedAt));
  }

  spokenText(fullText: string): string {
    const played = this.playedSeconds();
    if (played <= 0) return "";
    if (this.words.length > 0) {
      return this.words
        .filter((word) => word.start < played)
        .map((word) => word.word)
        .join(" ")
        .trim();
    }
    if (played >= this.audioSeconds) return fullText;
    const estimate = Math.round(fullText.length * (played / this.audioSeconds));
    const boundary = fullText.lastIndexOf(" ", estimate);
    return fullText.slice(0, boundary > 0 ? boundary : estimate).trim();
  }
}
