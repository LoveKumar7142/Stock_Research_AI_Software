import { z } from "zod";
import { requireThat } from "../infrastructure/errors.js";
import { istDay } from "../infrastructure/time.js";
import { verifyPassword } from "../auth/passwords.js";

export function registerAdmin(add, { auth, db }) {
  const p = "/api/v1/market";
  async function reauthenticate(user, password) {
    auth.rate("reauth:" + user.id, 12);
    requireThat(
      await verifyPassword(
        password,
        db.get("SELECT password_hash FROM users WHERE id=?", user.id)
          .password_hash,
      ),
      403,
      "Current administrator password is incorrect.",
    );
  }
  add("get", p + "/admin/users", (req) => {
    auth.admin(req.user);
    return {
      items: db.all(
        `SELECT u.id,u.name,u.email,u.role,u.active,u.created_at,COALESCE(s.calls,0) AS calls FROM users u LEFT JOIN usage_daily s ON s.user_id=u.id AND s.day=? ORDER BY u.created_at`,
        istDay(),
      ),
    };
  });
  add(
    "post",
    p + "/admin/users/:user_id",
    async (req, b) => {
      auth.admin(req.user);
      await reauthenticate(req.user, b.password);
      const userId = z.string().uuid().parse(req.params.user_id),
        target = db.get("SELECT * FROM users WHERE id=?", userId);
      requireThat(target, 404, "User not found.");
      requireThat(
        userId !== req.user.id,
        409,
        "Use another administrator to change your own role or access.",
      );
      if (target.role === "admin" && (b.role === "user" || !b.active))
        requireThat(
          db.get(
            "SELECT COUNT(*) AS n FROM users WHERE role='admin' AND active=1",
          ).n > 1,
          409,
          "Keep at least one active administrator.",
        );
      db.transaction(() => {
        db.run(
          "UPDATE users SET role=?,active=? WHERE id=?",
          b.role,
          Number(b.active),
          userId,
        );
        auth.revoke(userId);
        if (!b.active)
          db.run("UPDATE research_jobs SET enabled=0 WHERE user_id=?", userId);
        auth.audit(req.user.id, "admin.user_changed", {
          user_id: userId,
          role: b.role,
          active: b.active,
        });
      });
      return { updated: true };
    },
    z.strictObject({
      role: z.enum(["admin", "user"]),
      active: z.boolean(),
      password: z.string().min(1).max(128),
    }),
  );
  add(
    "post",
    p + "/admin/users/:user_id/recovery",
    async (req, b) => {
      auth.admin(req.user);
      await reauthenticate(req.user, b.password);
      const id = z.string().uuid().parse(req.params.user_id);
      requireThat(
        db.get("SELECT id FROM users WHERE id=? AND active=1", id),
        404,
        "Active user not found.",
      );
      auth.audit(req.user.id, "admin.recovery_created", { user_id: id });
      return {
        url: auth.resetLink(
          id,
          req.deskOrigin || req.protocol + "://" + req.get("host"),
        ),
      };
    },
    z.strictObject({ password: z.string().min(1).max(128) }),
  );
  add("get", p + "/admin/overview", (req) => {
    auth.admin(req.user);
    const heartbeat = Number(
      db.get(
        "SELECT value FROM platform_settings WHERE key='report_worker_heartbeat'",
      )?.value,
    );
    return {
      users: db.get("SELECT COUNT(*) AS n FROM users").n,
      documents: db.get("SELECT COUNT(*) AS n FROM documents").n,
      jobs: db.get("SELECT COUNT(*) AS n FROM research_jobs WHERE enabled=1").n,
      failures: db.get(
        "SELECT COUNT(*) AS n FROM research_runs WHERE state='failed'",
      ).n,
      usage: db.get(
        "SELECT COALESCE(SUM(calls),0) AS calls,COALESCE(SUM(input_tokens),0) AS input_tokens,COALESCE(SUM(output_tokens),0) AS output_tokens FROM usage_daily WHERE day=?",
        istDay(),
      ),
      provider_calls_today:
        db.get("SELECT calls FROM provider_usage_daily WHERE day=?", istDay())
          ?.calls ?? 0,
      reports_queued: db.get(
        "SELECT COUNT(*) AS n FROM research_runs WHERE state='queued'",
      ).n,
      report_worker_online:
        Number.isFinite(heartbeat) && Date.now() - heartbeat < 35000,
      recent_events: db.all(
        "SELECT kind,created_at FROM audit_events ORDER BY id DESC LIMIT 20",
      ),
    };
  });
}
