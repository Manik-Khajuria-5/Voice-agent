"use server";

import { and, eq, schema } from "@voice-agent/db";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { isUuid } from "@/lib/uuid";

export async function deleteMemory(formData: FormData) {
  const { user } = await requireSession();
  const id = String(formData.get("id") ?? "");
  if (!isUuid(id)) return;
  await db
    .delete(schema.memories)
    .where(and(eq(schema.memories.id, id), eq(schema.memories.userId, user.id)));
  revalidatePath("/settings");
}

export async function deleteAllMemories() {
  const { user } = await requireSession();
  await db.delete(schema.memories).where(eq(schema.memories.userId, user.id));
  revalidatePath("/settings");
}
