import express, { type Request, type Response, type NextFunction } from "express";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import helmet from "helmet";
import cors from "cors";
import cookies from "cookie-parser";
import swagger from "swagger-ui-express";
import { ZodError } from "zod";
import { origins, secureCookie, root, isAllowedOrigin } from "../infrastructure/environment.js";
import { Fault } from "../infrastructure/errors.js";
import type { BrokerAdapter } from "../trading/brokers.js";
import { api } from "./index.js";
import { spec } from "./spec.js";

export function createHttpApp() {
  const app = express();
  app.disable("x-powered-by");
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          "script-src": ["'self'"],
          "style-src": ["'self'", "'unsafe-inline'"],
          "connect-src": ["'self'", "ws:", "wss:"],
          "upgrade-insecure-requests": secureCookie ? [] : null,
        },
      },
      strictTransportSecurity: secureCookie ? undefined : false,
    }),
  );
  app.use((req, res, next) => {
    const name = req.hostname;
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(name) &&
      !origins.some((o) => new URL(o).hostname === name)
    ) {
      res.status(403).json({ error: "Unrecognized host" });
      return;
    }
    if (!isAllowedOrigin(req.get("origin"))) {
      res.status(403).json({ error: "Unrecognized origin" });
      return;
    }
    next();
  });
  app.use(cors({ origin: origins, credentials: true }), express.json({ limit: "64kb" }), cookies());
  return app;
}

export function registerHttpRoutes(
  app: ReturnType<typeof createHttpApp>,
  broker: BrokerAdapter,
  notify: (owner: string) => void,
) {
  app.use(
    "/api",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      next();
    },
    api(broker, notify),
  );
  app.get("/openapi.json", (_req, res) => res.json(spec));
  app.use("/docs", swagger.serve, swagger.setup(spec));
  app.use("/api", (_req, res) => res.status(404).json({ error: "Unknown API route" }));
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const status =
      err instanceof Fault
        ? err.status
        : err instanceof ZodError
          ? 422
          : (err as { status?: number }).status === 400
            ? 400
            : 500;
    if (status === 500)
      console.error(
        JSON.stringify({
          event: "request.failed",
          type: (err as Error).name,
          code: (err as { code?: string }).code,
        }),
      );
    res.status(status).json({
      error:
        err instanceof Fault
          ? err.message
          : err instanceof ZodError
            ? err.issues.map((i) => i.path.join(".") + " " + i.message).join(", ")
            : status === 400
              ? "Invalid JSON"
              : "Request could not be completed",
    });
  });
  const dist = resolve(root, "frontend/dist");
  if (existsSync(resolve(dist, "index.html"))) {
    app.use(express.static(dist));
    app.get("/{*path}", (_req, res) => res.sendFile(resolve(dist, "index.html")));
  }
}
