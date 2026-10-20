import {
  ALL_TRAFFIC,
  type SandboxIamOpts,
  type SandboxNetworkOpts,
  type SandboxNetworkRule,
  Secret,
} from "e2b";

export const providerHosts = ["api.anthropic.com", "api.deepgram.com", "api.cartesia.ai"];

export const injectedKeyPlaceholder = "injected-by-e2b";

export const systemCaBundle = "/etc/ssl/certs/ca-certificates.crt";

export function agentBackendUrl(): string {
  return process.env.AGENT_BACKEND_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000";
}

export const workloadAudience = "voice-agent-internal";

export const workloadPlaceholderToken = "workload-identity";

export function workloadIdentityEnabled(): boolean {
  return process.env.E2B_WORKLOAD_IDENTITY === "1";
}

export function sandboxIam(): SandboxIamOpts | undefined {
  if (!workloadIdentityEnabled()) return undefined;
  return {
    tokens: { backend: Secret.iamToken({ audience: workloadAudience, tokenType: "JWT-SVID" }) },
  };
}

export function anthropicSecretName(): string | null {
  return process.env.E2B_ANTHROPIC_SECRET || null;
}

export function sandboxNetwork(): SandboxNetworkOpts {
  const backend = new URL(agentBackendUrl());
  const secret = anthropicSecretName();
  const rules: Record<string, SandboxNetworkRule[]> = {};
  if (secret) {
    rules["api.anthropic.com"] = [
      { transform: { headers: { Authorization: `Bearer ${Secret.fill(secret)}` } } },
    ];
  }
  if (workloadIdentityEnabled()) {
    if (backend.protocol !== "https:") {
      throw new Error("Workload identity needs an https AGENT_BACKEND_URL");
    }
    rules[backend.hostname] = [
      { transform: ({ iam }) => ({ headers: { Authorization: `Bearer ${iam.tokens.backend}` } }) },
    ];
  }
  return {
    allowOut: [...new Set([backend.hostname, ...providerHosts])],
    denyOut: [ALL_TRAFFIC],
    ...(Object.keys(rules).length > 0 ? { rules } : {}),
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
  if (env.E2B_ANTHROPIC_SECRET || env.E2B_WORKLOAD_IDENTITY === "1") {
    result.NODE_EXTRA_CA_CERTS = systemCaBundle;
  }
  if (env.E2B_ANTHROPIC_SECRET) {
    result.ANTHROPIC_API_KEY = injectedKeyPlaceholder;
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
