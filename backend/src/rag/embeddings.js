import { HttpError, requireThat } from "../infrastructure/errors.js";
import { freeAIEnabled } from "../ai/fallback.js";

const ollamaEmbeddings = () =>
  freeAIEnabled() && process.env.DESK_OLLAMA_EMBEDDINGS === "1";
export const embeddingConfigured = () =>
  ollamaEmbeddings() || (!freeAIEnabled() && !!process.env.OPENAI_API_KEY);
export const embeddingModel = () =>
  ollamaEmbeddings()
    ? "ollama:qwen3-embedding:0.6b"
    : process.env.DESK_EMBEDDING_MODEL || "text-embedding-3-small";

export async function fetchEmbeddings({ fetcher, auth, user, texts }) {
  requireThat(
    embeddingConfigured(),
    503,
    "Semantic indexing needs an embedding provider. Keyword search is available.",
  );
  const local = ollamaEmbeddings();
  auth.reserve(user.id, "embedding");
  try {
    const response = await fetcher(
      local
        ? "http://127.0.0.1:11434/api/embed"
        : "https://api.openai.com/v1/embeddings",
      {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(60000),
        headers: {
          ...(local
            ? {}
            : { Authorization: "Bearer " + process.env.OPENAI_API_KEY }),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: local ? "qwen3-embedding:0.6b" : embeddingModel(),
          input: texts,
          ...(local ? {} : { encoding_format: "float" }),
        }),
      },
    );
    requireThat(
      response.ok,
      502,
      "Embedding provider rejected the request. Check model access and billing.",
    );
    const body = await response.json();
    auth.usage(user.id, body.usage || {});
    const vectors = local
      ? (body.embeddings ?? [])
      : [...(body.data || [])]
          .sort((a, b) => a.index - b.index)
          .map((item) => item.embedding);
    requireThat(
      Array.isArray(vectors) &&
        vectors.length === texts.length &&
        vectors.every(
          (v) =>
            Array.isArray(v) &&
            v.length > 0 &&
            v.length <= 8192 &&
            v.every(Number.isFinite),
        ),
      502,
      "Embedding provider returned invalid vectors.",
    );
    return vectors;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, "Semantic indexing is temporarily unavailable.");
  }
}
