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

const forwardedSettings = ["AGENT_MODEL", "DEEPGRAM_MODEL", "CARTESIA_VOICE_ID", "CARTESIA_MODEL"];

export function agentProviderEnv(
  env: Record<string, string | undefined> = process.env,
): Record<string, string> {
  const result: Record<string, string> = {};
  const copy = (name: string) => {
    const value = env[name];
    if (value) result[name] = value;
  };
  forwardedSettings.forEach(copy);
  if (env.E2B_ANTHROPIC_SECRET) {
    result.ANTHROPIC_API_KEY = injectedKeyPlaceholder;
    result.NODE_EXTRA_CA_CERTS = systemCaBundle;
  } else {
    copy("ANTHROPIC_API_KEY");
  }
  if (env.VOICE_PROVIDER_TOKENS === "1") {
    result.VOICE_PROVIDER_TOKENS = "1";
  } else {
    copy("DEEPGRAM_API_KEY");
    copy("CARTESIA_API_KEY");
  }
  return result;
}
