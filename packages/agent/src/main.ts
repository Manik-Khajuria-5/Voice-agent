import { BackendClient } from "./backend-client";
import { loadConfig } from "./config";
import { ClaudeResponder } from "./responder";
import { createAgentServer } from "./server";
import { Session, type VoiceServices } from "./session";
import { createDeepgramRecognizer } from "./speech/recognizer";
import { CartesiaSynthesizer } from "./speech/synthesizer";

const config = loadConfig();
const responder = new ClaudeResponder();
const inputSampleRate = 16000;

const voiceConfig = config.voice;
const voice: VoiceServices | undefined = voiceConfig && {
  inputSampleRate,
  createRecognizer: createDeepgramRecognizer({
    apiKey: voiceConfig.deepgramApiKey,
    model: voiceConfig.deepgramModel,
    sampleRate: inputSampleRate,
  }),
  createSynthesizer: () =>
    new CartesiaSynthesizer({
      apiKey: voiceConfig.cartesiaApiKey,
      voiceId: voiceConfig.cartesiaVoiceId,
      model: voiceConfig.cartesiaModel,
    }),
};
if (!voice)
  console.warn("voice disabled: set DEEPGRAM_API_KEY, CARTESIA_API_KEY, CARTESIA_VOICE_ID");

const server = createAgentServer(config, (socket, _claims, token) => {
  const backend = new BackendClient({ baseUrl: config.backendUrl, token });
  new Session(socket, backend, responder, voice).start().catch((error) => {
    console.error("session failed to start:", error);
    socket.close(1011, "failed to load conversation");
  });
});

const port = await server.listen();
console.info(`agent listening on :${port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.close();
    process.exit(0);
  });
}
