import type { ProviderTokens } from "@voice-agent/shared";

export type ProviderCredential = { kind: "key" | "token"; value: string };

export type CredentialSource = () => Promise<ProviderCredential>;

export const staticKey =
  (value: string): CredentialSource =>
  async () => ({ kind: "key", value });

const refreshMarginSeconds = 15;

export class ProviderTokenCache {
  private current: ProviderTokens | null = null;
  private inflight: Promise<ProviderTokens> | null = null;

  constructor(
    private readonly fetchTokens: () => Promise<ProviderTokens>,
    private readonly now: () => number = () => Date.now() / 1000,
  ) {}

  source(provider: keyof ProviderTokens): CredentialSource {
    return async () => ({ kind: "token", value: (await this.tokens())[provider].token });
  }

  private async tokens(): Promise<ProviderTokens> {
    const current = this.current;
    const freshUntil = this.now() + refreshMarginSeconds;
    if (
      current &&
      current.deepgram.expiresAt > freshUntil &&
      current.cartesia.expiresAt > freshUntil
    ) {
      return current;
    }
    this.inflight ??= this.fetchTokens()
      .then((tokens) => {
        this.current = tokens;
        return tokens;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }
}
