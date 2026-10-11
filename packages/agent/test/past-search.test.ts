import type { SearchRequest, SearchResult } from "@voice-agent/shared";
import { describe, expect, it } from "vitest";
import { formatResults, PastConversationSearch } from "../src/past-search";

const result: SearchResult = {
  conversationId: "c1",
  startedAt: "2026-09-20T10:00:00.000Z",
  title: "Weekend reading",
  content: "User: I started reading Dune.",
  score: 0.8,
};

describe("PastConversationSearch", () => {
  it("caches repeated searches within a call", async () => {
    const calls: SearchRequest[] = [];
    const search = new PastConversationSearch({
      search: async (request) => {
        calls.push(request);
        return [result];
      },
    });
    const first = await search.tool.run({ query: "Book I mentioned" });
    const second = await search.tool.run({ query: "book i mentioned" });
    expect(first).toBe(second);
    expect(first).toContain("[2026-09-20, Weekend reading]");
    expect(calls).toHaveLength(1);
  });

  it("rejects invalid tool input", async () => {
    const search = new PastConversationSearch({ search: async () => [] });
    await expect(search.tool.run({ query: "" })).rejects.toThrow("Invalid search input");
  });

  it("says when nothing was found", () => {
    expect(formatResults([])).toBe("No matching past conversations were found.");
  });
});

describe("search prefetch", () => {
  it("starts one search when a partial mentions the past", async () => {
    const calls: SearchRequest[] = [];
    const search = new PastConversationSearch({
      search: async (request) => {
        calls.push(request);
        return [result];
      },
    });
    search.prefetch("what was the");
    search.prefetch("what was the book I mentioned");
    search.prefetch("what was the book I mentioned last time");
    expect(calls).toEqual([{ query: "what was the book I mentioned" }]);
    expect(await search.takePrefetched()).toEqual([result]);
    expect(await search.takePrefetched()).toEqual([]);
  });

  it("does not wait long for a slow search", async () => {
    const search = new PastConversationSearch({
      search: () => new Promise((resolve) => setTimeout(() => resolve([result]), 200)),
    });
    search.prefetch("do you remember my trip");
    expect(await search.takePrefetched(10)).toEqual([]);
  });
});
