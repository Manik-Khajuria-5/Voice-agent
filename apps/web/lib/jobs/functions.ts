import { conversationEndedData, conversationEndedEvent, inngest } from "./client";
import { indexConversation } from "./indexing";
import { applyMemoryOperations, extractMemoryOperations, loadMemories } from "./memories";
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
    const chunks = await step.run("index-conversation", () =>
      indexConversation(
        { ...transcript.conversation, startedAt: new Date(transcript.conversation.startedAt) },
        transcript.messages,
        summary,
      ),
    );

    const userId = transcript.conversation.userId;
    const existing = await step.run("load-memories", () => loadMemories(userId));
    const operations = await step.run("extract-memories", () =>
      extractMemoryOperations(transcript.text, existing),
    );
    const memories = await step.run("apply-memories", () =>
      applyMemoryOperations(userId, conversationId, existing, operations),
    );
    return { summarized: true, chunks, memories };
  },
);

export const functions = [processEndedConversation];
