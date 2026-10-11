import { and, desc, eq, isNotNull, schema } from "@voice-agent/db";
import type { ConversationContext } from "@voice-agent/shared";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authenticateAgent, unauthorized } from "@/lib/internal-auth";
import { remainingCallSeconds } from "@/lib/limits";

const memoryLimit = 50;
const summaryLimit = 3;

export async function GET(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();

  const [user] = await db
    .select({ id: schema.user.id, name: schema.user.name })
    .from(schema.user)
    .where(eq(schema.user.id, claims.userId))
    .limit(1);
  if (!user) return unauthorized();

  const memories = await db
    .select({ fact: schema.memories.fact })
    .from(schema.memories)
    .where(eq(schema.memories.userId, claims.userId))
    .orderBy(desc(schema.memories.updatedAt))
    .limit(memoryLimit);

  const summaries = await db
    .select({
      startedAt: schema.conversations.startedAt,
      title: schema.conversations.title,
      summary: schema.conversations.summary,
    })
    .from(schema.conversations)
    .where(
      and(
        eq(schema.conversations.userId, claims.userId),
        eq(schema.conversations.status, "ended"),
        isNotNull(schema.conversations.summary),
      ),
    )
    .orderBy(desc(schema.conversations.startedAt))
    .limit(summaryLimit);

  const context: ConversationContext = {
    conversationId: claims.conversationId,
    user,
    memories: memories.map((memory) => memory.fact),
    maxDurationSec: await remainingCallSeconds(claims.userId),
    recentSummaries: summaries.map((row) => ({
      startedAt: row.startedAt.toISOString(),
      title: row.title,
      summary: row.summary ?? "",
    })),
  };
  return NextResponse.json(context);
}
