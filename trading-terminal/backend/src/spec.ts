const paths: Record<string, Record<string, unknown>> = {};
for (const [verb, route, summary] of [
  ["get", "/bootstrap", "Check first-owner setup"],
  ["post", "/register", "Create initial local owner"],
  ["post", "/login", "Start an eight-hour session"],
  ["post", "/logout", "End the session"],
  ["get", "/me", "Get profile and CSRF token"],
  ["post", "/password", "Change password and revoke sessions"],
  ["get", "/instruments", "Search simulated instruments"],
  ["get", "/chain", "Get options by underlying"],
  ["get", "/candles/{id}", "Historical simulated OHLCV"],
  ["get", "/dashboard", "Account overview"],
  ["post", "/quote", "Calculate margin and fees"],
  ["post", "/orders", "Submit a reviewed paper order"],
  ["put", "/orders/{id}", "Modify unfilled quantity"],
  ["delete", "/orders/{id}", "Cancel remaining quantity"],
  ["get", "/orders", "Order book"],
  ["get", "/orders/{id}", "Order and execution events"],
  ["get", "/trades", "Trade book"],
  ["get", "/positions", "Position lifecycles"],
  ["get", "/holdings", "Delivery holdings"],
  ["post", "/exit-all", "Exit all long positions"],
  ["get", "/settings", "Risk, broker, balance and simulation settings"],
  ["put", "/settings/risk", "Risk limits and emergency stop"],
  ["put", "/settings/paper", "Simulated balance, spread and slippage"],
  ["put", "/settings/fees", "Create an effective-dated fee rule"],
  ["post", "/calculator", "Compare brokerage plans"],
  ["get", "/watchlists", "Watchlists and ordered items"],
  ["post", "/watchlists", "Create watchlist"],
  ["put", "/watchlists/{id}", "Rename or reorder watchlist"],
  ["delete", "/watchlists/{id}", "Delete watchlist"],
  ["post", "/reset", "Reset paper ledger"],
  ["post", "/contract-notes", "Import a contract note summary"],
  ["get", "/contract-notes", "Imported note summaries"],
  ["get", "/export.csv", "CSV trade export"],
  ["get", "/health", "Service health"],
]) {
  const parameters: unknown[] = [];
  if (route.includes("{id}"))
    parameters.push({ in: "path", name: "id", required: true, schema: { type: "string" } });
  if (verb !== "get")
    parameters.push({
      in: "header",
      name: "X-CSRF-Token",
      schema: { type: "string" },
      description:
        "Authenticated requests use the token from /me. Login/register use X-Terminal-Client: 1.",
    });
  if (verb !== "get" && (route.startsWith("/orders") || ["/reset", "/exit-all"].includes(route)))
    parameters.push({
      in: "header",
      name: "Idempotency-Key",
      required: true,
      schema: { type: "string" },
    });
  (paths[route] ??= {})[verb] = {
    summary,
    parameters,
    responses: {
      "200": { description: "Success" },
      "401": { description: "Session expired" },
      "422": { description: "Validation error" },
    },
  };
}
export const spec = {
  openapi: "3.0.3",
  info: { title: "Delta Desk paper terminal", version: "1.0.0" },
  servers: [{ url: "/api" }],
  paths,
  components: { securitySchemes: { session: { type: "apiKey", in: "cookie", name: "delta_session" } } },
  security: [{ session: [] }],
};
