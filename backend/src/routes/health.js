export function registerHealth(add, { db, platform, replayEnabled }) {
  add("get", "/api/v1/system/health", () => ({
    mode: "market-research",
    runtime: "nodejs",
    database: db.get("SELECT 1 AS ok").ok === 1,
    replay_enabled: replayEnabled,
    live_orders: false,
    authentication: !!platform,
  }));
}
