import type { ProviderTokens } from "@voice-agent/shared";

const deepgramTtlSeconds = 60;
const cartesiaTtlSeconds = 300;
const cartesiaVersion = "2026-08-14";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const expiresAt = (seconds: number) => Math.floor(Date.now() / 1000) + seconds;

async function readJson<T>(response: Response, provider: string): Promise<T> {
  if (!response.ok) throw new Error(`${provider} token request failed with ${response.status}`);
  return (await response.json()) as T;
}

export async function deepgramToken(apiKey: string, fetchImpl: FetchLike = fetch) {
  const response = await fetchImpl("https://api.deepgram.com/v1/auth/grant", {
    method: "POST",
    headers: { authorization: `Token ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ ttl_seconds: deepgramTtlSeconds }),
  });
  const body = await readJson<{ access_token: string; expires_in?: number }>(response, "Deepgram");
  return { token: body.access_token, expiresAt: expiresAt(body.expires_in ?? deepgramTtlSeconds) };
}

export async function cartesiaToken(apiKey: string, fetchImpl: FetchLike = fetch) {
  const response = await fetchImpl("https://api.cartesia.ai/access-token", {
    method: "POST",
    headers: {
      authorization: `Bearer ${apiKey}`,
      "cartesia-version": cartesiaVersion,
      "content-type": "application/json",
    },
    body: JSON.stringify({ grants: { tts: true }, expires_in: cartesiaTtlSeconds }),
  });
  const body = await readJson<{ token: string }>(response, "Cartesia");
  return { token: body.token, expiresAt: expiresAt(cartesiaTtlSeconds) };
}

export async function mintProviderTokens(fetchImpl: FetchLike = fetch): Promise<ProviderTokens> {
  const deepgramKey = process.env.DEEPGRAM_API_KEY;
  const cartesiaKey = process.env.CARTESIA_API_KEY;
  if (!deepgramKey || !cartesiaKey) throw new Error("Voice provider keys are not set");
  const [deepgram, cartesia] = await Promise.all([
    deepgramToken(deepgramKey, fetchImpl),
    cartesiaToken(cartesiaKey, fetchImpl),
  ]);
  return { deepgram, cartesia };
}
