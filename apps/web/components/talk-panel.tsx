"use client";

import { useVoiceConversation } from "@/lib/use-voice-conversation";

const statusLabel = {
  idle: "Start talking",
  connecting: "Connecting…",
  live: "End conversation",
  reconnecting: "Reconnecting…",
  ending: "Ending…",
} as const;

export function TalkPanel() {
  const { status, entries, partial, error, start, end } = useVoiceConversation();
  const busy = status === "connecting" || status === "ending" || status === "reconnecting";

  return (
    <div className="flex w-full flex-col items-center gap-8">
      <button
        type="button"
        disabled={busy}
        onClick={status === "live" ? end : start}
        className={`flex size-36 items-center justify-center rounded-full text-sm font-medium transition disabled:opacity-60 ${
          status === "live"
            ? "bg-red-500/90 text-white hover:bg-red-500"
            : "bg-zinc-100 text-zinc-900 hover:bg-white"
        }`}
      >
        {statusLabel[status]}
      </button>
      {status === "live" && (
        <p className="text-sm text-zinc-400">Listening. Just start speaking.</p>
      )}
      {status === "reconnecting" && (
        <p className="text-sm text-amber-400">Connection dropped. Trying to reconnect…</p>
      )}
      {error && <p className="text-sm text-red-400">{error}</p>}
      <ol className="flex w-full flex-col gap-3 text-left">
        {entries.map((entry) => (
          <li
            key={entry.key}
            className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${
              entry.role === "user"
                ? "self-end bg-zinc-800"
                : "self-start bg-zinc-900 text-zinc-200"
            }`}
          >
            {entry.text}
            {entry.interrupted && <span className="ml-1 text-zinc-500">(interrupted)</span>}
          </li>
        ))}
        {partial && (
          <li className="max-w-[85%] self-end rounded-2xl bg-zinc-800/50 px-4 py-2 text-sm text-zinc-400">
            {partial}
          </li>
        )}
      </ol>
    </div>
  );
}
