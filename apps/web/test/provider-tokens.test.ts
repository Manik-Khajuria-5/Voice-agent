import { afterEach, describe, expect, it } from "vitest";
import { cartesiaToken, deepgramToken, mintProviderTokens } from "../lib/provider-tokens";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

type Call = { url: string; init?: RequestInit };

function recorder(responses: Record<string, unknown>) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const body = Object.entries(responses).find(([prefix]) => url.startsWith(prefix))?.[1];
    return body ? Response.json(body) : new Response("nope", { status: 403 });
  };
  return { calls, fetchImpl };
}

describe("provider tokens", () => {
  it("requests a short Deepgram grant with the server key", async () => {
    const { calls, fetchImpl } = recorder({
      "https://api.deepgram.com": { access_token: "dg-temp", expires_in: 60 },
    });
    const result = await deepgramToken("dg-key", fetchImpl);
    expect(result.token).toBe("dg-temp");
    expect(calls[0]?.url).toBe("https://api.deepgram.com/v1/auth/grant");
    expect(new Headers(calls[0]?.init?.headers).get("authorization")).toBe("Token dg-key");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ ttl_seconds: 60 });
  });

  it("requests a TTS-only Cartesia access token", async () => {
    const { calls, fetchImpl } = recorder({ "https://api.cartesia.ai": { token: "ca-temp" } });
    const result = await cartesiaToken("ca-key", fetchImpl);
    expect(result.token).toBe("ca-temp");
    const headers = new Headers(calls[0]?.init?.headers);
    expect(headers.get("authorization")).toBe("Bearer ca-key");
    expect(headers.get("cartesia-version")).toBeTruthy();
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      grants: { tts: true },
      expires_in: 300,
    });
  });

  it("never returns the long-lived keys", async () => {
    process.env.DEEPGRAM_API_KEY = "dg-key";
    process.env.CARTESIA_API_KEY = "ca-key";
    const { fetchImpl } = recorder({
      "https://api.deepgram.com": { access_token: "dg-temp" },
      "https://api.cartesia.ai": { token: "ca-temp" },
    });
    const tokens = await mintProviderTokens(fetchImpl);
    expect(JSON.stringify(tokens)).not.toMatch(/dg-key|ca-key/);
    expect(tokens.deepgram.token).toBe("dg-temp");
    expect(tokens.cartesia.token).toBe("ca-temp");
  });

  it("fails when a provider refuses", async () => {
    const { fetchImpl } = recorder({});
    await expect(deepgramToken("bad", fetchImpl)).rejects.toThrow(/403/);
  });
});
