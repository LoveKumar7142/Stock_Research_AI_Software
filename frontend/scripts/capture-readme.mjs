import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../", import.meta.url));
const backend = path.join(root, "backend");
const output = path.join(root, "docs", "screenshots");
const sourceFile =
  process.env.DESK_SCREENSHOT_MARKET_DB ||
  path.join(backend, "var", "markets.sqlite3");
const temporaryDB = path.join(
  backend,
  "var",
  "readme-" + randomUUID() + ".sqlite3",
);
assert(
  existsSync(sourceFile),
  "Import official NSE daily reports before capturing screenshots.",
);
assert(
  existsSync(path.join(root, "frontend", "dist", "index.html")),
  "Run npm run build first.",
);

// Only public instrument/report/candle tables are copied. Owner settings are excluded.
process.env.DESK_LOAD_ENV = "0";
const { marketDatabase } = await import("../../backend/src/market/repository.js");
const demo = marketDatabase(temporaryDB);
const source = new DatabaseSync(sourceFile, { readOnly: true });
let coverage;
try {
  source.exec("BEGIN");
  const sessions = source
    .prepare("SELECT * FROM sessions ORDER BY day DESC LIMIT 60")
    .all();
  assert(
    sessions.length,
    "The source database has no imported market sessions.",
  );
  const instruments = source
    .prepare("SELECT isin,symbol,name,series,active FROM instruments")
    .all();
  const candles = source
    .prepare(
      "SELECT isin,day,open,high,low,close,previous,volume FROM candles WHERE day>=? ORDER BY day,isin",
    )
    .all(sessions.at(-1).day);
  const meta = source
    .prepare("SELECT revision,master_at,master_modified FROM meta WHERE id=1")
    .get();
  demo.transaction(() => {
    const insertInstrument = demo.db.prepare(
      "INSERT INTO instruments VALUES(?,?,?,?,?)",
    );
    const insertSession = demo.db.prepare("INSERT INTO sessions VALUES(?,?,?)");
    const insertCandle = demo.db.prepare(
      "INSERT INTO candles VALUES(?,?,?,?,?,?,?,?)",
    );
    for (const r of instruments)
      insertInstrument.run(r.isin, r.symbol, r.name, r.series, r.active);
    for (const r of sessions) insertSession.run(r.day, r.digest, r.source);
    for (const r of candles)
      insertCandle.run(
        r.isin,
        r.day,
        r.open,
        r.high,
        r.low,
        r.close,
        r.previous,
        r.volume,
      );
    demo.run(
      "UPDATE meta SET revision=?,master_at=?,master_modified=? WHERE id=1",
      meta.revision,
      meta.master_at,
      meta.master_modified,
    );
  });
  coverage = {
    sessions: sessions.length,
    first_session: sessions.at(-1).day,
    latest_session: sessions[0].day,
  };
  source.exec("COMMIT");
} finally {
  source.close();
  demo.close();
}

await mkdir(output, { recursive: true });
const probe = createServer().listen(0, "127.0.0.1");
await once(probe, "listening");
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const origin = "http://127.0.0.1:" + port;
const server = spawn(
  process.execPath,
  ["server.js", "--port", String(port), "--no-terminal"],
  {
    cwd: backend,
    windowsHide: true,
    env: {
      ...process.env,
      DESK_LOAD_ENV: "0",
      DESK_MARKET_DB: temporaryDB,
      DESK_WORKSPACE_ROOT: temporaryDB + ".workspaces",
      DESK_BOOTSTRAP_TOKEN: "",
      DESK_AUTO_SYNC: "0",
      DESK_ENABLE_REPLAY: "0",
      DESK_DEPLOYMENT: "local",
      DESK_REPORT_WORKER: "inline",
      DESK_AI_MODE: "free",
      OPENAI_API_KEY: "",
      GROQ_API_KEY: "",
      OPENROUTER_API_KEY: "",
      GROWW_ACCESS_TOKEN: "",
      UPSTOX_ACCESS_TOKEN: "",
      UPSTOX_MARKET_TOKEN: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
const exit = once(server, "exit");
let logs = "",
  browser;
server.stdout.on("data", (chunk) => {
  logs += chunk;
});
server.stderr.on("data", (chunk) => {
  logs += chunk;
});
const screenshots = [];
try {
  let ready = false;
  for (let n = 0; n < 120; n++) {
    if (server.exitCode !== null) break;
    try {
      ready = (await fetch(origin + "/api/v1/system/health")).ok;
    } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert(ready, logs);
  const registration = await fetch(origin + "/api/v1/market/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Desk-Request": "market" },
    body: JSON.stringify({
      name: "Documentation demo",
      email: "documentation@example.test",
      password: "Documentation-" + randomUUID(),
    }),
  });
  const session = await registration.json();
  assert(registration.ok, JSON.stringify(session));
  const cookie = registration.headers.get("set-cookie").split(";")[0];
  const api = async (endpoint, value, method = "POST") => {
    const response = await fetch(origin + "/api/v1/market" + endpoint, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Desk-Request": "market",
        Cookie: cookie,
        "X-CSRF-Token": session.csrf,
      },
      body: JSON.stringify(value),
    });
    const body = await response.json();
    assert(response.ok, JSON.stringify(body));
    return body;
  };
  const search = async (symbol) =>
    (
      await (
        await fetch(
          origin + "/api/v1/market/stocks?q=" + encodeURIComponent(symbol),
          { headers: { Cookie: cookie } },
        )
      ).json()
    ).items.find((s) => s.symbol === symbol && s.close > 0);
  const selections = (
    await Promise.all(
      ["RELIANCE", "INFY", "TCS", "HDFCBANK", "ITC"].map(search),
    )
  ).filter(Boolean);
  assert(
    selections.length >= 2,
    "Import NSE reports covering the example stocks before capturing screenshots.",
  );
  for (const stock of selections)
    await api("/watchlist/" + stock.isin, { enabled: true }, "PUT");
  const featured = selections[0];
  const saved = await api(
    "/automation",
    {
      revision: 0,
      plan: {
        funds: "paper",
        paper_cash: 10000000,
        daily_limit: 2500000,
        reserve: 1000000,
        algorithm: "best",
        slots: [
          {
            isin: featured.isin,
            base: featured.close,
            levels: [
              { drop_bps: 0, quantity: 5 },
              { drop_bps: 300, quantity: 3 },
            ],
            stop_bps: 500,
            target_bps: 1000,
          },
        ],
      },
    },
    "PUT",
  );
  await api("/automation/check", { revision: saved.revision });

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    colorScheme: "light",
  });
  // The documentation capture makes no remote browser requests or AI calls.
  await context.route("**/*", (route) =>
    route.request().url().startsWith(origin) ? route.continue() : route.abort(),
  );
  const page = await context.newPage();
  const documentationLogin = [
    {
      name: "si_session",
      value: cookie.slice("si_session=".length),
      domain: "127.0.0.1",
      path: "/api/v1",
      httpOnly: true,
      sameSite: "Strict",
    },
  ];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const navigate = async (hash, heading) => {
    await page.goto(origin + "/#" + hash);
    await page.getByRole("heading", { name: heading, exact: true }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    await page.waitForLoadState("networkidle");
  };
  const capture = async (name, title, fullPage = false) => {
    await page.screenshot({
      path: path.join(output, name + ".png"),
      fullPage,
      animations: "disabled",
    });
    screenshots.push({
      file: name + ".png",
      title,
      viewport: page.viewportSize(),
    });
    console.log("Captured " + name + ".png");
  };
  await navigate("markets", "Market overview");
  await page.getByRole("button", { name: "Open chatbot", exact: true }).click();
  await page.getByRole("region", { name: "Chatbot", exact: true }).waitFor();
  await page.getByRole("textbox", { name: "Your question" }).fill(
    "What does trading volume tell me?",
  );
  await capture("chatbot", "Floating chatbot open on the guest Markets page");

  await context.addCookies(documentationLogin);
  await page.reload();
  await navigate("markets", "Market overview");
  await page.getByRole("textbox", { name: "Search stocks" }).waitFor();
  await capture("markets", "Markets overview and equity directory");

  await navigate("stock/" + featured.isin, featured.symbol);
  await page.getByLabel("Algorithm", { exact: true }).selectOption("roc");
  await page
    .getByRole("button", { name: "Analyze stock", exact: true })
    .click();
  await page.waitForLoadState("networkidle");
  await page
    .getByRole("button", { name: "Analyze stock", exact: true })
    .waitFor();
  await capture("stock-detail", "Daily history and rate-of-change analysis");

  await navigate("algorithms", "Algorithms");
  await page.getByLabel("Algorithm", { exact: true }).selectOption("roc");
  await page.getByRole("button", { name: "Scan stocks", exact: true }).click();
  await page
    .getByRole("heading", { name: "Rate of change shortlist", exact: true })
    .waitFor();
  await page.evaluate(() => window.scrollTo(0, 0));
  await capture(
    "algorithms",
    "Market-wide technical screener and ranked shortlist",
  );

  await navigate("watchlist", "Your watchlist");
  await capture(
    "watchlist",
    "Saved stocks in the isolated documentation watchlist",
  );

  await navigate("ai?stock=" + featured.isin, "Your research assistant");
  await page
    .getByRole("button", { name: featured.symbol + " ×", exact: true })
    .waitFor();
  await capture(
    "ai-research",
    "AI task selection and stock question interface before a request",
  );

  await navigate("automation", "Automation setup");
  await page
    .getByRole("heading", { name: "Latest plan check", exact: true })
    .waitFor();
  await capture(
    "automation",
    "Example paper-funded allocation and checked entry levels",
    true,
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await navigate("stock/" + featured.isin, featured.symbol);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Mobile view overflows horizontally.",
  );
  await capture("mobile-stock", "Responsive stock detail on a mobile viewport");
  assert.deepEqual(pageErrors, []);
  await writeFile(
    path.join(output, "manifest.json"),
    JSON.stringify(
      {
        captured_at: new Date().toISOString(),
        source: "Public market tables from locally imported NSE reports",
        isolated_demo: true,
        coverage,
        featured_symbol: featured.symbol,
        watchlist: selections.map((s) => s.symbol),
        ai_responses_generated: false,
        screenshots,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    `Saved ${screenshots.length} screenshots; available session ${coverage.latest_session}.`,
  );
} finally {
  if (browser) await browser.close();
  if (server.exitCode === null) server.kill();
  await exit;
  for (const suffix of ["", "-wal", "-shm"])
    await rm(temporaryDB + suffix, { force: true });
  const privateDirectory = temporaryDB + ".workspaces";
  assert.equal(path.dirname(privateDirectory), path.join(backend, "var"));
  assert(path.basename(privateDirectory).startsWith("readme-"));
  await rm(privateDirectory, { recursive: true, force: true });
}
