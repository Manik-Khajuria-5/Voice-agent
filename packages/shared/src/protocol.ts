import { z } from "zod";

export const clientEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("user_text"), text: z.string().min(1).max(4000) }),
  z.object({ type: z.literal("interrupt") }),
  z.object({ type: z.literal("end") }),
]);

export type ClientEvent = z.infer<typeof clientEventSchema>;

export const authFrameSchema = z.object({
  type: z.literal("auth"),
  ticket: z.string().min(1).max(4096),
});

export function parseAuthFrame(raw: string): z.infer<typeof authFrameSchema> | null {
  try {
    const result = authFrameSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export type AudioFormat = { inputSampleRate: number; outputSampleRate: number };

export type AgentEvent =
  | { type: "ready"; conversationId: string; audio: AudioFormat | null }
  | { type: "user_partial"; text: string }
  | { type: "audio_clear" }
  | { type: "transcript"; role: "user" | "assistant"; seq: number; text: string; final: boolean }
  | { type: "assistant_delta"; seq: number; text: string }
  | { type: "assistant_done"; seq: number; text: string; interrupted: boolean }
  | { type: "error"; message: string }
  | { type: "ended"; reason: string };

export function parseClientEvent(raw: string): ClientEvent | null {
  try {
    const result = clientEventSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
