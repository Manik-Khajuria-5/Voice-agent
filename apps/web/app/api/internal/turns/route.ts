import { schema } from "@voice-agent/db";
import { turnSchema } from "@voice-agent/shared";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authenticateAgent, badRequest, unauthorized } from "@/lib/internal-auth";

export async function POST(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();

  const parsed = turnSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);
  const turn = parsed.data;

  await db
    .insert(schema.messages)
    .values({
      conversationId: claims.conversationId,
      seq: turn.seq,
      role: turn.role,
      content: turn.content,
      interrupted: turn.interrupted,
      startedAt: new Date(turn.startedAt),
      endedAt: turn.endedAt ? new Date(turn.endedAt) : null,
    })
    .onConflictDoNothing({ target: [schema.messages.conversationId, schema.messages.seq] });

  await db
    .update(schema.conversations)
    .set({ status: "active", lastHeartbeatAt: new Date() })
    .where(eq(schema.conversations.id, claims.conversationId));

  return NextResponse.json({ ok: true });
}
