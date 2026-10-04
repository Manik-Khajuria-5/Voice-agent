import { schema } from "@voice-agent/db";
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { authenticateAgent, unauthorized } from "@/lib/internal-auth";

export async function POST(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();

  await db
    .update(schema.conversations)
    .set({ status: "active", lastHeartbeatAt: new Date() })
    .where(eq(schema.conversations.id, claims.conversationId));
  return NextResponse.json({ ok: true });
}
