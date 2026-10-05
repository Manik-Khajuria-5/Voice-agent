import { conversationEndedData, conversationEndedEvent, inngest } from "./client";
import { saveSummary, summarizeTranscript } from "./summarize";
import { loadTranscript } from "./transcript";

export const processEndedConversation = inngest.createFunction(
  {
    id: "process-ended-conversation",
    triggers: [{ event: conversationEndedEvent }],
    concurrency: { limit: 1, key: "event.data.conversationId" },
    retries: 3,
  },
  async ({ event, step }) => {
    const { conversationId } = conversationEndedData.parse(event.data);
    const transcript = await step.run("load-transcript", () => loadTranscript(conversationId));
    if (!transcript || transcript.messages.length === 0) return { skipped: true };

    const summary = await step.run("summarize", () => summarizeTranscript(transcript.text));
    await step.run("save-summary", () => saveSummary(conversationId, summary));
    return { summarized: true };
  },
);

export const functions = [processEndedConversation];
