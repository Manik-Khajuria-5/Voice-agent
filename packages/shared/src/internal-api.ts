import { z } from "zod";

export const turnSchema = z.object({
  seq: z.number().int().nonnegative().max(100_000),
  role: z.enum(["user", "assistant"]),
  content: z.string().max(20_000),
  interrupted: z.boolean().default(false),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable().default(null),
});

export type Turn = z.infer<typeof turnSchema>;

export const usageReportSchema = z.object({
  llmModel: z.string().min(1).max(100),
  llmInputTokens: z.number().int().nonnegative().max(50_000_000),
  llmOutputTokens: z.number().int().nonnegative().max(5_000_000),
  sttSeconds: z.number().nonnegative().max(7200),
  ttsCharacters: z.number().int().nonnegative().max(2_000_000),
});

export type UsageReport = z.infer<typeof usageReportSchema>;

export const endConversationSchema = z.object({
  reason: z.string().min(1).max(100),
  usage: usageReportSchema.optional(),
});

export type ConversationContext = {
  conversationId: string;
  user: { id: string; name: string };
  memories: string[];
  maxDurationSec: number | null;
  recentSummaries: { startedAt: string; title: string | null; summary: string }[];
};

export const searchRequestSchema = z.object({
  query: z.string().trim().min(1).max(500),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

export type SearchRequest = z.infer<typeof searchRequestSchema>;

export type SearchResult = {
  conversationId: string;
  startedAt: string;
  title: string | null;
  content: string;
  score: number;
};

export type ProviderToken = { token: string; expiresAt: number };

export type ProviderTokens = { deepgram: ProviderToken; cartesia: ProviderToken };
