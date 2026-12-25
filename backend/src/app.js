import "./config.js";
import express from "express";
import swagger from "swagger-ui-express";
import { z } from "zod";
import { existsSync } from "node:fs";
import path from "node:path";
import { marketDatabase } from "./database.js";
import { Market, Scan } from "./market.js";
import { ROOT, PROJECT } from "./config.js";
import { routes, id, HttpError, requireThat } from "./http.js";
import { RULES, FAMILIES } from "./indicators.js";
import { ingest, LIMIT } from "./exchange.js";
import { Brokers, Account, BrokerDraft, stockPage } from "./brokers.js";
import { Automation, Revision, SavePlan } from "./automation.js";
import { AI, ResearchRequest } from "./ai.js";
import { stockNews } from "./news.js";
import { readStatus } from "./feed.js";

export async function createApp(options = {}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use((req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    if (req.path.startsWith("/api/")) res.set("Cache-Control", "no-store");
    const local = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
    if (!local.has(req.socket.remoteAddress))
      return res.status(403).json({ detail: "Local access only." });
    try {
      requireThat(
        ["localhost", "127.0.0.1", "[::1]"].includes(
          new URL("http://" + req.get("host")).hostname,
        ),
        400,
        "Invalid host header.",
      );
    } catch {
      return res.status(400).json({ detail: "Invalid host header." });
    }
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) {
      try {
        const origin = req.get("origin");
        if (origin)
          requireThat(
            ["localhost", "127.0.0.1", "[::1]"].includes(
              new URL(origin).hostname,
            ),
            403,
            "Use the local Stock Intelligence client.",
          );
        requireThat(
          req.get("x-desk-request") ===
            (req.path.startsWith("/api/v1/market/") ? "market" : "paper"),
          403,
          "Use the local Stock Intelligence client.",
        );
      } catch {
        return res
          .status(403)
          .json({ detail: "Use the local Stock Intelligence client." });
      }
    }
    next();
  });
  app.use(
    "/api/v1/market/import",
    express.raw({ type: () => true, limit: LIMIT }),
  );
  app.use(express.json({ limit: "512kb" }));
  const db = marketDatabase(options.marketPath),
    market = new Market(db),
    automation = new Automation(market),
    brokers = new Brokers(market, automation.accountTokens),
    ai = new AI(market, options.fetcher);
  const replayEnabled =
    options.enableReplay ?? process.env.DESK_ENABLE_REPLAY === "1";
  market.replayEnabled = replayEnabled;
  const { add, paths } = routes(app),
    prefix = "/api/v1/market";
  add("get", "/api/v1/system/health", () => ({
    mode: "market-research",
    runtime: "nodejs",
    database: db.get("SELECT 1 AS ok").ok === 1,
    replay_enabled: replayEnabled,
    live_orders: false,
  }));
  add("get", prefix + "/status", () => market.status());
  add("get", prefix + "/algorithms", () => ({
    items: RULES,
    groups: FAMILIES,
  }));
  add("get", prefix + "/stocks", (req) => market.stocks(req.query));
  add("get", prefix + "/stocks/:isin", (req) => market.detail(req.params.isin));
  add(
    "put",
    prefix + "/watchlist/:isin",
    (req, b) => market.watch(req.params.isin, b.enabled),
    z.strictObject({ enabled: z.boolean() }),
  );
  add("post", prefix + "/scan", (_, b) => market.scan(b), Scan);
  add("post", prefix + "/import", (req) => {
    requireThat(
      Buffer.isBuffer(req.body),
      422,
      "Upload the original CSV or ZIP file.",
    );
    return ingest(db, req.body);
  });
  add("post", prefix + "/sync", () => market.sync(), null, { status: 202 });
  add("get", prefix + "/feed", () => readStatus());
  add("get", prefix + "/stocks/:isin/news", (req) =>
    stockNews(market, req.params.isin),
  );
  add("get", prefix + "/broker-directory", () => brokers.catalog());
  add("get", prefix + "/brokers", () => brokers.profiles());
  add("post", prefix + "/brokers", (_, b) => brokers.save(b), Account);
  add(
    "put",
    prefix + "/brokers/default",
    (_, b) => brokers.select(b.id),
    z.strictObject({
      id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    }),
  );
  add(
    "put",
    prefix + "/brokers/:account_id",
    (req, b) => brokers.save(b, id(req.params.account_id)),
    Account,
  );
  add("delete", prefix + "/brokers/:account_id", (req) =>
    brokers.remove(id(req.params.account_id)),
  );
  add("get", prefix + "/stocks/:isin/brokers", (req) =>
    brokers.profiles(market.stock(req.params.isin)),
  );
  add(
    "put",
    prefix + "/stocks/:isin/brokers/:account_id/link",
    (req, b) =>
      brokers.saveLink(req.params.isin, id(req.params.account_id), b.url),
    z.strictObject({ url: z.string().trim().max(2000) }),
  );
  add("get", prefix + "/stocks/:isin/brokers/:account_id/destination", (req) =>
    brokers.destination(req.params.isin, id(req.params.account_id)),
  );
  add("get", prefix + "/stocks/:isin/groww-link", async (req) => ({
    url: await brokers.groww(market.stock(req.params.isin)),
  }));
  add("get", prefix + "/stocks/:isin/broker-settings", (req) =>
    brokers.settings(market.stock(req.params.isin)),
  );
  add(
    "put",
    prefix + "/stocks/:isin/broker-settings",
    (req, b) => brokers.legacySave(market.stock(req.params.isin), b),
    BrokerDraft,
  );
  add(
    "post",
    prefix + "/stocks/:isin/broker-preview",
    async (req, b) => {
      const stock = market.stock(req.params.isin);
      if (b.profile_id === "groww") return { url: await brokers.groww(stock) };
      const templateURL = stockPage(b.template, stock, true);
      return { url: stockPage(b.stock_url, stock) || templateURL };
    },
    BrokerDraft,
  );
  add("get", prefix + "/automation", () => automation.snapshot());
  add("put", prefix + "/automation", (_, b) => automation.save(b), SavePlan);
  for (const action of ["check", "start", "pause"])
    add(
      "post",
      prefix + "/automation/" + action,
      (_, b) =>
        action === "pause"
          ? automation.pause(b.revision)
          : automation.run({
              revision: b.revision,
              enable: action === "start",
            }),
      Revision,
    );
  add("post", prefix + "/automation/balance/:broker", (req) =>
    automation.balance(
      z.enum(["groww", "upstox"]).parse(req.params.broker),
      req.get("x-broker-token"),
    ),
  );
  add("post", prefix + "/automation/accounts/:account_id/balance", (req) =>
    automation.accountBalance(
      id(req.params.account_id),
      req.get("x-broker-token"),
    ),
  );
  add("get", prefix + "/ai/status", () => ai.status());
  add(
    "post",
    prefix + "/ai/research",
    (_, b) => ai.research(b),
    ResearchRequest,
  );
  let replay = null;
  if (replayEnabled) {
    const { Replay } = await import("./replay.js");
    replay = new Replay(options.replayPath);
    replay.register(add);
  }
  const spec = {
    openapi: "3.1.0",
    info: {
      title: "Stock Intelligence · Node.js API",
      version: "0.3.0",
      description:
        "Local research and paper simulations. Mutations require X-Desk-Request: market (market routes) or paper (replay routes). Replay commands also need a UUID Idempotency-Key; configuration edits require If-Match.",
    },
    paths,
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
  app.use((error, _req, res, _next) => {
    if (error instanceof z.ZodError)
      return res.status(422).json({
        detail: error.issues.map((e) => ({
          loc: ["body", ...e.path],
          msg: e.message,
        })),
      });
    if (error instanceof HttpError)
      return res.status(error.status).json({ detail: error.detail });
    if (error.type === "entity.too.large")
      return res
        .status(413)
        .json({ detail: "Request exceeds the supported size." });
    if (error.type === "entity.parse.failed")
      return res.status(422).json({ detail: "Invalid JSON request." });
    if (error.code?.startsWith("ERR_SQLITE") && /UNIQUE/.test(error.message))
      return res
        .status(409)
        .json({ detail: "This record already exists. Use a distinct name." });
    // Never serialize provider errors, request bodies or credentials to the client/log.
    console.error("Request failed:", error.name || "Error");
    return res.status(500).json({
      detail: "The operation failed. Retry or check the backend setup.",
    });
  });
  const timers = [];
  if (options.background !== false) {
    timers.push(setInterval(() => automation.monitor(), 60000));
    automation.monitor();
    if (replay) timers.push(setInterval(() => replay.tick(), 1000));
    if (process.env.DESK_AUTO_SYNC !== "0") {
      market.maintain();
      timers.push(setInterval(() => market.maintain(), 3600000));
    }
    for (const timer of timers) timer.unref();
  }
  return {
    app,
    market,
    automation,
    brokers,
    ai,
    replay,
    spec,
    async close() {
      for (const timer of timers) clearInterval(timer);
      market.stopped = true;
      await Promise.allSettled([market.pending, automation.pending]);
      replay?.db.close();
      db.close();
    },
  };
}
