import { timingSafeEqual } from "node:crypto";
import { type AgentTokenClaims, verifyAgentToken } from "@voice-agent/shared";
import type { AgentConfig } from "./config";

function sameToken(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function authorize(
  token: string | null,
  config: AgentConfig,
): Promise<AgentTokenClaims | null> {
  if (!token) return null;
  const sandbox = config.sandboxSession;
  if (sandbox) {
    return sameToken(token, sandbox.token)
      ? { conversationId: sandbox.conversationId, userId: sandbox.userId }
      : null;
  }
  if (!config.tokenSecret) return null;
  try {
    return await verifyAgentToken(token, config.tokenSecret);
  } catch {
    return null;
  }
}
