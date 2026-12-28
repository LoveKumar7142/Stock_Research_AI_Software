import type { Server as HttpServer } from "node:http";
import { Server } from "socket.io";
import { resolveSession } from "../auth/session.js";
import { limit } from "../infrastructure/cache.js";
import { origins, isAllowedOrigin } from "../infrastructure/environment.js";
import { insist } from "../infrastructure/errors.js";
import type { BrokerAdapter } from "../trading/brokers.js";

export function registerMarketStream(server: HttpServer, broker: BrokerAdapter) {
  const io = new Server(server, {
    cors: { origin: origins, credentials: true },
    allowRequest: (r, cb) => cb(null, isAllowedOrigin(r.headers.origin)),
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
  return { io, notify };
}
