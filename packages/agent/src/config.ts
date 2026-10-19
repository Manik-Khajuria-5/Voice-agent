export type AgentConfig = {
  port: number;
  backendUrl: string;
  ticketVerifyKey: string;
  allowedOrigins: string[];
  tokenSecret: string | undefined;
  sandboxSession: { token: string; conversationId: string; userId: string } | undefined;
  voice: VoiceConfig | undefined;
};

export type VoiceConfig = {
  credentials: "env" | "backend";
  deepgramApiKey: string | undefined;
  deepgramModel: string | undefined;
  cartesiaApiKey: string | undefined;
  cartesiaVoiceId: string;
  cartesiaModel: string | undefined;
};

function loadVoiceConfig(env: NodeJS.ProcessEnv): VoiceConfig | undefined {
  const { DEEPGRAM_API_KEY, CARTESIA_API_KEY, CARTESIA_VOICE_ID } = env;
  if (!CARTESIA_VOICE_ID) return undefined;
  const fromBackend = env.VOICE_PROVIDER_TOKENS === "1";
  if (!fromBackend && (!DEEPGRAM_API_KEY || !CARTESIA_API_KEY)) return undefined;
  return {
    credentials: fromBackend ? "backend" : "env",
    deepgramApiKey: fromBackend ? undefined : DEEPGRAM_API_KEY,
    deepgramModel: env.DEEPGRAM_MODEL,
    cartesiaApiKey: fromBackend ? undefined : CARTESIA_API_KEY,
    cartesiaVoiceId: CARTESIA_VOICE_ID,
    cartesiaModel: env.CARTESIA_MODEL,
  };
}

function allowedOrigins(env: NodeJS.ProcessEnv): string[] {
  const list = env.ALLOWED_ORIGINS || env.BETTER_AUTH_URL || "";
  return list
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => new URL(entry).origin);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AgentConfig {
  const sandboxToken = env.AGENT_SESSION_TOKEN;
  const conversationId = env.CONVERSATION_ID;
  const userId = env.USER_ID;
  const sandboxSession =
    sandboxToken && conversationId && userId
      ? { token: sandboxToken, conversationId, userId }
      : undefined;
  const tokenSecret = env.AGENT_TOKEN_SECRET;
  if (!sandboxSession && !tokenSecret) {
    throw new Error(
      "Set AGENT_SESSION_TOKEN with CONVERSATION_ID and USER_ID, or AGENT_TOKEN_SECRET",
    );
  }
  const ticketVerifyKey = env.TICKET_VERIFY_KEY;
  if (!ticketVerifyKey) throw new Error("Set TICKET_VERIFY_KEY");
  return {
    port: Number(env.PORT ?? 8080),
    backendUrl: env.BACKEND_URL ?? "http://localhost:3000",
    ticketVerifyKey,
    allowedOrigins: allowedOrigins(env),
    tokenSecret: sandboxSession ? undefined : tokenSecret,
    sandboxSession,
    voice: loadVoiceConfig(env),
  };
}
