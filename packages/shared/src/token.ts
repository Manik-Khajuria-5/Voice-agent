import { importJWK, type JWK, jwtVerify, SignJWT } from "jose";

export type AgentTokenClaims = {
  conversationId: string;
  userId: string;
};

export type TicketChannel = "web" | "phone";

export type TicketClaims = AgentTokenClaims & {
  channel: TicketChannel;
  ticketId: string;
  expiresAt: number;
};

export type TicketKey = Awaited<ReturnType<typeof importJWK>>;

const issuer = "voice-agent-web";
const internalAudience = "voice-agent-internal";
const ticketAudience = "voice-agent-ws";
const ticketAlgorithm = "EdDSA";

function key(secret: string) {
  if (secret.length < 32) throw new Error("Agent token secret must be at least 32 characters");
  return new TextEncoder().encode(secret);
}

export async function signAgentToken(
  claims: AgentTokenClaims,
  secret: string,
  expiresIn = "45m",
): Promise<string> {
  return new SignJWT({ cid: claims.conversationId, typ: "agent" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(claims.userId)
    .setIssuer(issuer)
    .setAudience(internalAudience)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(key(secret));
}

export async function verifyAgentToken(token: string, secret: string): Promise<AgentTokenClaims> {
  const { payload } = await jwtVerify(token, key(secret), {
    issuer,
    audience: internalAudience,
    algorithms: ["HS256"],
  });
  if (
    payload.typ !== "agent" ||
    typeof payload.sub !== "string" ||
    typeof payload.cid !== "string"
  ) {
    throw new Error("Agent token is missing claims");
  }
  return { conversationId: payload.cid, userId: payload.sub };
}

function parseJwk(json: string, needsPrivate: boolean): JWK {
  const jwk = JSON.parse(json) as JWK;
  if (jwk.kty !== "OKP" || jwk.crv !== "Ed25519" || typeof jwk.x !== "string") {
    throw new Error("Ticket key must be an Ed25519 JWK");
  }
  if (needsPrivate && typeof jwk.d !== "string") throw new Error("Ticket signing key is missing d");
  return needsPrivate ? jwk : { kty: jwk.kty, crv: jwk.crv, x: jwk.x };
}

export async function importTicketSigningKey(json: string): Promise<TicketKey> {
  return importJWK(parseJwk(json, true), ticketAlgorithm);
}

export async function importTicketVerifyKey(json: string): Promise<TicketKey> {
  return importJWK(parseJwk(json, false), ticketAlgorithm);
}

export function ticketPublicJwk(signingKeyJson: string): string {
  return JSON.stringify(parseJwk(signingKeyJson, false));
}

export async function signConnectionTicket(
  claims: AgentTokenClaims & { channel: TicketChannel },
  signingKey: TicketKey,
  ttlSeconds: number,
): Promise<string> {
  return new SignJWT({ cid: claims.conversationId, ch: claims.channel })
    .setProtectedHeader({ alg: ticketAlgorithm })
    .setSubject(claims.userId)
    .setIssuer(issuer)
    .setAudience(ticketAudience)
    .setJti(crypto.randomUUID())
    .setIssuedAt()
    .setExpirationTime(`${Math.max(1, Math.round(ttlSeconds))}s`)
    .sign(signingKey);
}

export async function verifyConnectionTicket(
  ticket: string,
  verifyKey: TicketKey,
): Promise<TicketClaims> {
  const { payload } = await jwtVerify(ticket, verifyKey, {
    issuer,
    audience: ticketAudience,
    algorithms: [ticketAlgorithm],
  });
  const { sub, cid, ch, jti, exp } = payload;
  if (
    typeof sub !== "string" ||
    typeof cid !== "string" ||
    (ch !== "web" && ch !== "phone") ||
    typeof jti !== "string" ||
    typeof exp !== "number"
  ) {
    throw new Error("Connection ticket is missing claims");
  }
  return { conversationId: cid, userId: sub, channel: ch, ticketId: jti, expiresAt: exp };
}
