import type { ProviderTokens } from "@voice-agent/shared";
import { describe, expect, it } from "vitest";
import { ProviderTokenCache, staticKey } from "../src/speech/credentials";

const tokens = (suffix: string, expiresAt: number): ProviderTokens => ({
  deepgram: { token: `dg-${suffix}`, expiresAt },
  cartesia: { token: `ca-${suffix}`, expiresAt },
});

describe("provider credentials", () => {
  it("wraps a static key", async () => {
    await expect(staticKey("k")()).resolves.toEqual({ kind: "key", value: "k" });
  });

  it("shares one fetch between providers and concurrent callers", async () => {
    let fetches = 0;
    const cache = new ProviderTokenCache(
      async () => {
        fetches++;
        return tokens("1", 1000);
      },
      () => 0,
    );
    const results = await Promise.all([
      cache.source("deepgram")(),
      cache.source("cartesia")(),
      cache.source("deepgram")(),
    ]);
    expect(results.map((result) => result.value)).toEqual(["dg-1", "ca-1", "dg-1"]);
    expect(results[0]?.kind).toBe("token");
    expect(fetches).toBe(1);
  });

  it("refreshes tokens shortly before they expire", async () => {
    let now = 0;
    let fetches = 0;
    const cache = new ProviderTokenCache(
      async () => tokens(String(++fetches), 60),
      () => now,
    );
    await expect(cache.source("deepgram")()).resolves.toMatchObject({ value: "dg-1" });
    now = 50;
    await expect(cache.source("deepgram")()).resolves.toMatchObject({ value: "dg-2" });
  });

  it("retries after a failed fetch", async () => {
    let fail = true;
    const cache = new ProviderTokenCache(async () => {
      if (fail) {
        fail = false;
        throw new Error("down");
      }
      return tokens("ok", Date.now() / 1000 + 600);
    });
    await expect(cache.source("cartesia")()).rejects.toThrow("down");
    await expect(cache.source("cartesia")()).resolves.toMatchObject({ value: "ca-ok" });
  });
});
