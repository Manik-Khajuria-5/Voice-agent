import { ALL_TRAFFIC, type SandboxNetworkOpts, Secret } from "e2b";

export const providerHosts = ["api.anthropic.com", "api.deepgram.com", "api.cartesia.ai"];

export const injectedKeyPlaceholder = "injected-by-e2b";

export const systemCaBundle = "/etc/ssl/certs/ca-certificates.crt";

export function agentBackendUrl(): string {
  return process.env.AGENT_BACKEND_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000";
}

export function anthropicSecretName(): string | null {
  return process.env.E2B_ANTHROPIC_SECRET || null;
}

export function sandboxNetwork(): SandboxNetworkOpts {
  const backendHost = new URL(agentBackendUrl()).hostname;
  const secret = anthropicSecretName();
  return {
    allowOut: [...new Set([backendHost, ...providerHosts])],
    denyOut: [ALL_TRAFFIC],
    ...(secret
      ? {
          rules: {
            "api.anthropic.com": [
              { transform: { headers: { Authorization: `Bearer ${Secret.fill(secret)}` } } },
            ],
          },
        }
      : {}),
  };
}
