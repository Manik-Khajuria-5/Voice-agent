import { desc, eq, schema } from "@voice-agent/db";
import { MemoryList } from "@/components/memory-list";
import { PhoneLinkForm } from "@/components/phone-link-form";
import { db } from "@/lib/db";
import { requireSession } from "@/lib/session";

export default async function SettingsPage() {
  const { user } = await requireSession();
  const memories = await db
    .select({
      id: schema.memories.id,
      fact: schema.memories.fact,
      updatedAt: schema.memories.updatedAt,
    })
    .from(schema.memories)
    .where(eq(schema.memories.userId, user.id))
    .orderBy(desc(schema.memories.updatedAt));

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-10 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <section className="flex flex-col gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-medium">Phone number</h2>
          <p className="text-sm text-zinc-400">
            Call the assistant from this number, or have it call you. Only a verified number can
            reach your history.
          </p>
        </div>
        <PhoneLinkForm current={user.phoneNumberVerified ? (user.phoneNumber ?? null) : null} />
      </section>
      <section className="flex flex-col gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-medium">Memory</h2>
          <p className="text-sm text-zinc-400">
            The assistant remembers these facts from your conversations and uses them in later ones.
          </p>
        </div>
        <MemoryList memories={memories} />
      </section>
    </main>
  );
}
