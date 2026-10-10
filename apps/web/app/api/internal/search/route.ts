import { searchRequestSchema } from "@voice-agent/shared";
import { NextResponse } from "next/server";
import { authenticateAgent, badRequest, unauthorized } from "@/lib/internal-auth";
import { searchPastConversations } from "@/lib/search";

export async function POST(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();

  const parsed = searchRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return badRequest(parsed.error.issues);

  try {
    const results = await searchPastConversations(
      claims.userId,
      claims.conversationId,
      parsed.data,
    );
    return NextResponse.json({ results });
  } catch (error) {
    console.error("search failed:", error);
    return NextResponse.json({ error: "search_failed" }, { status: 502 });
  }
}
