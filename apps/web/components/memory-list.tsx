import { deleteAllMemories, deleteMemory } from "@/app/(app)/settings/actions";
import { formatDate } from "@/lib/format";

type Memory = { id: string; fact: string; updatedAt: Date };

export function MemoryList({ memories }: { memories: Memory[] }) {
  if (memories.length === 0) {
    return (
      <p className="text-sm text-zinc-400">
        Nothing yet. Facts you share in conversations will show up here.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <ul className="flex flex-col divide-y divide-zinc-900 rounded-xl border border-zinc-900">
        {memories.map((memory) => (
          <li key={memory.id} className="flex items-start justify-between gap-4 px-4 py-3">
            <div className="space-y-1">
              <p className="text-sm">{memory.fact}</p>
              <p className="text-xs text-zinc-500">{formatDate(memory.updatedAt)}</p>
            </div>
            <form action={deleteMemory}>
              <input type="hidden" name="id" value={memory.id} />
              <button type="submit" className="text-xs text-zinc-400 hover:text-red-400">
                Delete
              </button>
            </form>
          </li>
        ))}
      </ul>
      <form action={deleteAllMemories}>
        <button type="submit" className="text-sm text-red-400 hover:text-red-300">
          Forget everything
        </button>
      </form>
    </div>
  );
}
