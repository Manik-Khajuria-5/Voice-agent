import {
  type AgentTokenClaims,
  importTicketVerifyKey,
  signAgentToken,
  type TicketChannel,
  type TicketKey,
  verifyConnectionTicket,
} from "@voice-agent/shared";
import type { AgentConfig } from "./config";

export type AuthorizedConnection = AgentTokenClaims & { internalToken: string };

export type TicketVerifier = (
  ticket: string | null | undefined,
  channel: TicketChannel,
) => Promise<AuthorizedConnection | null>;

export function createTicketVerifier(
  config: Pick<AgentConfig, "ticketVerifyKey" | "sandboxSession" | "tokenSecret">,
  now: () => number = () => Date.now() / 1000,
): TicketVerifier {
  const keyPromise: Promise<TicketKey> = importTicketVerifyKey(config.ticketVerifyKey);
  const usedTickets = new Map<string, number>();

  const forgetExpired = () => {
    const current = now();
    for (const [ticketId, expiresAt] of usedTickets) {
      if (expiresAt < current) usedTickets.delete(ticketId);
    }
  };

  return async (ticket, channel) => {
    if (!ticket) return null;
    let claims: Awaited<ReturnType<typeof verifyConnectionTicket>>;
    try {
      claims = await verifyConnectionTicket(ticket, await keyPromise);
    } catch {
      return null;
    }
    if (claims.channel !== channel) return null;
    forgetExpired();
    if (usedTickets.has(claims.ticketId)) return null;
    usedTickets.set(claims.ticketId, claims.expiresAt);

    const sandbox = config.sandboxSession;
    let internalToken: string;
    if (sandbox) {
      if (claims.conversationId !== sandbox.conversationId || claims.userId !== sandbox.userId) {
        return null;
      }
      internalToken = sandbox.token;
    } else if (config.tokenSecret) {
      internalToken = await signAgentToken(claims, config.tokenSecret);
    } else {
      return null;
    }
    return { conversationId: claims.conversationId, userId: claims.userId, internalToken };
  };
}
