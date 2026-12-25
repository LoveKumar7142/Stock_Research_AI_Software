import express, { type Request, type Response, type NextFunction } from "express";
import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import helmet from "helmet";
import cors from "cors";
import cookies from "cookie-parser";
import swagger from "swagger-ui-express";
import { Server } from "socket.io";
import { ZodError } from "zod";
import { initDb, transaction, setting, closeDb } from "./db.js";
import { initCache, closeCache, limit } from "./cache.js";
import { host, port, root, origins, secureCookie, Fault, insist } from "./config.js";
import { resolveSession } from "./session.js";
import { api } from "./api.js";
import { selectBroker, feed } from "./brokers.js";
import { seedMarket, updateMarket } from "./market.js";
import { match } from "./engine.js";
import { spec } from "./spec.js";
async function main() {
  const broker = selectBroker();
  await initDb();
  await initCache();
  await seedMarket();
  const app = express(),
    server = createServer(app);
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
  const allowed = (o: string | undefined) => !o || origins.includes(o);
  app.use((req, res, next) => {
    const name = req.hostname;
    if (
      !["localhost", "127.0.0.1", "[::1]"].includes(name) &&
      !origins.some((o) => new URL(o).hostname === name)
    ) {
      res.status(403).json({ error: "Unrecognized host" });
      return;
    }
    if (!allowed(req.get("origin"))) {
      res.status(403).json({ error: "Unrecognized origin" });
      return;
    }
    next();
  });
  app.use(cors({ origin: origins, credentials: true }), express.json({ limit: "64kb" }), cookies());
  const io = new Server(server, {
    cors: { origin: origins, credentials: true },
    allowRequest: (r, cb) => cb(null, allowed(r.headers.origin)),
    pingInterval: 10000,
    pingTimeout: 10000,
    maxHttpBufferSize: 8192,
  });
  io.use(async (socket, next) => {
    try {
      const cookie = socket.handshake.headers.cookie
        ?.split(";")
        .map((s) => s.trim())
        .find((s) => s.startsWith("delta_session="))
        ?.slice(14);
      const s = await resolveSession(cookie);
      insist(s && s.csrf === socket.handshake.auth.csrf, "Sign in", 401);
      socket.data.session = s;
      socket.data.raw = cookie;
      next();
    } catch {
      next(new Error("Session expired"));
    }
  });
  const notify = (owner: string) => {
    for (const e of ["order", "trade", "position", "balance", "pnl"])
      io.to("owner:" + owner).emit(e, { ts: Date.now() });
  };
  io.on("connection", (socket) => {
    const sess = socket.data.session;
    socket.join("owner:" + sess.owner);
    const watch = new Set<string>();
    socket.on("subscribe", async (ids) => {
      try {
        await limit("subs:" + sess.owner, 180, 60);
        if (
          !Array.isArray(ids) ||
          ids.length > 250 ||
          ids.some((v) => typeof v !== "string" || v.length > 80)
        )
          throw Error();
        watch.clear();
        for (const id of ids) watch.add(id);
      } catch {
        socket.emit("feed-error", "Invalid subscription");
      }
    });
    const off = broker.subscribe((rows) => {
      if (Date.now() > sess.expires) {
        socket.disconnect(true);
        return;
      }
      socket.emit(
        "indices",
        rows.filter((r) => r.kind === "INDEX"),
      );
      socket.emit(
        "market",
        rows.filter((r) => watch.has(r.id)),
      );
    });
    const timer = setInterval(async () => {
      try {
        if (!(await resolveSession(socket.data.raw))) socket.disconnect(true);
        else socket.emit("heartbeat", Date.now());
      } catch {
        socket.disconnect(true);
      }
    }, 5000);
    socket.on("disconnect", () => {
      off();
      clearInterval(timer);
    });
  });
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
    res
      .status(status)
      .json({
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
  let running = false;
  const pulse = async () => {
    if (running) return;
    running = true;
    try {
      const batch = await transaction(async (t) => {
        const now = Date.now();
        if (now - Number(await setting(t, "engine", "0")) < 800) return null;
        const rows = await updateMarket(t, now);
        const owners = await match(t);
        return { rows, owners };
      });
      if (batch) {
        feed.emit("market", batch.rows);
        for (const u of batch.owners) notify(u);
      }
    } catch (e) {
      console.error(
        JSON.stringify({
          event: "simulation.failed",
          type: (e as Error).name,
          code: (e as { code?: string }).code,
        }),
      );
    } finally {
      running = false;
    }
  };
  const timer = setInterval(pulse, Number(process.env.TICK_MS || 3500));
  await pulse();
  server.listen(port, host, () =>
    console.log(
      JSON.stringify({
        event: "terminal.ready",
        port,
        host,
        mode: "paper",
        storage: process.env.MYSQL_URL ? "mysql" : "sqlite",
      }),
    ),
  );
  async function stop() {
    clearInterval(timer);
    io.close();
    server.close();
    while (running) await new Promise((r) => setTimeout(r, 30));
    await closeCache();
    await closeDb();
    process.exit(0);
  }
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
main().catch((e) => {
  console.error(
    JSON.stringify({
      event: "startup.failed",
      type: e.name,
      code: e.code,
      message: e.code ? undefined : e.message,
    }),
  );
  process.exitCode = 1;
});
