import type { Router } from "express";
import { insist } from "../infrastructure/errors.js";
import { transaction } from "../infrastructure/database.js";
import { limit } from "../infrastructure/cache.js";
import { sign, resolveSession, changePassword, clear } from "../auth/session.js";
import { session } from "./context.js";

export function registerSessionRoutes(r: Router) {
  r.get("/health", (_req, res) =>
    res.json({ mode: "paper", live: false, provider: process.env.BROKER_PROVIDER || "paper" }),
  );
  r.get("/bootstrap", async (_req, res) =>
    res.json({ setup: !(await transaction((t) => t.one("SELECT id FROM users LIMIT 1"), false)) }),
  );
  for (const op of ["register", "login"])
    r.post("/" + op, async (req, res) => {
      await limit("auth:" + req.ip, 16, 300);
      insist(req.headers["x-terminal-client"] === "1", "Use the local terminal", 403);
      await sign(req, res, op === "register");
    });
  r.use(async (req, res, next) => {
    const s = await resolveSession(req.cookies?.delta_session);
    insist(s, "Sign in to Delta Desk", 401);
    res.locals.session = s;
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method))
      insist(req.get("X-CSRF-Token") === s.csrf, "Session security check failed", 403);
    await limit("api:" + s.owner, 1200, 60);
    next();
  });
  r.get("/me", (_req, res) => res.json(session(res)));
  r.post("/logout", async (_req, res) => {
    await transaction((t) => t.run("DELETE FROM user_sessions WHERE id=?", [session(res).id]));
    clear(res);
    res.json({ ok: true });
  });
  r.post("/password", async (req, res) => {
    await transaction((t) => changePassword(t, session(res), req.body));
    clear(res);
    res.json({ ok: true });
  });
}
