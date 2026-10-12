import Link from "next/link";
import { notFound } from "next/navigation";
import { channelLabel, formatDate, formatDuration } from "@/lib/format";
import { getConversation } from "@/lib/history";
import { requireSession } from "@/lib/session";
import { conversationCost } from "@/lib/usage";
import { isUuid } from "@/lib/uuid";

export default async function TranscriptPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = await requireSession();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const found = await getConversation(user.id, id);
  if (!found) notFound();
  const { conversation, messages } = found;
  const cost = await conversationCost(conversation.id);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-12">
      <Link href="/history" className="text-sm text-zinc-400 hover:text-zinc-200">
        ← History
      </Link>
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {conversation.title ?? "Untitled conversation"}
        </h1>
        <p className="text-sm text-zinc-500">
          {formatDate(conversation.startedAt)} · {channelLabel[conversation.channel]}
          {conversation.durationSec !== null && ` · ${formatDuration(conversation.durationSec)}`}
          {cost !== null && ` · about $${cost.toFixed(3)}`}
        </p>
      </div>
      {conversation.summary && (
        <p className="rounded-xl bg-zinc-900 px-4 py-3 text-sm text-zinc-300">
          {conversation.summary}
        </p>
      )}
      <ol className="flex flex-col gap-3">
        {messages
          .filter((message) => message.role !== "system")
          .map((message) => (
            <li
              key={message.seq}
              className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${
                message.role === "user" ? "self-end bg-zinc-800" : "self-start bg-zinc-900"
              }`}
            >
              {message.content}
              {message.interrupted && <span className="text-zinc-500"> (interrupted)</span>}
            </li>
          ))}
      </ol>
      {messages.length === 0 && <p className="text-sm text-zinc-400">No messages were saved.</p>}
    </main>
  );
}
