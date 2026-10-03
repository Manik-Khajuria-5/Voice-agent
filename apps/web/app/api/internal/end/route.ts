import { endConversationSchema } from "@voice-agent/shared";
import { after, NextResponse } from "next/server";
import { authenticateAgent, badRequest, unauthorized } from "@/lib/internal-auth";
import { endConversation } from "@/lib/orchestrator";

export async function POST(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();

  const parsed = endConversationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  after(() => endConversation(claims.conversationId, parsed.data.reason));
  return NextResponse.json({ ok: true });
}
