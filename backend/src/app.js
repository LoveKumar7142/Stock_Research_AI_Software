import "./infrastructure/environment.js";
import express from "express";
import { AsyncLocalStorage } from "node:async_hooks";
import { Platform } from "./platform/service.js";
import { marketDatabase } from "./market/repository.js";
import { Market } from "./market/service.js";
import { routes } from "./routes/router.js";
import { LIMIT } from "./market/exchange.js";
import { Brokers } from "./brokers/service.js";
import { Automation } from "./brokers/automation.js";
import { AI } from "./ai/research.js";
import { deploymentConfig } from "./infrastructure/deployment.js";
import { requestBoundary } from "./middleware/request-boundary.js";
import { workspaceAccess } from "./middleware/access.js";
import { handleError } from "./middleware/errors.js";
import { registerWeb } from "./routes/web.js";
import { registerHealth } from "./routes/health.js";
import { registerMarket } from "./routes/market.js";
import { registerBrokers } from "./routes/brokers.js";
import { registerAutomation } from "./routes/automation.js";
import { registerChat } from "./routes/chat.js";

export async function createApp(options = {}) {
  const app = express();
  app.disable("x-powered-by");
  const deployment = deploymentConfig();
  if (deployment.origin && options.auth === false)
    throw new Error("Public deployment requires authentication.");
  app.set("trust proxy", deployment.mode === "public" ? "loopback" : false);
  app.use(requestBoundary(deployment));

  app.use(
    "/api/v1/market/import",
    express.raw({ type: () => true, limit: LIMIT }),
  );
  app.use(express.json({ limit: "4mb" }));
  const db = marketDatabase(options.marketPath),
    globalMarket = new Market(db),
    globalAutomation = new Automation(globalMarket),
    globalBrokers = new Brokers(globalMarket, globalAutomation.accountTokens),
    globalAI = new AI(globalMarket, options.fetcher);
  const platform =
    options.auth === false ? null : new Platform(globalMarket, options);
  const requestScope = new AsyncLocalStorage();
  const service = (name, fallback) =>
    new Proxy(fallback, {
      get(target, key) {
        const actual = requestScope.getStore()?.[name] || target;
        const value = actual[key];
        return typeof value === "function" ? value.bind(actual) : value;
      },
      set(target, key, value) {
        (requestScope.getStore()?.[name] || target)[key] = value;
        return true;
      },
    });
  const market = service("market", globalMarket),
    automation = service("automation", globalAutomation),
    brokers = service("brokers", globalBrokers),
    ai = service("ai", globalAI);
  const replayEnabled =
    options.enableReplay ?? process.env.DESK_ENABLE_REPLAY === "1";
  market.replayEnabled = replayEnabled;
  app.use("/api/v1", workspaceAccess(platform, requestScope));

  const { add, paths } = routes(app);
  platform?.register(add);
  registerHealth(add, { db, platform, replayEnabled });
  registerMarket(add, { db, market, globalMarket, platform });
  registerBrokers(add, { market, brokers });
  registerAutomation(add, { automation });
  registerChat(add, { ai, globalAI, platform, fetcher: options.fetcher });

  let replay = null;
  if (replayEnabled) {
    const [{ Replay }, { registerReplay }] = await Promise.all([
      import("./replay/service.js"),
      import("./routes/replay.js"),
    ]);
    replay = new Replay(options.replayPath);
    if (platform) platform.workspaces.globalReplay = replay;
    registerReplay(add, service("replay", replay));
  }
  const spec = registerWeb(app, paths);
  app.use(handleError);

  const timers = [];
  if (options.background !== false) {
    const monitor = () =>
      platform
        ? platform.workspaces
            .monitor()
            .catch(() => console.error("Workspace monitor failed."))
        : automation.monitor();
    timers.push(setInterval(monitor, 60000));
    monitor();
    if (replay)
      timers.push(
        setInterval(
          () => (platform ? platform.workspaces.tickReplay() : replay.tick()),
          1000,
        ),
      );
    if (platform && process.env.DESK_REPORT_WORKER !== "external") {
      timers.push(setInterval(() => platform.jobs.monitor(), 10000));
      platform.jobs.monitor();
    }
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
    platform,
    async close() {
      for (const timer of timers) clearInterval(timer);
      market.stopped = true;
      await platform?.close();
      await Promise.allSettled([market.pending, automation.pending]);
      replay?.db.close();
      db.close();
    },
  };
}
