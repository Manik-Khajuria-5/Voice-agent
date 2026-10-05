import { asc, eq, schema } from "@voice-agent/db";
import { db } from "../db";

export async function loadTranscript(conversationId: string) {
  const [conversation] = await db
    .select({
      id: schema.conversations.id,
      userId: schema.conversations.userId,
      startedAt: schema.conversations.startedAt,
    })
    .from(schema.conversations)
    .where(eq(schema.conversations.id, conversationId))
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
  const spoken = messages.filter((message) => message.role !== "system");
  const text = spoken
    .map(
      (message) =>
        `${message.role === "user" ? "User" : "Assistant"}: ${message.content}${message.interrupted ? " [interrupted]" : ""}`,
    )
    .join("\n");
  return { conversation, messages: spoken, text };
}
