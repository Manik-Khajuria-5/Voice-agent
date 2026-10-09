export type ChunkTurn = { role: "user" | "assistant" | "system"; content: string };

const label = (turn: ChunkTurn) =>
  `${turn.role === "user" ? "User" : "Assistant"}: ${turn.content}`;

export function chunkTurns(turns: ChunkTurn[], maxChars = 1200): string[] {
  const lines = turns.filter((turn) => turn.role !== "system").map(label);
  const chunks: string[] = [];
  let current: string[] = [];
  let size = 0;
  for (const line of lines) {
    if (current.length > 0 && size + line.length > maxChars) {
      chunks.push(current.join("\n"));
      const overlap = current.at(-1) ?? "";
      current = overlap.length + line.length <= maxChars ? [overlap] : [];
      size = current.reduce((total, item) => total + item.length, 0);
    }
    current.push(line);
    size += line.length;
  }
  if (current.length > 0) chunks.push(current.join("\n"));
  return chunks;
}
