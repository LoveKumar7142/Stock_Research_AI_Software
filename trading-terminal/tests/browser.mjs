import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:net";
import { once } from "node:events";
import { chromium } from "@playwright/test";
const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  temp = await mkdtemp(resolve(tmpdir(), "delta-paper-test-"));
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const port = portProbe.address().port;
await new Promise((r) => portProbe.close(r));
const origin = process.env.TERMINAL_E2E_ORIGIN || "http://127.0.0.1:" + port;
assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "Only loopback paper instances are supported");
let server,
  browser,
  logs = "",
  page;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  if (!process.env.TERMINAL_E2E_ORIGIN) {
    server = spawn(process.execPath, ["backend/dist/server.js"], {
      cwd: root,
      env: {
        ...process.env,
        TERMINAL_PORT: String(port),
        TERMINAL_DB: resolve(temp, "test.sqlite3"),
        MYSQL_URL: "",
        REDIS_URL: "",
        TRADING_MODE: "paper",
        LIVE_TRADING_ENABLED: "false",
        BROKER_PROVIDER: "paper",
        SIM_DETERMINISTIC: "true",
        TICK_MS: "1200",
        FRONTEND_ORIGINS: origin,
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    server.stdout.on("data", (d) => (logs += d));
    server.stderr.on("data", (d) => (logs += d));
  }
  let ready = false;
  for (let i = 0; i < 480 && !ready; i++) {
    if (server?.exitCode != null) break;
    try {
      ready = (await (await fetch(origin + "/api/health")).json()).mode === "paper";
    } catch {}
    if (!ready) await wait(250);
  }
  assert(ready, logs);
  assert.equal(
    (await (await fetch(origin + "/api/bootstrap")).json()).setup,
    true,
    "Requires a fresh disposable database.",
  );
  assert.equal((await fetch(origin + "/api/orders")).status, 401);
  browser = await chromium.launch({
    headless: true,
    ...(process.env.TERMINAL_CHROMIUM ? { executablePath: process.env.TERMINAL_CHROMIUM } : {}),
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 930 },
    serviceWorkers: "block",
  });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => {
    errors.push(e.message);
    console.error("Browser error:", e.message);
  });
  page.on("console", (m) => {
    if (m.type() === "error") console.error("Browser console:", m.text().slice(0, 300));
  });
  page.setDefaultTimeout(22000);
  await page.goto(origin);
  const pwd = "TestOnly-" + randomUUID(),
    user = "test-" + randomUUID().slice(0, 8);
  await page.getByLabel("Username").fill(user);
  await page.getByLabel("Password", { exact: true }).fill(pwd);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByRole("heading", { name: "Trading desk", exact: true }).waitFor();
  const nav = async (name) =>
    page
      .getByRole("navigation", { name: "Desktop navigation" })
      .getByRole("link", { name, exact: true })
      .click();
  await nav("Market replay");
  await page.getByLabel("Candle CSV").setInputFiles({
    name: "practice.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "timestamp,open,high,low,close,volume\n" +
      "2026-12-24 09:15,100,102,99,101,250\n" +
      "2026-12-24 09:16,105,108,104,107,320\n" +
      "2026-12-24 09:17,110,112,109,111,340\n",
    ),
  });
  await page.getByLabel("Start time (IST)").fill("09:16");
  await page.getByRole("button", { name: "Load replay" }).click();
  await page.getByText(/Next candle: 09:16 IST.*Last close: ₹101/).waitFor();
  await page.getByRole("button", { name: "Buy", exact: true }).click();
  await page.getByText(/Pending: Buy 1 units/).waitFor();
  await page.getByRole("button", { name: "Next candle" }).click();
  await page.getByRole("row").filter({ hasText: /09:16.*Buy.*₹105/ }).waitFor();
  await page.getByRole("button", { name: "Sell", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await page.getByRole("row").filter({ hasText: /09:17.*Sell.*₹110/ }).waitFor();
  await page.getByText(/End of uploaded session/).waitFor();
  await nav("More");
  await page.getByRole("button", { name: "Log out", exact: true }).click();
  await page.getByLabel("Username").fill(user);
  await page.getByLabel("Password", { exact: true }).fill(pwd);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("● Connected", { exact: true }).waitFor();
  await nav("Watchlist");
  await page.getByRole("button", { name: "Manage lists" }).click();
  await page.getByLabel("List name").fill("Paper options");
  await page.getByRole("button", { name: "Create list" }).click();
  await page.getByRole("dialog", { name: "Manage watchlists" }).waitFor({ state: "hidden" });
  await page.waitForFunction(
    () => document.querySelector(".filters select")?.selectedOptions[0]?.textContent === "Paper options",
  );
  await page.getByLabel("Find instrument").fill("NSE-ORBIT");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("button", { name: "Added", exact: true }).waitFor();
  await page.getByLabel("Find instrument").fill("");
  await page.getByRole("button", { name: "Chart", exact: true }).click();
  await page.getByRole("dialog").getByText("Simulated market depth").waitFor();
  await page.getByLabel("Interval", { exact: true }).selectOption("5");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await nav("Option chain");
  const atm = page.locator("tr.atm");
  await atm.getByRole("button", { name: /^Buy .* CE$/ }).click();
  await page.getByLabel("Order type", { exact: true }).selectOption("Limit");
  const priceBox = page.getByLabel("Limit price", { exact: true });
  const originalPrice = Number(await priceBox.inputValue());
  await page.getByRole("button", { name: "Increase limit price" }).click();
  assert(Number(await priceBox.inputValue()) > originalPrice);
  await page.getByRole("button", { name: "Decrease limit price" }).click();
  assert.equal(Number(await priceBox.inputValue()), originalPrice);
  await page.getByLabel("Order type", { exact: true }).selectOption("Market");
  await page.getByLabel("Lots", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Review order", exact: true }).click();
  await page.getByRole("heading", { name: "Review paper order" }).waitFor();
  await page.getByRole("button", { name: "Confirm paper order" }).evaluate((b) => {
    b.click();
    b.click();
  });
  await nav("Orders");
  await page.getByRole("button", { name: "Completed", exact: true }).click();
  await page.locator(".bookRow").first().waitFor({ timeout: 45000 });
  assert.equal(await page.locator(".bookRow").count(), 1);
  await page.getByRole("button", { name: "Details", exact: true }).click();
  await page.getByRole("heading", { name: "Order history" }).waitFor();
  assert.match(await page.getByRole("dialog").innerText(), /Partial/);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await nav("Portfolio");
  await page.getByRole("button", { name: "Exit / partial exit" }).click();
  await page.getByLabel("Lots", { exact: true }).fill("1");
  await page.getByRole("button", { name: "Review order", exact: true }).click();
  await page.getByRole("button", { name: "Confirm paper order" }).click();
  await page.waitForFunction(
    () => document.querySelector(".bookRow")?.textContent.includes("8 units"),
    undefined,
    { timeout: 30000 },
  );
  await page.getByRole("button", { name: "Exit all positions" }).click();
  await page.getByRole("button", { name: "Confirm exit all" }).click();
  await page.getByText("No positions in the paper account.").waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Closed positions" }).click();
  await page.locator(".bookRow").waitFor();
  await nav("More");
  await page.getByRole("button", { name: "Broker configuration" }).click();
  assert((await page.getByText("Not Configured", { exact: true }).count()) >= 3);
  await page.getByRole("button", { name: "Brokerage calculator" }).click();
  await page.getByLabel("Buy price").fill("100");
  await page.getByLabel("Sell price").fill("110");
  await page.getByRole("button", { name: "Calculate charges" }).click();
  await page.getByText("₹20 per order", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Contract note import" }).click();
  await page.getByLabel("Import contract note summary").setInputFiles({
    name: "paper-note.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ reference: "Test paper note", date: "2026-01-05", charges: "5.25" }),
    ),
  });
  await page.getByText(/Test paper note/).waitFor();
  await page.getByRole("button", { name: "Trading reports" }).click();
  await page.getByText("Yearly", { exact: true }).waitFor();
  const csv = await context.request.get(origin + "/api/export.csv");
  assert.equal(csv.status(), 200);
  const rows = (await csv.text()).trim().split(/\r?\n/);
  assert.equal(rows.length, 5, "One header and four individual fills");
  const cookie = (await context.cookies()).find((c) => c.name === "delta_session");
  assert(cookie.httpOnly);
  const noCsrf = await context.request.post(origin + "/api/reset", { data: { confirm: "RESET PAPER" } });
  assert.equal(noCsrf.status(), 403);
  await context.setOffline(true);
  await page.getByText("○ Disconnected", { exact: true }).waitFor({ timeout: 35000 });
  await context.setOffline(false);
  await page.getByText("● Connected", { exact: true }).waitFor({ timeout: 35000 });
  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = page.getByRole("navigation", { name: "Mobile navigation" });
  await mobile.getByRole("link", { name: "Home", exact: true }).click();
  await page.getByRole("heading", { name: "Trading desk" }).waitFor();
  assert(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    "Mobile dashboard overflows",
  );
  await page
    .getByRole("link", { name: "Option chain", exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await page.locator("tr.atm button").first().click();
  await page.getByRole("dialog").waitFor();
  assert(
    await page.getByRole("dialog").evaluate((d) => d.getBoundingClientRect().right <= innerWidth + 1),
    "Mobile sheet overflows",
  );
  assert.deepEqual(errors, []);
  const pwa = await browser.newContext();
  const shell = await pwa.newPage();
  await shell.goto(origin);
  await shell.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, { timeout: 20000 });
  await shell.goto(origin + "/api/health");
  await shell.goto(origin + "/");
  const cached = await shell.evaluate(async () => {
    const cache = await caches.open("delta-shell-v2");
    return (await cache.keys()).map((r) => new URL(r.url).pathname);
  });
  assert(cached.some((s) => s.startsWith("/assets/")));
  assert(!cached.some((s) => s.startsWith("/api/")));
  await pwa.setOffline(true);
  await shell.goto(origin + "/more");
  await shell.getByRole("button", { name: "Reconnect" }).waitFor();
  await pwa.close();
  console.log(
    "Passed: login, cookies/CSRF, watchlist, charts, price controls, option buy, duplicate click, partial fills and exits, history, reports/CSV, fees, contract note, mobile layout, reconnect and offline PWA shell.",
  );
} catch (e) {
  if (page)
    console.error(
      "Watchlist search",
      await page
        .locator('input[type="search"]')
        .first()
        .inputValue({ timeout: 500 })
        .catch(() => "(none)"),
    );
  if (page)
    console.error(
      "Last screen:",
      (
        await page
          .locator("body")
          .innerText()
          .catch(() => "")
      ).slice(-2200),
    );
  console.error(logs.slice(-1200));
  throw e;
} finally {
  await browser?.close();
  if (server && server.exitCode === null) {
    const exit = once(server, "exit");
    server.kill();
    await exit;
  }
  await rm(temp, { recursive: true, force: true });
}
