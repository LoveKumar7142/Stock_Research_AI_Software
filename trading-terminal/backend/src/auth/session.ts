import { randomBytes, createHash, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { transaction, type Tx, uuid, audit } from "../infrastructure/database.js";
import { insist } from "../infrastructure/errors.js";
import { secureCookie } from "../infrastructure/environment.js";
import { createAccount } from "../trading/engine.js";
import type { Request, Response } from "express";
import { z } from "zod";
const scrypt = promisify(scryptCallback);
export const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export const password = z.string().min(12).max(200);
export const credentials = z.object({ login: z.string().trim().min(2).max(72), password }).strict();
async function encode(s: string) {
  const salt = randomBytes(16).toString("hex");
  return salt + ":" + ((await scrypt(s, salt, 64)) as Buffer).toString("hex");
}
async function verify(s: string, encoded: string) {
  const [salt, key] = encoded.split(":");
  return timingSafeEqual((await scrypt(s, salt, 64)) as Buffer, Buffer.from(key, "hex"));
}
const opts = { httpOnly: true, secure: secureCookie, sameSite: "strict" as const, path: "/" };
export interface Session {
  id: string;
  owner: string;
  login: string;
  csrf: string;
  expires: number;
}
export async function resolveSession(raw?: string): Promise<Session | undefined> {
  if (!raw) return;
  return transaction(async (t) => {
    const row = await t.one(
      "SELECT s.id,s.user_id AS owner,u.login,s.csrf,s.expires FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires>?",
      [hash(raw), Date.now()],
    );
    return row as Session | undefined;
  }, false);
}
export async function sign(req: Request, res: Response, create: boolean) {
  const b = credentials.parse(req.body),
    raw = randomBytes(32).toString("hex"),
    csrf = randomBytes(32).toString("hex"),
    expires = Date.now() + 8 * 3600000;
  const owner = await transaction(async (t) => {
    let u = await t.one("SELECT * FROM users WHERE login=?", [b.login]);
    if (create) {
      insist(!(await t.one("SELECT id FROM users LIMIT 1")), "The owner account already exists", 409);
      const id = uuid();
      await t.run("INSERT INTO users VALUES(?,?,?,?)", [
        id,
        b.login,
        await encode(b.password),
        Date.now(),
      ]);
      await createAccount(t, id);
      u = { id };
    } else
      insist(u && (await verify(b.password, u.password_hash)), "Login or password is incorrect", 401);
    await t.run("DELETE FROM user_sessions WHERE expires<=?", [Date.now()]);
    await t.run("INSERT INTO user_sessions VALUES(?,?,?,?)", [hash(raw), u!.id, csrf, expires]);
    await audit(t, u!.id, create ? "owner.create" : "session.login", "Local session");
    return u!.id;
  });
  res.cookie("delta_session", raw, { ...opts, maxAge: 8 * 3600000 });
  res.json({ owner, login: b.login, csrf, expires });
}
export async function changePassword(t: Tx, s: Session, body: unknown) {
  const b = z.object({ current: password, next: password }).parse(body);
  const u = (await t.one("SELECT * FROM users WHERE id=?", [s.owner]))!;
  insist(await verify(b.current, u.password_hash), "Current password is incorrect", 403);
  await t.run("UPDATE users SET password_hash=? WHERE id=?", [await encode(b.next), s.owner]);
  await t.run("DELETE FROM user_sessions WHERE user_id=?", [s.owner]);
  await audit(t, s.owner, "password.change", "Sessions revoked");
}
export function clear(res: Response) {
  res.clearCookie("delta_session", opts);
}
