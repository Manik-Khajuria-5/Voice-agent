import { Inngest } from "inngest";
import { z } from "zod";

export const inngest = new Inngest({ id: "voice-agent" });

export const conversationEndedEvent = "conversation/ended";

export const conversationEndedData = z.object({ conversationId: z.uuid() });

export async function emitConversationEnded(conversationId: string) {
  try {
    await inngest.send({ name: conversationEndedEvent, data: { conversationId } });
  } catch (error) {
    console.error(`failed to queue post-call jobs for ${conversationId}:`, error);
  }
}
