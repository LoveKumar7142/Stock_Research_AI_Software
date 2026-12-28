import express from "express";
import swagger from "swagger-ui-express";
import { existsSync } from "node:fs";
import path from "node:path";
import { PROJECT } from "../infrastructure/environment.js";

export function registerWeb(app, paths) {
  const spec = {
    openapi: "3.1.0",
    info: {
      title: "Stock Intelligence · Node.js API",
      version: "0.3.0",
      description:
        "Local research and paper simulations. Mutations require X-Desk-Request: market (market routes) or paper (replay routes). Replay commands also need a UUID Idempotency-Key; configuration edits require If-Match.",
    },
    paths,
    components: {
      securitySchemes: {
        SessionCookie: {
          type: "apiKey",
          in: "cookie",
          name: "si_session",
          description:
            "Sign in through /api/v1/market/auth/login. The browser sends its HttpOnly session cookie.",
        },
        PersonalMCP: {
          type: "http",
          scheme: "bearer",
          description:
            "Personal MCP access token; accepted only at /api/v1/market/mcp.",
        },
      },
    },
  };
  app.get("/openapi.json", (_, res) => res.json(spec));
  app.use("/docs", swagger.serve, swagger.setup(spec));
  app.use("/api", (_, res) =>
    res.status(404).json({ detail: "API route not found." }),
  );
  const web = path.join(PROJECT, "frontend", "dist");
  if (existsSync(path.join(web, "index.html"))) {
    app.use(express.static(web));
    app.get("/{*page}", (_, res) => res.sendFile(path.join(web, "index.html")));
  } else
    app.get("/", (_, res) =>
      res
        .status(503)
        .type("text")
        .send("UI bundle missing. Run npm run build from the project root."),
    );
  return spec;
}
