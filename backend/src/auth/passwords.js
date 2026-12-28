import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const derive = promisify(scrypt);
export const constantEqual = (a, b) => {
  const left = Buffer.from(a || ""),
    right = Buffer.from(b || "");
  return left.length === right.length && timingSafeEqual(left, right);
};
export async function passwordHash(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = await derive(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
  return "scrypt:" + salt + ":" + hash.toString("hex");
}
export async function verifyPassword(password, stored) {
  const [algorithm, salt, expected] = String(stored).split(":");
  if (algorithm !== "scrypt" || !salt || !expected) return false;
  const hash = await derive(password, salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
    maxmem: 64 * 1024 * 1024,
  });
  return constantEqual(hash.toString("hex"), expected);
}
