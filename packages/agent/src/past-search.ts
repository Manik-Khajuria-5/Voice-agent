import type Anthropic from "@anthropic-ai/sdk";
import { type SearchRequest, type SearchResult, searchRequestSchema } from "@voice-agent/shared";

export type AgentTool = {
  definition: Anthropic.Tool;
  filler: string;
  run: (input: unknown) => Promise<string>;
};

export type SearchBackend = { search: (request: SearchRequest) => Promise<SearchResult[]> };

const definition: Anthropic.Tool = {
  name: "search_past_conversations",
  description:
    "Search the transcripts of the user's earlier conversations with you. Use it when the user refers to something they told you before that is not already in your context. Returns short excerpts with dates.",
  eager_input_streaming: true,
  input_schema: {
    type: "object",
    properties: {
      query: { type: "string", description: "What to look for, in plain words." },
      from: { type: "string", description: "Optional earliest date, as YYYY-MM-DD." },
      to: { type: "string", description: "Optional latest date, as YYYY-MM-DD." },
    },
    required: ["query"],
  },
};

export function formatResults(results: SearchResult[]): string {
  if (results.length === 0) return "No matching past conversations were found.";
  return results
    .map(
      (result) =>
        `[${result.startedAt.slice(0, 10)}${result.title ? `, ${result.title}` : ""}]\n${result.content}`,
    )
    .join("\n\n");
}

const recallPattern =
  /\b(remember|recall|last time|you said|i (told|mentioned|said)|we (talked|spoke|discussed)|did i (tell|mention|say))\b/i;

export const mentionsPast = (text: string) => recallPattern.test(text);

const cacheKey = (request: SearchRequest) =>
  JSON.stringify([request.query.toLowerCase(), request.from ?? "", request.to ?? ""]);

export class PastConversationSearch {
  private readonly cache = new Map<string, Promise<SearchResult[]>>();
  private prefetched: Promise<SearchResult[]> | null = null;

  constructor(private readonly backend: SearchBackend) {}

  search(request: SearchRequest): Promise<SearchResult[]> {
    const key = cacheKey(request);
    let pending = this.cache.get(key);
    if (!pending) {
      pending = this.backend.search(request);
      this.cache.set(key, pending);
      pending.catch(() => this.cache.delete(key));
    }
    return pending;
  }

  prefetch(partialText: string) {
    const query = partialText.trim().slice(0, 500);
    if (this.prefetched || !query || !mentionsPast(query)) return;
    this.prefetched = this.search({ query }).catch(() => []);
  }

  async takePrefetched(waitMs = 300): Promise<SearchResult[]> {
    const pending = this.prefetched;
    this.prefetched = null;
    if (!pending) return [];
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<SearchResult[]>((resolve) => {
      timer = setTimeout(() => resolve([]), waitMs);
    });
    const results = await Promise.race([pending, timeout]);
    clearTimeout(timer);
    return results;
  }

  readonly tool: AgentTool = {
    definition,
    filler: "Let me check.",
    run: async (input) => {
      const parsed = searchRequestSchema.safeParse(input);
      if (!parsed.success) throw new Error("Invalid search input");
      return formatResults(await this.search(parsed.data));
    },
  };
}
