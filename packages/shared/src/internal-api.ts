import { z } from "zod";

export const turnSchema = z.object({
  seq: z.number().int().nonnegative(),
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
  interrupted: z.boolean().default(false),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable().default(null),
});

export type Turn = z.infer<typeof turnSchema>;

export const usageReportSchema = z.object({
  llmModel: z.string().min(1).max(100),
  llmInputTokens: z.number().int().nonnegative(),
  llmOutputTokens: z.number().int().nonnegative(),
  sttSeconds: z.number().nonnegative(),
  ttsCharacters: z.number().int().nonnegative(),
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
