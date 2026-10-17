import {
  importTicketSigningKey,
  signConnectionTicket,
  type TicketChannel,
  type TicketKey,
  ticketPublicJwk,
} from "@voice-agent/shared";

const ticketTtlSeconds: Record<TicketChannel, number> = { web: 60, phone: 180 };

let signingKey: Promise<TicketKey> | undefined;

function signingKeyJson(): string {
  const value = process.env.TICKET_SIGNING_KEY;
  if (!value) throw new Error("TICKET_SIGNING_KEY is not set");
  return value;
}

export function ticketVerifyJwk(): string {
  return ticketPublicJwk(signingKeyJson());
}

export async function issueTicket(conversationId: string, userId: string, channel: TicketChannel) {
  signingKey ??= importTicketSigningKey(signingKeyJson());
  return signConnectionTicket(
    { conversationId, userId, channel },
    await signingKey,
    ticketTtlSeconds[channel],
  );
}

export function allowedOrigins(): string {
  return process.env.ALLOWED_ORIGINS || process.env.BETTER_AUTH_URL || "";
}
