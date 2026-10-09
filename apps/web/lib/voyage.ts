const apiUrl = "https://api.voyageai.com/v1";

async function voyage<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const apiKey = process.env.VOYAGE_API_KEY;
  if (!apiKey) throw new Error("VOYAGE_API_KEY is not set");
  const response = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw new Error(`Voyage ${path} failed: ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

export async function embed(texts: string[], inputType: "document" | "query") {
  if (texts.length === 0) return [];
  const result = await voyage<{ data: { index: number; embedding: number[] }[] }>("/embeddings", {
    input: texts,
    model: process.env.VOYAGE_EMBED_MODEL || "voyage-3.5",
    input_type: inputType,
  });
  return result.data.sort((a, b) => a.index - b.index).map((item) => item.embedding);
}

export async function rerank(query: string, documents: string[], topK: number) {
  if (documents.length === 0) return [];
  const result = await voyage<{ data: { index: number; relevance_score: number }[] }>("/rerank", {
    query,
    documents,
    model: process.env.VOYAGE_RERANK_MODEL || "rerank-2.5",
    top_k: Math.min(topK, documents.length),
  });
  return result.data.map((item) => ({ index: item.index, score: item.relevance_score }));
}
