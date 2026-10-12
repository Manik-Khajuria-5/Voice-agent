import { eq, schema, sql } from "@voice-agent/db";
import type { UsageReport } from "@voice-agent/shared";
import { db } from "./db";

type Channel = (typeof schema.conversationChannel.enumValues)[number];
type UsageKind = (typeof schema.usageKind.enumValues)[number];
type UsageRow = { kind: UsageKind; quantity: number; unit: string; costUsd: number };

const claudePerMillion: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-opus-5-5": { input: 4, output: 20 },
};

const price = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
};

export function agentUsageRows(usage: UsageReport): UsageRow[] {
  const llm = claudePerMillion[usage.llmModel] ?? claudePerMillion["claude-haiku-5-5"];
  const rows: UsageRow[] = [
    {
      kind: "llm",
      quantity: usage.llmInputTokens,
      unit: `input_tokens:${usage.llmModel}`,
      costUsd: (usage.llmInputTokens / 1e6) * (llm?.input ?? 0),
    },
    {
      kind: "llm",
      quantity: usage.llmOutputTokens,
      unit: `output_tokens:${usage.llmModel}`,
      costUsd: (usage.llmOutputTokens / 1e6) * (llm?.output ?? 0),
    },
    {
      kind: "stt",
      quantity: usage.sttSeconds,
      unit: "seconds",
      costUsd: (usage.sttSeconds / 60) * price("PRICE_STT_PER_MINUTE", 0.0077),
    },
    {
      kind: "tts",
      quantity: usage.ttsCharacters,
      unit: "characters",
      costUsd: (usage.ttsCharacters / 1000) * price("PRICE_TTS_PER_1K_CHARS", 0.03),
    },
  ];
  return rows.filter((row) => row.quantity > 0);
}

export function platformUsageRows(call: {
  durationSec: number | null;
  channel: Channel;
  sandboxId: string | null;
}): UsageRow[] {
  const seconds = call.durationSec ?? 0;
  if (seconds <= 0) return [];
  const rows: UsageRow[] = [];
  if (call.sandboxId) {
    rows.push({
      kind: "e2b",
      quantity: seconds,
      unit: "seconds",
      costUsd: (seconds / 3600) * price("PRICE_E2B_PER_HOUR", 0.08),
    });
  }
  if (call.channel !== "web") {
    const minutes = Math.ceil(seconds / 60);
    rows.push({
      kind: "twilio",
      quantity: minutes,
      unit: "minutes",
      costUsd: minutes * price("PRICE_TWILIO_PER_MINUTE", 0.014),
    });
  }
  return rows;
}

export async function recordUsage(conversationId: string, rows: UsageRow[]) {
  if (rows.length === 0) return;
  await db.insert(schema.usageEvents).values(
    rows.map((row) => ({
      conversationId,
      kind: row.kind,
      quantity: row.quantity.toFixed(4),
      unit: row.unit,
      costUsd: row.costUsd.toFixed(6),
    })),
  );
}

export async function conversationCost(conversationId: string) {
  const [row] = await db
    .select({ total: sql<string | null>`sum(${schema.usageEvents.costUsd})` })
    .from(schema.usageEvents)
    .where(eq(schema.usageEvents.conversationId, conversationId));
  return row?.total ? Number(row.total) : null;
}
