import { jwtVerify, SignJWT } from "jose";

export type AgentTokenClaims = {
  conversationId: string;
  userId: string;
};

const issuer = "voice-agent-web";
const audience = "voice-agent";

function key(secret: string) {
  if (secret.length < 32) throw new Error("Agent token secret must be at least 32 characters");
  return new TextEncoder().encode(secret);
}

export async function signAgentToken(
  claims: AgentTokenClaims,
  secret: string,
  expiresIn = "1h",
): Promise<string> {
  return new SignJWT({ cid: claims.conversationId })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.userId)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

export async function verifyAgentToken(token: string, secret: string): Promise<AgentTokenClaims> {
  const { payload } = await jwtVerify(token, key(secret), { issuer, audience });
  if (typeof payload.sub !== "string" || typeof payload.cid !== "string") {
    throw new Error("Agent token is missing claims");
  }
  return { conversationId: payload.cid, userId: payload.sub };
}
