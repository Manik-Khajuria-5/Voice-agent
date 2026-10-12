import { endConversationSchema } from "@voice-agent/shared";
import { after, NextResponse } from "next/server";
import { authenticateAgent, badRequest, unauthorized } from "@/lib/internal-auth";
import { endConversation } from "@/lib/orchestrator";
import { agentUsageRows, recordUsage } from "@/lib/usage";

export async function POST(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();

  const parsed = endConversationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  const { reason, usage } = parsed.data;
  after(async () => {
    if (usage) await recordUsage(claims.conversationId, agentUsageRows(usage));
    await endConversation(claims.conversationId, reason);
  });
  return NextResponse.json({ ok: true });
}
