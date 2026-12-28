import { randomBytes, randomUUID, createHash } from "node:crypto";
import nodemailer from "nodemailer";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { istDay } from "../infrastructure/time.js";
import { constantEqual, passwordHash, verifyPassword } from "./passwords.js";

const digest = (token) => createHash("sha256").update(token).digest("hex");
const publicUser = (row) =>
  row
    ? {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        active: !!row.active,
        created_at: row.created_at,
      }
    : null;
export class Auth {
  constructor(db) {
    this.db = db;
    this.inFlight = 0;
  }
  audit(userId, kind, detail = {}) {
    this.db.run(
      "INSERT INTO audit_events(user_id,kind,detail,created_at) VALUES(?,?,?,?)",
      userId,
      kind,
      JSON.stringify(detail),
      Date.now(),
    );
  }
  rate(key, maximum = 12, windowMs = 15 * 60000) {
    const hash = digest(key),
      now = Date.now(),
      old = this.db.get("SELECT * FROM auth_attempts WHERE key=?", hash);
    if (!old || now - old.since > windowMs)
      this.db.run(
        "INSERT OR REPLACE INTO auth_attempts VALUES(?,1,?)",
        hash,
        now,
      );
    else {
      requireThat(
        old.count < maximum,
        429,
        windowMs === 15 * 60000
          ? "Too many attempts. Try again in 15 minutes."
          : "The shared chatbot usage limit was reached. Try again later.",
      );
      this.db.run("UPDATE auth_attempts SET count=count+1 WHERE key=?", hash);
    }
  }
  async bounded(fn) {
    requireThat(
      this.inFlight < 4,
      429,
      "Authentication is busy. Try again shortly.",
    );
    this.inFlight++;
    try {
      return await fn();
    } finally {
      this.inFlight--;
    }
  }
  session(req) {
    const cookie = String(req.headers.cookie || "")
      .split(";")
      .map((p) => p.trim())
      .find((p) => p.startsWith("si_session="));
    const token = cookie?.slice("si_session=".length);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const now = Date.now();
    const row = this.db.get(
      `SELECT u.*,s.csrf,s.hash AS session_hash,s.seen_at,s.expires_at FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=?`,
      digest(token),
    );
    if (
      !row ||
      !row.active ||
      row.expires_at <= now ||
      now - row.seen_at > 24 * 3600000
    )
      return null;
    if (now - row.seen_at > 60000)
      this.db.run(
        "UPDATE user_sessions SET seen_at=? WHERE hash=?",
        now,
        row.session_hash,
      );
    return { user: publicUser(row), csrf: row.csrf, hash: row.session_hash };
  }
  issue(user, res) {
    const token = randomBytes(32).toString("hex"),
      csrf = randomBytes(24).toString("hex"),
      now = Date.now();
    this.db.run(
      "INSERT INTO user_sessions VALUES(?,?,?,?,?,?)",
      digest(token),
      user.id,
      csrf,
      now,
      now,
      now + 7 * 86400000,
    );
    res.cookie("si_session", token, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.DESK_COOKIE_SECURE === "1",
      path: "/api/v1",
      maxAge: 7 * 86400000,
    });
    return { user: publicUser(user), csrf };
  }
  ownerSetupAvailable() {
    return !this.db.get(
      "SELECT 1 FROM platform_settings WHERE key='legacy_owner' UNION ALL SELECT 1 FROM users WHERE role='admin' LIMIT 1",
    );
  }
  async register(req, body, res) {
    this.rate("register:" + req.ip, 8);
    return this.bounded(async () => {
      const hash = await passwordHash(body.password);
      const user = this.db.transaction(() => {
        const bootstrapToken = process.env.DESK_BOOTSTRAP_TOKEN;
        const setupAvailable = this.ownerSetupAvailable();
        if (setupAvailable && bootstrapToken && body.bootstrap_token)
          requireThat(
            constantEqual(body.bootstrap_token, bootstrapToken),
            403,
            "The owner setup code is incorrect.",
          );
        const isOwner =
          setupAvailable && (!bootstrapToken || !!body.bootstrap_token);
        requireThat(
          !this.db.get("SELECT id FROM users WHERE email=?", body.email),
          409,
          "This email cannot be registered. Try signing in.",
        );
        const row = {
          id: randomUUID(),
          name: body.name,
          email: body.email,
          role: isOwner ? "admin" : "user",
          password_hash: hash,
          active: 1,
          created_at: Date.now(),
        };
        this.db.run(
          "INSERT INTO users VALUES(?,?,?,?,?,?,?)",
          row.id,
          row.name,
          row.email,
          row.password_hash,
          row.role,
          row.active,
          row.created_at,
        );
        if (isOwner)
          this.db.run(
            "INSERT OR IGNORE INTO platform_settings VALUES('legacy_owner',?)",
            row.id,
          );
        this.audit(row.id, "auth.register", { role: row.role });
        return row;
      });
      return this.issue(user, res);
    });
  }
  async login(req, body, res) {
    this.rate("login-ip:" + req.ip, 50);
    this.rate("login-email:" + body.email, 12);
    return this.bounded(async () => {
      const user = this.db.get("SELECT * FROM users WHERE email=?", body.email);
      // A dummy derivation keeps an unknown email on the same expensive path.
      const valid = await verifyPassword(
        body.password,
        user?.password_hash ||
          "scrypt:00000000000000000000000000000000:" + "0".repeat(128),
      );
      requireThat(
        valid && user?.active,
        401,
        "Email or password is incorrect.",
      );
      this.audit(user.id, "auth.login");
      return this.issue(user, res);
    });
  }
  logout(req, res) {
    this.db.run("DELETE FROM user_sessions WHERE hash=?", req.identity.hash);
    res.clearCookie("si_session", {
      path: "/api/v1",
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.DESK_COOKIE_SECURE === "1",
    });
    return { signed_out: true };
  }
  requireUser(req, csrf = true) {
    const identity = this.session(req);
    requireThat(identity, 401, "Sign in to your research workspace.");
    if (csrf && !["GET", "HEAD", "OPTIONS"].includes(req.method))
      requireThat(
        constantEqual(req.get("x-csrf-token"), identity.csrf),
        403,
        "Session verification failed. Refresh and try again.",
      );
    req.identity = identity;
    req.user = identity.user;
    return identity;
  }
  admin(user) {
    requireThat(
      user?.role === "admin",
      403,
      "Administrator access is required.",
    );
  }
  reserve(userId, kind) {
    const day = istDay(),
      maximum = Number(process.env.DESK_AI_DAILY_LIMIT || 50);
    this.db.transaction(() => {
      this.reserveProvider(day);
      this.db.run(
        "INSERT OR IGNORE INTO usage_daily(user_id,day) VALUES(?,?)",
        userId,
        day,
      );
      requireThat(
        this.db.run(
          "UPDATE usage_daily SET calls=calls+1 WHERE user_id=? AND day=? AND calls<?",
          userId,
          day,
          maximum,
        ).changes,
        429,
        "Your daily AI request limit has been reached.",
      );
      this.audit(userId, "ai.request", { kind });
    });
  }
  reserveProvider(day = istDay()) {
    const fallback = process.env.DESK_DEPLOYMENT === "public" ? 400 : 10000;
    const configured = Number(
      process.env.DESK_AI_SHARED_DAILY_LIMIT || fallback,
    );
    const maximum =
      Number.isSafeInteger(configured) && configured > 0
        ? configured
        : fallback;
    this.db.run(
      "INSERT OR IGNORE INTO provider_usage_daily(day) VALUES(?)",
      day,
    );
    requireThat(
      this.db.run(
        "UPDATE provider_usage_daily SET calls=calls+1 WHERE day=? AND calls<?",
        day,
        maximum,
      ).changes,
      429,
      "The platform has reached its shared AI request limit for today.",
    );
  }
  usage(userId, usage = {}) {
    this.db.run(
      "UPDATE usage_daily SET input_tokens=input_tokens+?,output_tokens=output_tokens+? WHERE user_id=? AND day=?",
      usage.input_tokens || usage.prompt_tokens || 0,
      usage.output_tokens || 0,
      userId,
      istDay(),
    );
  }
  access(req) {
    const bearer = req
      .get("authorization")
      ?.match(/^Bearer (si_mcp_[a-f0-9]{64})$/)?.[1];
    requireThat(bearer, 401, "Supply a personal MCP access token.");
    const token = this.db.get(
      `SELECT t.*,u.name AS user_name,u.email,u.role,u.active FROM access_tokens t JOIN users u ON u.id=t.user_id WHERE t.hash=?`,
      digest(bearer),
    );
    requireThat(
      token && token.active && token.expires_at > Date.now(),
      401,
      "MCP token is expired or revoked.",
    );
    this.db.run(
      "UPDATE access_tokens SET last_used=? WHERE id=?",
      Date.now(),
      token.id,
    );
    return {
      user: {
        id: token.user_id,
        name: token.user_name,
        email: token.email,
        role: token.role,
        active: true,
      },
      scopes: JSON.parse(token.scopes),
    };
  }
  token(user, body) {
    requireThat(
      this.db.get(
        "SELECT COUNT(*) AS n FROM access_tokens WHERE user_id=?",
        user.id,
      ).n < 10,
      409,
      "Revoke an old token before creating another.",
    );
    const token = "si_mcp_" + randomBytes(32).toString("hex"),
      id = randomUUID(),
      now = Date.now();
    this.db.run(
      "INSERT INTO access_tokens(id,hash,user_id,name,scopes,created_at,expires_at) VALUES(?,?,?,?,?,?,?)",
      id,
      digest(token),
      user.id,
      body.name,
      JSON.stringify(body.scopes),
      now,
      now + body.days * 86400000,
    );
    this.audit(user.id, "mcp.token_created", { id, scopes: body.scopes });
    return { id, token };
  }
  async change(user, body, res) {
    const row = this.db.get(
      "SELECT password_hash FROM users WHERE id=?",
      user.id,
    );
    requireThat(
      await verifyPassword(body.current_password, row.password_hash),
      403,
      "Current password is incorrect.",
    );
    const hash = await passwordHash(body.password);
    this.db.transaction(() => {
      this.db.run("UPDATE users SET password_hash=? WHERE id=?", hash, user.id);
      this.revoke(user.id);
      this.audit(user.id, "auth.password_changed");
    });
    return this.issue(user, res);
  }
  revoke(userId) {
    this.db.run("DELETE FROM user_sessions WHERE user_id=?", userId);
    this.db.run("DELETE FROM access_tokens WHERE user_id=?", userId);
  }
  resetLink(userId, origin) {
    const token = randomBytes(32).toString("hex");
    this.db.run("DELETE FROM reset_tokens WHERE user_id=?", userId);
    this.db.run(
      "INSERT INTO reset_tokens(hash,user_id,expires_at) VALUES(?,?,?)",
      digest(token),
      userId,
      Date.now() + 20 * 60000,
    );
    const base =
      process.env.DESK_PUBLIC_URL ||
      origin ||
      "http://127.0.0.1:" + (process.env.PORT || 8000);
    return base.replace(/\/$/, "") + "/?reset=" + token;
  }
  async forgot(req, email) {
    this.rate("forgot:" + req.ip, 8);
    const user = this.db.get(
      "SELECT * FROM users WHERE email=? AND active=1",
      email,
    );
    if (user && process.env.SMTP_URL && process.env.SMTP_FROM) {
      const url = this.resetLink(
        user.id,
        req.deskOrigin || req.protocol + "://" + req.get("host"),
      );
      try {
        await nodemailer.createTransport(process.env.SMTP_URL).sendMail({
          from: process.env.SMTP_FROM,
          to: user.email,
          subject: "Reset your Stock Intelligence password",
          text:
            "Open this link within 20 minutes to reset your password:\n" + url,
        });
      } catch {
        this.audit(user.id, "auth.reset_delivery_failed");
      }
    }
    return {
      message:
        "If this account exists and email delivery is configured, a reset link will arrive. Otherwise contact your workspace administrator.",
    };
  }
  async reset(token, password) {
    const row = this.db.get(
      "SELECT r.*,u.active FROM reset_tokens r JOIN users u ON u.id=r.user_id WHERE r.hash=?",
      digest(token),
    );
    requireThat(
      row && row.active && !row.used && row.expires_at > Date.now(),
      400,
      "Reset link is invalid or expired.",
    );
    const hash = await passwordHash(password);
    this.db.transaction(() => {
      requireThat(
        this.db.run(
          "UPDATE reset_tokens SET used=1 WHERE hash=? AND used=0 AND expires_at>?",
          row.hash,
          Date.now(),
        ).changes,
        400,
        "Reset link is invalid or expired.",
      );
      this.db.run(
        "UPDATE users SET password_hash=? WHERE id=?",
        hash,
        row.user_id,
      );
      this.revoke(row.user_id);
      this.audit(row.user_id, "auth.password_reset");
    });
    return { message: "Password reset. Sign in with your new password." };
  }
}
