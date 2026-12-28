import { ROOT } from "../src/infrastructure/environment.js";
import * as sqlite from "node:sqlite";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

const [command, sourceArg, targetArg] = process.argv.slice(2);
const filesPattern =
  /^(?:markets\.sqlite3|paper\.sqlite3|workspaces\/[a-f0-9-]{36}(?:\.replay)?\.sqlite3)$/i;
const hash = async (file) => {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest("hex");
};
const regularFile = async (file) => {
  try {
    return (await lstat(file)).isFile();
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
};
const open = (file) => new sqlite.DatabaseSync(file, { readOnly: true });
function check(file) {
  const db = open(file);
  try {
    if (db.prepare("PRAGMA quick_check").get()?.quick_check !== "ok")
      throw new Error("SQLite integrity check failed: " + path.basename(file));
  } finally {
    db.close();
  }
}

async function createBackup(target) {
  if (!sqlite.backup) throw new Error("Backup requires Node 22.16 or later.");
  const market = path.resolve(
    process.env.DESK_MARKET_DB || path.join(ROOT, "var", "markets.sqlite3"),
  );
  const paper = path.resolve(
    process.env.DESK_DB || path.join(ROOT, "var", "paper.sqlite3"),
  );
  const workspaces = path.resolve(
    process.env.DESK_WORKSPACE_ROOT ||
      path.join(path.dirname(market), "workspaces"),
  );
  if (!(await regularFile(market)))
    throw new Error("Market database not found.");
  const sources = [["markets.sqlite3", market]];
  if (await regularFile(paper)) sources.push(["paper.sqlite3", paper]);
  const entries = await readdir(workspaces, { withFileTypes: true }).catch(
    (error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    },
  );
  for (const entry of entries) {
    const name = "workspaces/" + entry.name;
    if (entry.isFile() && filesPattern.test(name))
      sources.push([name, path.join(workspaces, entry.name)]);
  }
  await mkdir(target, { mode: 0o700 });
  await mkdir(path.join(target, "workspaces"), { mode: 0o700 });
  const files = [];
  for (const [name, source] of sources) {
    const destination = path.join(target, name);
    const db = open(source);
    try {
      await sqlite.backup(db, destination);
    } finally {
      db.close();
    }
    check(destination);
    files.push({ name, sha256: await hash(destination) });
  }
  await writeFile(
    path.join(target, "manifest.json"),
    JSON.stringify({ version: 1, files }, null, 2),
    { mode: 0o600, flag: "wx" },
  );
  console.log("Backup verified:", files.length, "databases.");
}

async function verify(source) {
  const manifest = JSON.parse(
    await readFile(path.join(source, "manifest.json"), "utf8"),
  );
  if (manifest.version !== 1 || !Array.isArray(manifest.files))
    throw new Error("Unsupported backup manifest.");
  const names = new Set();
  for (const { name, sha256 } of manifest.files) {
    if (typeof name !== "string" || !filesPattern.test(name) || names.has(name))
      throw new Error("Invalid file name in backup.");
    names.add(name);
    const file = path.join(source, name);
    if (!(await regularFile(file)) || (await hash(file)) !== sha256)
      throw new Error("Backup checksum mismatch: " + name);
    check(file);
  }
  if (!names.has("markets.sqlite3"))
    throw new Error("Backup omits the market database.");
  return names;
}

try {
  if (
    !sourceArg ||
    !["backup", "verify", "restore"].includes(command) ||
    (command === "restore" && !targetArg)
  )
    throw new Error(
      "Usage: npm run data -- backup NEW_DIR | verify BACKUP_DIR | restore BACKUP_DIR NEW_DIR",
    );
  const source = path.resolve(sourceArg);
  if (command === "backup") await createBackup(source);
  else {
    const names = await verify(source);
    if (command === "restore") {
      const target = path.resolve(targetArg);
      await mkdir(target, { mode: 0o700 });
      await mkdir(path.join(target, "workspaces"), { mode: 0o700 });
      for (const name of names)
        await copyFile(path.join(source, name), path.join(target, name));
      console.log(
        "Restored into a new directory. Configure server paths before starting it.",
      );
    } else console.log("Backup verified:", names.size, "databases.");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
