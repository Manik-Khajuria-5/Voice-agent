import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { eq, schema } from "@voice-agent/db";
import { z } from "zod";
import { claude, jobModel } from "../claude";
import { db } from "../db";

const summarySchema = z.object({
  title: z.string(),
  summary: z.string(),
  topics: z.array(z.string()),
});

export type ConversationSummary = z.infer<typeof summarySchema>;

const instructions = [
  "You write the record of a voice conversation between a user and their assistant.",
  "Give it a short title of at most six words that names the main topic.",
  "Write a summary of two to four sentences in the third person that keeps names, dates, decisions, plans and anything the user asked the assistant to remember.",
  "List up to five short lowercase topics, such as travel or job search.",
  "Only use what the transcript says.",
].join(" ");

export async function summarizeTranscript(transcript: string): Promise<ConversationSummary> {
  const response = await claude.messages.parse({
    model: jobModel,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(summarySchema) },
    system: instructions,
    messages: [{ role: "user", content: `<transcript>\n${transcript}\n</transcript>` }],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`Summary failed with stop reason ${response.stop_reason}`);
  }
  return response.parsed_output;
}

export async function saveSummary(conversationId: string, summary: ConversationSummary) {
  await db
    .update(schema.conversations)
    .set({
      title: summary.title.slice(0, 120),
      summary: summary.summary,
      topics: summary.topics.slice(0, 5),
    })
    .where(eq(schema.conversations.id, conversationId));
}
