import { and, eq, inArray, schema } from "@voice-agent/db";
import {
  type AgentTokenClaims,
  looksLikeWorkloadToken,
  verifyAgentToken,
  verifyWorkloadToken,
} from "@voice-agent/shared";
import { NextResponse } from "next/server";
import { db } from "./db";
import { workloadAudience, workloadIdentityEnabled } from "./sandbox-network";

const liveStatuses = ["starting", "active"] as const;

async function authenticateWorkload(token: string): Promise<AgentTokenClaims | null> {
  const projectId = process.env.E2B_PROJECT_ID;
  if (!workloadIdentityEnabled() || !projectId) return null;
  let sandboxId: string;
  try {
    ({ sandboxId } = await verifyWorkloadToken(token, { audience: workloadAudience, projectId }));
  } catch {
    return null;
  }
  const rows = await db
    .select({ id: schema.conversations.id, userId: schema.conversations.userId })
    .from(schema.conversations)
    .where(
      and(
        eq(schema.conversations.sandboxId, sandboxId),
        inArray(schema.conversations.status, [...liveStatuses]),
      ),
    )
    .limit(2);
  const [row] = rows;
  return rows.length === 1 && row ? { conversationId: row.id, userId: row.userId } : null;
}

export function agentTokenSecret(): string {
  const secret = process.env.AGENT_TOKEN_SECRET;
  if (!secret) throw new Error("AGENT_TOKEN_SECRET is not set");
  return secret;
}

export async function authenticateAgent(request: Request): Promise<AgentTokenClaims | null> {
  const header = request.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  const token = header.slice("Bearer ".length);
  if (looksLikeWorkloadToken(token)) return authenticateWorkload(token);
  let claims: AgentTokenClaims;
  try {
    claims = await verifyAgentToken(token, agentTokenSecret());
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
        inArray(schema.conversations.status, [...liveStatuses]),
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
