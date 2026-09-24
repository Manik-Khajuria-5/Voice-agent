import { schema } from "@voice-agent/db";
import { type AgentTokenClaims, verifyAgentToken } from "@voice-agent/shared";
import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "./db";

export function agentTokenSecret(): string {
  const secret = process.env.AGENT_TOKEN_SECRET;
  if (!secret) throw new Error("AGENT_TOKEN_SECRET is not set");
  return secret;
}

export async function authenticateAgent(request: Request): Promise<AgentTokenClaims | null> {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  let claims: AgentTokenClaims;
  try {
    claims = await verifyAgentToken(header.slice("Bearer ".length), agentTokenSecret());
  } catch {
    return null;
  }
  const [conversation] = await db
    .select({ id: schema.conversations.id })
    .from(schema.conversations)
    .where(
      and(
        eq(schema.conversations.id, claims.conversationId),
        eq(schema.conversations.userId, claims.userId),
        inArray(schema.conversations.status, ["starting", "active"]),
      ),
    )
    .limit(1);
  return conversation ? claims : null;
}

export function unauthorized() {
  return NextResponse.json({ error: "unauthorized" }, { status: 401 });
}

export function badRequest(details: unknown) {
  return NextResponse.json({ error: "bad_request", details }, { status: 400 });
}
