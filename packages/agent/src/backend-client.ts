import type {
  ConversationContext,
  ProviderTokens,
  SearchRequest,
  SearchResult,
  Turn,
  UsageReport,
} from "@voice-agent/shared";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type BackendClientOptions = {
  baseUrl: string;
  token: string;
  fetchImpl?: FetchLike;
  maxAttempts?: number;
  baseDelayMs?: number;
};

class PermanentError extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class BackendClient {
  private readonly queue: Turn[] = [];
  private draining: Promise<void> | null = null;
  private readonly fetchImpl: FetchLike;
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;

  constructor(private readonly options: BackendClientOptions) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxAttempts = options.maxAttempts ?? 5;
    this.baseDelayMs = options.baseDelayMs ?? 250;
  }

  async getContext(): Promise<ConversationContext> {
    const response = await this.request("GET", "/api/internal/context");
    return (await response.json()) as ConversationContext;
  }

  async getProviderTokens(): Promise<ProviderTokens> {
    const response = await this.withRetry(() =>
      this.request("POST", "/api/internal/provider-tokens"),
    );
    return (await response.json()) as ProviderTokens;
  }

  async search(request: SearchRequest): Promise<SearchResult[]> {
    const response = await this.request("POST", "/api/internal/search", request);
    const body = (await response.json()) as { results: SearchResult[] };
    return body.results;
  }

  saveTurn(turn: Turn): void {
    this.queue.push(turn);
    this.draining ??= this.drain().finally(() => {
      this.draining = null;
    });
  }

  async flush(): Promise<void> {
    while (this.draining) await this.draining;
  }

  async end(reason: string, usage?: UsageReport): Promise<void> {
    await this.flush();
    await this.withRetry(() => this.request("POST", "/api/internal/end", { reason, usage }));
  }

  startHeartbeat(intervalMs = 30_000): () => void {
    const timer = setInterval(() => {
      this.request("POST", "/api/internal/heartbeat").catch((error) => {
        console.error("heartbeat failed:", error);
      });
    }, intervalMs);
    timer.unref?.();
    return () => clearInterval(timer);
  }

  get pendingTurns(): number {
    return this.queue.length;
  }

  private async drain() {
    while (this.queue.length > 0) {
      const turn = this.queue[0];
      if (!turn) break;
      try {
        await this.withRetry(() => this.request("POST", "/api/internal/turns", turn));
      } catch (error) {
        console.error(`dropping turn ${turn.seq}:`, error);
      }
      this.queue.shift();
    }
  }

  private async withRetry<T>(operation: () => Promise<T>): Promise<T> {
    let lastError: unknown;
    for (let attempt = 0; attempt < this.maxAttempts; attempt++) {
      try {
        return await operation();
      } catch (error) {
        if (error instanceof PermanentError) throw error;
        lastError = error;
        if (attempt < this.maxAttempts - 1) await sleep(this.baseDelayMs * 2 ** attempt);
      }
    }
    throw lastError;
  }

  private async request(method: "GET" | "POST", path: string, body?: unknown) {
    const response = await this.fetchImpl(`${this.options.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.options.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.ok) return response;
    const message = `${method} ${path} failed with ${response.status}`;
    if (response.status >= 400 && response.status < 500 && response.status !== 429) {
      throw new PermanentError(message);
    }
    throw new Error(message);
  }
}
