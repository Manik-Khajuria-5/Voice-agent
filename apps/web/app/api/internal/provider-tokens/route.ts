import { NextResponse } from "next/server";
import { authenticateAgent, unauthorized } from "@/lib/internal-auth";
import { mintProviderTokens } from "@/lib/provider-tokens";

export async function POST(request: Request) {
  const claims = await authenticateAgent(request);
  if (!claims) return unauthorized();
  try {
    return NextResponse.json(await mintProviderTokens(), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    console.error("provider token request failed:", error);
    return NextResponse.json({ error: "provider_unavailable" }, { status: 502 });
  }
}
