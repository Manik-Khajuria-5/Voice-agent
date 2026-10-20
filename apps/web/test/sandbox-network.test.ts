import { ALL_TRAFFIC, type SandboxNetworkRule, Secret } from "e2b";
import { afterEach, describe, expect, it } from "vitest";
import {
  agentProviderEnv,
  injectedKeyPlaceholder,
  sandboxIam,
  sandboxNetwork,
} from "../lib/sandbox-network";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("sandboxNetwork", () => {
  it("allows only the backend and the voice providers", () => {
    process.env.AGENT_BACKEND_URL = "https://voice.example.com/app";
    expect(sandboxNetwork()).toEqual({
      allowOut: ["voice.example.com", "api.anthropic.com", "api.deepgram.com", "api.cartesia.ai"],
      denyOut: [ALL_TRAFFIC],
    });
  });

  it("injects the Anthropic key from an E2B secret when configured", () => {
    process.env.E2B_ANTHROPIC_SECRET = "anthropic-api-key";
    const rule = sandboxNetwork().rules as Record<string, { transform: unknown }[]>;
    expect(rule["api.anthropic.com"]?.[0]?.transform).toEqual({
      headers: { Authorization: `Bearer ${Secret.fill("anthropic-api-key")}` },
    });
  });

  it("injects a workload identity token for the backend over https", () => {
    process.env.E2B_WORKLOAD_IDENTITY = "1";
    process.env.AGENT_BACKEND_URL = "https://voice.example.com";
    const rules = sandboxNetwork().rules as Record<string, SandboxNetworkRule[]>;
    const transform = rules["voice.example.com"]?.[0]?.transform;
    expect(typeof transform).toBe("function");
    const resolved = (transform as (ctx: unknown) => unknown)({
      iam: { tokens: { backend: "PLACEHOLDER" } },
    });
    expect(resolved).toEqual({ headers: { Authorization: "Bearer PLACEHOLDER" } });
    expect(sandboxIam()?.tokens?.backend).toMatchObject({ tokenType: "JWT-SVID" });
  });

  it("refuses workload identity with a plain http backend", () => {
    process.env.E2B_WORKLOAD_IDENTITY = "1";
    process.env.AGENT_BACKEND_URL = "http://voice.example.com";
    expect(() => sandboxNetwork()).toThrow(/https/);
  });

  it("adds no rules without a secret", () => {
    delete process.env.E2B_ANTHROPIC_SECRET;
    expect(sandboxNetwork().rules).toBeUndefined();
  });

  it("falls back to the auth URL for the backend host", () => {
    delete process.env.AGENT_BACKEND_URL;
    process.env.BETTER_AUTH_URL = "https://app.example.org";
    expect(sandboxNetwork().allowOut).toContain("app.example.org");
  });
});

describe("agentProviderEnv", () => {
  const full = {
    DATABASE_URL: "postgres://secret",
    AGENT_TOKEN_SECRET: "x".repeat(40),
    TICKET_SIGNING_KEY: "{}",
    E2B_API_KEY: "e2b",
    ANTHROPIC_API_KEY: "sk-ant",
    DEEPGRAM_API_KEY: "dg",
    CARTESIA_API_KEY: "ca",
    CARTESIA_VOICE_ID: "voice",
  };

  it("never forwards backend secrets", () => {
    const env = agentProviderEnv(full);
    for (const name of [
      "DATABASE_URL",
      "AGENT_TOKEN_SECRET",
      "TICKET_SIGNING_KEY",
      "E2B_API_KEY",
    ]) {
      expect(env).not.toHaveProperty(name);
    }
  });

  it("forwards provider keys only when no safer mode is on", () => {
    expect(agentProviderEnv(full)).toMatchObject({
      ANTHROPIC_API_KEY: "sk-ant",
      DEEPGRAM_API_KEY: "dg",
      CARTESIA_API_KEY: "ca",
    });
  });

  it("keeps every long-lived provider key out with secrets and provider tokens", () => {
    const env = agentProviderEnv({
      ...full,
      E2B_ANTHROPIC_SECRET: "anthropic-api-key",
      VOICE_PROVIDER_TOKENS: "1",
    });
    expect(env.ANTHROPIC_API_KEY).toBe(injectedKeyPlaceholder);
    expect(env.VOICE_PROVIDER_TOKENS).toBe("1");
    expect(env).not.toHaveProperty("DEEPGRAM_API_KEY");
    expect(env).not.toHaveProperty("CARTESIA_API_KEY");
    expect(JSON.stringify(env)).not.toMatch(/sk-ant|"dg"|"ca"/);
  });
});
