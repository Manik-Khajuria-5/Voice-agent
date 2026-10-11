import { and, eq, gt, inArray, schema, sql } from "@voice-agent/db";
import { db } from "./db";

export type LimitReason = "already_active" | "rate_limited" | "daily_limit";

export class ConversationLimitError extends Error {
  constructor(readonly reason: LimitReason) {
    super(`Conversation limit reached: ${reason}`);
  }
}

export const limitStatus: Record<LimitReason, number> = {
  already_active: 409,
  rate_limited: 429,
  daily_limit: 429,
};

export const limitMessage: Record<LimitReason, string> = {
  already_active: "You already have a conversation in progress.",
  rate_limited: "Too many conversations started. Please wait a few minutes.",
  daily_limit: "You have used today's talk time. Please come back tomorrow.",
};

const maxStartsPerWindow = 10;
const startWindow = "10 minutes";
const maxCallSeconds = 30 * 60;

const dailyLimitSeconds = () => Number(process.env.DAILY_MINUTE_LIMIT || 60) * 60;

const conversations = schema.conversations;
const elapsedSeconds = sql<number>`coalesce(sum(coalesce(${conversations.durationSec}, extract(epoch from now() - ${conversations.startedAt})::int)), 0)::int`;

export async function secondsUsedToday(userId: string) {
  const [row] = await db
    .select({ used: elapsedSeconds })
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, userId),
        gt(conversations.startedAt, sql`now() - interval '24 hours'`),
        inArray(conversations.status, ["active", "ended"]),
      ),
    );
  return Number(row?.used ?? 0);
}

export async function remainingCallSeconds(userId: string) {
  const remaining = dailyLimitSeconds() - (await secondsUsedToday(userId));
  return Math.max(0, Math.min(maxCallSeconds, remaining));
}

export async function assertCanStart(userId: string) {
  const [live] = await db
    .select({ id: conversations.id })
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, userId),
        inArray(conversations.status, ["starting", "active"]),
        gt(
          sql`coalesce(${conversations.lastHeartbeatAt}, ${conversations.startedAt})`,
          sql`now() - interval '2 minutes'`,
        ),
      ),
    )
    .limit(1);
  if (live) throw new ConversationLimitError("already_active");

  const [recent] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, userId),
        gt(conversations.startedAt, sql`now() - ${startWindow}::interval`),
      ),
    );
  if (Number(recent?.count ?? 0) >= maxStartsPerWindow) {
    throw new ConversationLimitError("rate_limited");
  }

  if ((await remainingCallSeconds(userId)) <= 0) throw new ConversationLimitError("daily_limit");
}
