import { isIP } from "node:net";
import { randomUUID } from "node:crypto";
import { localHosts } from "../infrastructure/deployment.js";

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export function requestBoundary(config) {
  return (req, res, next) => {
    req.requestId = randomUUID();
    res.set("X-Request-Id", req.requestId);
    res.set("X-Content-Type-Options", "nosniff");
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    if (config.mode !== "render" && !loopback.has(req.socket.remoteAddress))
      return res.status(403).json({
        detail: "Only the local listener or reverse proxy can connect.",
      });

    const origin = req.get("origin");
    const mutation = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    try {
      if (config.origin) {
        const client = req.get("x-forwarded-for")?.trim();
        if (
          req.get("host") !== new URL(config.origin).host ||
          (config.mode !== "render" &&
            (req.get("x-forwarded-proto") !== "https" ||
              !client ||
              !isIP(client)))
        )
          return res
            .status(403)
            .json({ detail: "Use the configured HTTPS endpoint." });
        if (origin && origin !== config.origin)
          return res.status(403).json({ detail: "Untrusted request origin." });
        req.deskOrigin = config.origin;
        res.set("Strict-Transport-Security", "max-age=31536000");
        res.set("Referrer-Policy", "same-origin");
        res.set("X-Frame-Options", "DENY");
        if (!req.path.startsWith("/docs"))
          res.set(
            "Content-Security-Policy",
            "default-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
          );
      } else {
        if (!localHosts.has(new URL("http://" + req.get("host")).hostname))
          return res.status(400).json({ detail: "Invalid host header." });
        if (mutation && origin && !localHosts.has(new URL(origin).hostname))
          return res.status(403).json({ detail: "Untrusted request origin." });
      }
    } catch {
      return res.status(400).json({ detail: "Invalid host or origin header." });
    }
    const mcp =
      req.path === "/api/v1/market/mcp" &&
      /^Bearer si_mcp_/.test(req.get("authorization") || "");
    const clientHeader = req.path.startsWith("/api/v1/market/")
      ? "market"
      : "paper";
    if (mutation && !mcp && req.get("x-desk-request") !== clientHeader)
      return res
        .status(403)
        .json({ detail: "Use the Stock Intelligence client." });
    next();
  };
}
