import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { ConversationLimitError, limitStatus } from "@/lib/limits";
import { startConversation } from "@/lib/orchestrator";
import { issueTicket } from "@/lib/tickets";

export async function POST() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    const { conversationId, wsUrl } = await startConversation(session.user.id, "web");
    const ticket = await issueTicket(conversationId, session.user.id, "web");
    return NextResponse.json({ conversationId, wsUrl, ticket }, { status: 201 });
  } catch (error) {
    if (error instanceof ConversationLimitError) {
      return NextResponse.json({ error: error.reason }, { status: limitStatus[error.reason] });
    }
    console.error("failed to start conversation:", error);
    return NextResponse.json({ error: "agent_unavailable" }, { status: 503 });
  }
}
