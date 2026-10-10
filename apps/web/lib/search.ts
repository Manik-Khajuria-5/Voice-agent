import {
  and,
  cosineDistance,
  desc,
  eq,
  gte,
  inArray,
  lt,
  ne,
  type SQL,
  schema,
  sql,
} from "@voice-agent/db";
import type { SearchRequest, SearchResult } from "@voice-agent/shared";
import { db } from "./db";
import { embed, rerank } from "./voyage";

const candidateLimit = 20;
const resultLimit = 5;
const minimumScore = 0.2;
const dayMs = 24 * 60 * 60 * 1000;

const chunks = schema.messageChunks;

function scope(userId: string, excludeConversationId: string, request: SearchRequest) {
  const filters: SQL[] = [
    eq(chunks.userId, userId),
    ne(chunks.conversationId, excludeConversationId),
  ];
  if (request.from) filters.push(gte(chunks.conversationStartedAt, new Date(request.from)));
  if (request.to) {
    filters.push(
      lt(chunks.conversationStartedAt, new Date(new Date(request.to).getTime() + dayMs)),
    );
  }
  return and(...filters);
}

const columns = {
  id: chunks.id,
  conversationId: chunks.conversationId,
  content: chunks.content,
  startedAt: chunks.conversationStartedAt,
};

export async function searchPastConversations(
  userId: string,
  excludeConversationId: string,
  request: SearchRequest,
): Promise<SearchResult[]> {
  const [queryEmbedding] = await embed([request.query], "query");
  if (!queryEmbedding) return [];
  const where = scope(userId, excludeConversationId, request);
  const textQuery = sql`websearch_to_tsquery('english', ${request.query})`;
  const textVector = sql`to_tsvector('english', ${chunks.content})`;

  const [semantic, keyword] = await Promise.all([
    db
      .select(columns)
      .from(chunks)
      .where(where)
      .orderBy(cosineDistance(chunks.embedding, queryEmbedding))
      .limit(candidateLimit),
    db
      .select(columns)
      .from(chunks)
      .where(and(where, sql`${textVector} @@ ${textQuery}`))
      .orderBy(desc(sql`ts_rank(${textVector}, ${textQuery})`))
      .limit(candidateLimit),
  ]);

  const candidates = [...new Map([...semantic, ...keyword].map((hit) => [hit.id, hit])).values()];
  const ranked = await rerank(
    request.query,
    candidates.map((hit) => hit.content),
    resultLimit,
  );
  const top = ranked
    .filter((item) => item.score >= minimumScore)
    .flatMap((item) => {
      const hit = candidates[item.index];
      return hit ? [{ ...hit, score: item.score }] : [];
    });
  if (top.length === 0) return [];

  const titles = await db
    .select({ id: schema.conversations.id, title: schema.conversations.title })
    .from(schema.conversations)
    .where(inArray(schema.conversations.id, [...new Set(top.map((hit) => hit.conversationId))]));
  const titleById = new Map(titles.map((row) => [row.id, row.title]));

  return top.map((hit) => ({
    conversationId: hit.conversationId,
    startedAt: hit.startedAt.toISOString(),
    title: titleById.get(hit.conversationId) ?? null,
    content: hit.content,
    score: hit.score,
  }));
}
