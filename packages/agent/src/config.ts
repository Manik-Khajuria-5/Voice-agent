export type AgentConfig = {
  port: number;
  backendUrl: string;
  tokenSecret: string | undefined;
  sandboxSession: { token: string; conversationId: string; userId: string } | undefined;
};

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
  return {
    port: Number(env.PORT ?? 8080),
    backendUrl: env.BACKEND_URL ?? "http://localhost:3000",
    tokenSecret,
    sandboxSession,
  };
}
