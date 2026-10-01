export type Microphone = { stop: () => Promise<void> };

export type MicrophoneOptions = {
  sampleRate: number;
  frameMs?: number;
  onFrame: (pcm: ArrayBuffer) => void;
};

export async function startMicrophone({
  sampleRate,
  frameMs = 20,
  onFrame,
}: MicrophoneOptions): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  const context = new AudioContext();
  try {
    await context.audioWorklet.addModule("/worklets/mic-processor.js");
  } catch (error) {
    for (const track of stream.getTracks()) track.stop();
    await context.close();
    throw error;
  }
  const source = context.createMediaStreamSource(stream);
  const processor = new AudioWorkletNode(context, "mic-processor", {
    processorOptions: {
      targetRate: sampleRate,
      frameSamples: Math.round((sampleRate * frameMs) / 1000),
    },
  });
  processor.port.onmessage = (event: MessageEvent<ArrayBuffer>) => onFrame(event.data);
  source.connect(processor);

  return {
    async stop() {
      processor.port.onmessage = null;
      source.disconnect();
      processor.disconnect();
      for (const track of stream.getTracks()) track.stop();
      await context.close();
    },
  };
}
