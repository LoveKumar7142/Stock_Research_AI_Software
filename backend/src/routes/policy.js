export const MCP_PATH = "/api/v1/market/mcp";

const publicPaths = new Set([
  "/api/v1/system/health",
  "/api/v1/market/auth/session",
  "/api/v1/market/auth/register",
  "/api/v1/market/auth/login",
  "/api/v1/market/auth/forgot",
  "/api/v1/market/auth/reset",
  "/api/v1/market/chat",
]);

export function routeAccess(method, path) {
  if (publicPaths.has(path)) return "public";
  if (path === MCP_PATH) return "mcp";
  if (
    (method === "GET" || method === "HEAD") &&
    /^\/api\/v1\/market\/(?:status|algorithms|stocks(?:\/[^/]+)?)$/.test(path)
  )
    return "guest-read";
  if (method === "POST" && path === "/api/v1/market/scan") return "guest-scan";
  return "session";
}
