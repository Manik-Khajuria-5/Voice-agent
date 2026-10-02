export class AudioPlayer {
  private readonly context = new AudioContext();
  private readonly sources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private leftover: Uint8Array | null = null;

  async resume() {
    if (this.context.state === "suspended") await this.context.resume();
  }

  play(chunk: ArrayBuffer, sampleRate: number) {
    let bytes = new Uint8Array(chunk);
    if (this.leftover) {
      const joined = new Uint8Array(this.leftover.length + bytes.length);
      joined.set(this.leftover);
      joined.set(bytes, this.leftover.length);
      bytes = joined;
      this.leftover = null;
    }
    if (bytes.length % 2 === 1) {
      this.leftover = bytes.slice(-1);
      bytes = bytes.slice(0, -1);
    }
    if (bytes.length === 0) return;
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2);
    const buffer = this.context.createBuffer(1, samples.length, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let index = 0; index < samples.length; index++) {
      channel[index] = (samples[index] ?? 0) / 0x8000;
    }
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.context.destination);
    const startAt = Math.max(this.context.currentTime + 0.03, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + buffer.duration;
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }

  clear() {
    for (const source of this.sources) source.stop();
    this.sources.clear();
    this.nextStartTime = 0;
    this.leftover = null;
  }

  async close() {
    this.clear();
    await this.context.close();
  }
}
