// Tests supply their own disposable stores and mocked provider credentials.
process.env.DESK_LOAD_ENV = "0";
for (const name of [
  "DESK_AI_MODE",
  "GROQ_API_KEY",
  "OPENROUTER_API_KEY",
  "OPENAI_API_KEY",
  "UPSTOX_MARKET_TOKEN",
  "UPSTOX_ACCESS_TOKEN",
  "GROWW_ACCESS_TOKEN",
  "DESK_PUBLIC_INDEX_QUOTES",
  "DESK_OLLAMA_EMBEDDINGS",
  "DESK_DEPLOYMENT",
]) delete process.env[name];
