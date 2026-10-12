import { BackendClient } from "./backend-client";
import { loadConfig } from "./config";
import { ClaudeResponder } from "./responder";
import { createAgentServer, type Transport } from "./server";
import { Session, type VoiceServices } from "./session";
import { createDeepgramRecognizer } from "./speech/recognizer";
import { CartesiaSynthesizer } from "./speech/synthesizer";

const config = loadConfig();
const responder = new ClaudeResponder();
const webSampleRate = 16000;
const phoneSampleRate = 8000;

function voiceServices(transport: Transport): VoiceServices | undefined {
  const voiceConfig = config.voice;
  if (!voiceConfig) return undefined;
  const phone = transport === "twilio";
  const inputSampleRate = phone ? phoneSampleRate : webSampleRate;
  return {
    inputSampleRate,
    inputBytesPerSample: phone ? 1 : 2,
    createRecognizer: createDeepgramRecognizer({
      apiKey: voiceConfig.deepgramApiKey,
      model: voiceConfig.deepgramModel,
      sampleRate: inputSampleRate,
      encoding: phone ? "mulaw" : "linear16",
    }),
    createSynthesizer: () =>
      new CartesiaSynthesizer({
        apiKey: voiceConfig.cartesiaApiKey,
        voiceId: voiceConfig.cartesiaVoiceId,
        model: voiceConfig.cartesiaModel,
        ...(phone ? { sampleRate: phoneSampleRate, encoding: "pcm_mulaw" as const } : {}),
      }),
  };
}

const phoneGreeting = (name: string) =>
  `Hi ${name.split(" ")[0]}, it's your assistant. How can I help?`;

if (!config.voice)
  console.warn("voice disabled: set DEEPGRAM_API_KEY, CARTESIA_API_KEY, CARTESIA_VOICE_ID");

const server = createAgentServer(config, (socket, _claims, token, transport) => {
  const backend = new BackendClient({ baseUrl: config.backendUrl, token });
  const options = transport === "twilio" ? { greeting: phoneGreeting } : {};
  new Session(socket, backend, responder, voiceServices(transport), options)
    .start()
    .catch((error) => {
      console.error("session failed to start:", error);
      socket.close();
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
