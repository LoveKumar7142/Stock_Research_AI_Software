import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const PROJECT = path.dirname(ROOT.replace(/[\\/]$/, ""));
// Load before database paths, model names or broker settings are read. Shell values win.
const envFile = path.join(ROOT, ".env");
if (process.env.DESK_LOAD_ENV !== "0" && existsSync(envFile))
  process.loadEnvFile(envFile);
