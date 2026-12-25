import { config } from "dotenv";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
export const root = fileURLToPath(new URL("../../", import.meta.url));
config({ path: resolve(root, ".env"), quiet: true });
export const port = Number(process.env.TERMINAL_PORT || 8100);
export const host = process.env.TERMINAL_HOST || "127.0.0.1";
export const origins = (
  process.env.FRONTEND_ORIGINS ||
  "http://127.0.0.1:8100,http://localhost:8100,http://127.0.0.1:5174,http://localhost:5174"
).split(",");
export const secureCookie = process.env.COOKIE_SECURE === "true";
export class Fault extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function insist(ok: unknown, msg: string, status = 422): asserts ok {
  if (!ok) throw new Fault(status, msg);
}
export const dayOf = (n: number) => new Date(n + 19800000).toISOString().slice(0, 10);
