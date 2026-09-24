import { schema } from "@voice-agent/db";
import { endConversationSchema } from "@voice-agent/shared";
import { eq, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authenticateAgent, badRequest, unauthorized } from "@/lib/internal-auth";

export async function POST(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();

  const parsed = endConversationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  await db
    .update(schema.conversations)
    .set({
      status: "ended",
      endReason: parsed.data.reason,
      endedAt: new Date(),
      durationSec: sql`extract(epoch from now() - ${schema.conversations.startedAt})::int`,
    })
    .where(eq(schema.conversations.id, claims.conversationId));

  return NextResponse.json({ ok: true });
}
