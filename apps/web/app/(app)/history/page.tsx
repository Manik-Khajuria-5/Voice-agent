import Link from "next/link";
import { channelLabel, formatDate, formatDuration } from "@/lib/format";
import { listConversations } from "@/lib/history";
import { requireSession } from "@/lib/session";

export default async function HistoryPage() {
  const { user } = await requireSession();
  const conversations = await listConversations(user.id);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-12">
      <h1 className="text-2xl font-semibold tracking-tight">History</h1>
      {conversations.length === 0 && (
        <p className="text-sm text-zinc-400">No conversations yet. Start one from the home page.</p>
      )}
      <ul className="flex flex-col gap-3">
        {conversations.map((conversation) => (
          <li key={conversation.id}>
            <Link
              href={`/history/${conversation.id}`}
              className="block rounded-xl border border-zinc-900 px-4 py-3 transition hover:border-zinc-700"
            >
              <div className="flex items-baseline justify-between gap-4">
                <span className="font-medium">{conversation.title ?? "Untitled conversation"}</span>
                <span className="shrink-0 text-xs text-zinc-500">
                  {formatDate(conversation.startedAt)}
                </span>
              </div>
              <div className="mt-1 flex gap-3 text-xs text-zinc-500">
                <span>{channelLabel[conversation.channel]}</span>
                <span>{formatDuration(conversation.durationSec)}</span>
                {conversation.status !== "ended" && <span>{conversation.status}</span>}
              </div>
              {conversation.summary && (
                <p className="mt-2 line-clamp-2 text-sm text-zinc-400">{conversation.summary}</p>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
