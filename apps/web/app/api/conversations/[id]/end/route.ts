import { schema } from "@voice-agent/db";
import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { after, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { endConversation } from "@/lib/orchestrator";
import { isUuid } from "@/lib/uuid";

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const { id } = await context.params;
  if (!isUuid(id)) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const [conversation] = await db
    .select({ id: schema.conversations.id })
    .from(schema.conversations)
    .where(and(eq(schema.conversations.id, id), eq(schema.conversations.userId, session.user.id)))
    .limit(1);
  if (!conversation) return NextResponse.json({ error: "not_found" }, { status: 404 });

  after(() => endConversation(id, "user_ended"));
  return NextResponse.json({ ok: true });
}
