import { ALL_TRAFFIC, Secret } from "e2b";
import { afterEach, describe, expect, it } from "vitest";
import { sandboxNetwork } from "../lib/sandbox-network";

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
