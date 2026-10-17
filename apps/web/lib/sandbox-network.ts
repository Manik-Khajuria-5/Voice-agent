import { ALL_TRAFFIC, type SandboxNetworkOpts } from "e2b";

export const providerHosts = ["api.anthropic.com", "api.deepgram.com", "api.cartesia.ai"];

export function agentBackendUrl(): string {
  return process.env.AGENT_BACKEND_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000";
}

export function sandboxNetwork(): SandboxNetworkOpts {
  const backendHost = new URL(agentBackendUrl()).hostname;
  return {
    allowOut: [...new Set([backendHost, ...providerHosts])],
    denyOut: [ALL_TRAFFIC],
  };
}
