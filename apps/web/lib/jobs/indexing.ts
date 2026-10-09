import { eq, schema } from "@voice-agent/db";
import { type ChunkTurn, chunkTurns } from "../chunking";
import { db } from "../db";
import { embed } from "../voyage";
import type { ConversationSummary } from "./summarize";

export async function indexConversation(
  conversation: { id: string; userId: string; startedAt: Date },
  turns: ChunkTurn[],
  summary: ConversationSummary,
) {
  const pieces = [
    ...chunkTurns(turns).map((content) => ({ kind: "transcript" as const, content })),
    { kind: "summary" as const, content: `${summary.title}. ${summary.summary}` },
  ];
  const embeddings = await embed(
    pieces.map((piece) => piece.content),
    "document",
  );
  await db.batch([
    db.delete(schema.messageChunks).where(eq(schema.messageChunks.conversationId, conversation.id)),
    db.insert(schema.messageChunks).values(
      pieces.map((piece, index) => ({
        userId: conversation.userId,
        conversationId: conversation.id,
        kind: piece.kind,
        content: piece.content,
        embedding: embeddings[index] ?? [],
        conversationStartedAt: conversation.startedAt,
      })),
    ),
  ]);
  return pieces.length;
}
