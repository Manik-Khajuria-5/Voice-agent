const sentenceEnd = /[.!?]+["')\]]*\s+/g;
const softBreak = /[,;:]\s+/g;

export class SentenceChunker {
  private buffer = "";

  constructor(
    private readonly minLength = 20,
    private readonly maxLength = 160,
  ) {}

  push(delta: string): string[] {
    this.buffer += delta;
    const chunks: string[] = [];
    for (let cut = this.nextCut(); cut > 0; cut = this.nextCut()) {
      const chunk = this.buffer.slice(0, cut).trim();
      this.buffer = this.buffer.slice(cut);
      if (chunk) chunks.push(chunk);
    }
    return chunks;
  }

  flush(): string | null {
    const rest = this.buffer.trim();
    this.buffer = "";
    return rest || null;
  }

  private nextCut(): number {
    for (const match of this.buffer.matchAll(sentenceEnd)) {
      const end = match.index + match[0].length;
      if (end >= this.minLength) return end;
    }
    if (this.buffer.length <= this.maxLength) return 0;
    const window = this.buffer.slice(0, this.maxLength);
    let cut = 0;
    for (const match of window.matchAll(softBreak)) cut = match.index + match[0].length;
    if (cut === 0) cut = window.lastIndexOf(" ") + 1;
    return cut > 0 ? cut : this.maxLength;
  }
}
