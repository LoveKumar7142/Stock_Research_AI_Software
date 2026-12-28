import { istDay } from "../infrastructure/time.js";

export function registerAccount(add, { db, rag }) {
  const p = "/api/v1/market";
  add("get", p + "/activity", (req) => ({
    items: db
      .all(
        "SELECT id,kind,detail,created_at FROM audit_events WHERE user_id=? ORDER BY id DESC LIMIT 100",
        req.user.id,
      )
      .map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
  }));
  add("get", p + "/usage", (req) => ({
    usage: db.get(
      "SELECT calls,input_tokens,output_tokens FROM usage_daily WHERE user_id=? AND day=?",
      req.user.id,
      istDay(),
    ) || { calls: 0, input_tokens: 0, output_tokens: 0 },
    daily_limit: Number(process.env.DESK_AI_DAILY_LIMIT || 50),
    day: istDay(),
    indexing: rag.indexing.has(req.user.id),
    embedding_model:
      process.env.DESK_EMBEDDING_MODEL || "text-embedding-3-small",
  }));
}
