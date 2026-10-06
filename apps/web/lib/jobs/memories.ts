import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { and, desc, eq, schema } from "@voice-agent/db";
import { z } from "zod";
import { claude, jobModel } from "../claude";
import { db } from "../db";

const memoryLimit = 200;

const operationsSchema = z.object({
  operations: z.array(
    z.object({
      type: z.enum(["add", "update", "delete"]),
      memory: z.string().nullable(),
      fact: z.string().nullable(),
    }),
  ),
});

export type MemoryOperation = z.infer<typeof operationsSchema>["operations"][number];

type StoredMemory = { id: string; fact: string };

const instructions = [
  "You maintain long-term memory about a user for their voice assistant.",
  "Read the existing memories and the new conversation, then return the changes to make.",
  "Add durable facts the user shared about themselves: name, family, work, places, preferences, goals, plans, important dates, and anything they asked the assistant to remember.",
  "Update a memory when the conversation corrects or refines it, and delete it when the user says it is no longer true or asks to forget it.",
  "Refer to an existing memory by its handle, such as m3. Leave memory null for add and fact null for delete.",
  "Each fact is one short sentence about the user written in the third person.",
  "Skip small talk, the assistant's own statements, and anything already covered by an existing memory.",
  "Return an empty list when nothing should change.",
].join(" ");

export async function loadMemories(userId: string): Promise<StoredMemory[]> {
  return db
    .select({ id: schema.memories.id, fact: schema.memories.fact })
    .from(schema.memories)
    .where(eq(schema.memories.userId, userId))
    .orderBy(desc(schema.memories.updatedAt))
    .limit(memoryLimit);
}

const handle = (index: number) => `m${index + 1}`;

export async function extractMemoryOperations(transcript: string, existing: StoredMemory[]) {
  const listed = existing.map((memory, index) => `${handle(index)}: ${memory.fact}`).join("\n");
  const response = await claude.messages.parse({
    model: jobModel,
    max_tokens: 16000,
    output_config: { effort: "low", format: zodOutputFormat(operationsSchema) },
    system: instructions,
    messages: [
      {
        role: "user",
        content: `<memories>\n${listed || "none"}\n</memories>\n\n<transcript>\n${transcript}\n</transcript>`,
      },
    ],
  });
  if (response.stop_reason === "refusal" || !response.parsed_output) {
    throw new Error(`Memory extraction failed with stop reason ${response.stop_reason}`);
  }
  return response.parsed_output.operations;
}

export async function applyMemoryOperations(
  userId: string,
  conversationId: string,
  existing: StoredMemory[],
  operations: MemoryOperation[],
) {
  const byHandle = new Map(existing.map((memory, index) => [handle(index), memory.id]));
  const counts = { added: 0, updated: 0, deleted: 0 };
  for (const operation of operations) {
    const fact = operation.fact?.trim();
    const id = operation.memory ? byHandle.get(operation.memory.trim()) : undefined;
    const owned = id ? and(eq(schema.memories.id, id), eq(schema.memories.userId, userId)) : null;
    if (operation.type === "add" && fact) {
      await db
        .insert(schema.memories)
        .values({ userId, fact, sourceConversationId: conversationId });
      counts.added++;
    } else if (operation.type === "update" && fact && owned) {
      await db
        .update(schema.memories)
        .set({ fact, sourceConversationId: conversationId })
        .where(owned);
      counts.updated++;
    } else if (operation.type === "delete" && owned) {
      await db.delete(schema.memories).where(owned);
      counts.deleted++;
    }
  }
  return counts;
}
