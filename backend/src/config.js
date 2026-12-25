import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ROOT = fileURLToPath(new URL("../", import.meta.url));
export const PROJECT = path.dirname(ROOT.replace(/[\\/]$/, ""));
// Load before database paths, model names or broker settings are read. Shell values win.
const envFile = path.join(ROOT, ".env");
if (process.env.DESK_LOAD_ENV !== "0" && existsSync(envFile))
  process.loadEnvFile(envFile);
export const isoNow = () => new Date().toISOString();
export const istDay = (now = new Date()) =>
  new Date(+now + 330 * 60000).toISOString().slice(0, 10);
export const round = (value, digits = 0) => {
  const scale = 10 ** digits;
  const n = value * scale;
  const floor = Math.floor(n);
  // Match Python's ties-to-even for existing indicator/ledger contracts.
  const result =
    n - floor === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(n);
  return result / scale;
};
export const mean = (values) =>
  values.reduce((sum, n) => sum + n, 0) / values.length;
