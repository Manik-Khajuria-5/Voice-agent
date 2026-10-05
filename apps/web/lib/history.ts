import { schema } from "@voice-agent/db";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "./db";

export function listConversations(userId: string, limit = 50) {
  return db
    .select({
      id: schema.conversations.id,
      channel: schema.conversations.channel,
      status: schema.conversations.status,
      title: schema.conversations.title,
      summary: schema.conversations.summary,
      durationSec: schema.conversations.durationSec,
      startedAt: schema.conversations.startedAt,
    })
    .from(schema.conversations)
    .where(eq(schema.conversations.userId, userId))
    .orderBy(desc(schema.conversations.startedAt))
    .limit(limit);
}

export async function getConversation(userId: string, conversationId: string) {
  const [conversation] = await db
    .select()
    .from(schema.conversations)
    .where(
      and(eq(schema.conversations.id, conversationId), eq(schema.conversations.userId, userId)),
    )
    .limit(1);
  if (!conversation) return null;
  const messages = await db
    .select({
      seq: schema.messages.seq,
      role: schema.messages.role,
      content: schema.messages.content,
      interrupted: schema.messages.interrupted,
    })
    .from(schema.messages)
    .where(eq(schema.messages.conversationId, conversationId))
    .orderBy(asc(schema.messages.seq));
  return { conversation, messages };
}
