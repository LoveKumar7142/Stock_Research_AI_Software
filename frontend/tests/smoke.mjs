import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const backend = resolve(root, "backend");
const database = resolve(
  backend,
  "var",
  "browser-" + randomUUID() + ".sqlite3",
);
await mkdir(dirname(database), { recursive: true });
const portProbe = createServer().listen(0, "127.0.0.1");
await once(portProbe, "listening");
const port = portProbe.address().port;
await new Promise((resolve) => portProbe.close(resolve));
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
      OPENAI_API_KEY: "",
      GROWW_ACCESS_TOKEN: "",
      UPSTOX_ACCESS_TOKEN: "",
      DESK_DB: database,
      DESK_MARKET_DB: database + ".market",
      DESK_WORKSPACE_ROOT: database + ".workspaces",
      DESK_BOOTSTRAP_TOKEN: "",
      DESK_AUTO_SYNC: "0",
      DESK_ENABLE_REPLAY: "1",
      UPSTOX_MARKET_TOKEN: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let logs = "";
server.stdout.on("data", (d) => {
  logs += d;
});
server.stderr.on("data", (d) => {
  logs += d;
});
const delay = (t) => new Promise((resolve) => setTimeout(resolve, t));
const exit = once(server, "exit");
let browser;
try {
  let ready = false;
  for (let i = 0; i < 480; i++) {
    if (server.exitCode !== null) break;
    try {
      ready = (await fetch(origin + "/api/v1/system/health")).ok;
    } catch {}
    if (ready) break;
    await delay(250);
  }
  assert(ready, logs);
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 950 },
  });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  await page.goto(origin);
  await page.getByRole("heading", { name: "Market overview" }).waitFor();
  await page.getByRole("link", { name: "Paper trading", exact: true }).click();
  await page
    .getByRole("heading", { name: "Paper trading", level: 1 })
    .waitFor();
  await page.getByRole("link", { name: "Open paper replay" }).waitFor();
  await page.getByRole("link", { name: "Open Delta Desk" }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.getByRole("link", { name: "Watchlist", exact: true }).click();
  await page.getByRole("heading", { name: "Create your workspace" }).waitFor();
  await page.getByRole("button", { name: "Open chatbot" }).click();
  await page.getByRole("region", { name: "Chatbot" }).waitFor();
  await page.getByRole("link", { name: "Browse markets" }).click();
  await page.getByRole("heading", { name: "Market overview" }).waitFor();
  const chatLauncher = page.getByRole("button", { name: "Open chatbot" });
  const initialChat = await chatLauncher.boundingBox();
  assert(initialChat);
  await page.mouse.move(initialChat.x + 26, initialChat.y + 26);
  await page.mouse.down();
  await page.mouse.move(initialChat.x - 140, initialChat.y - 95, { steps: 5 });
  await page.mouse.up();
  const movedChat = await chatLauncher.boundingBox();
  assert(movedChat && movedChat.x < initialChat.x - 100);
  await chatLauncher.click();
  await page.getByRole("region", { name: "Chatbot" }).waitFor();
  await page
    .getByRole("textbox", { name: "Your question" })
    .fill("What is volume?");
  await page.getByRole("heading", { name: "Market overview" }).click();
  await page
    .getByRole("region", { name: "Chatbot" })
    .waitFor({ state: "hidden" });
  await chatLauncher.click();
  assert.equal(
    await page.getByRole("textbox", { name: "Your question" }).inputValue(),
    "What is volume?",
  );
  await page.getByRole("button", { name: "Minimize chatbot" }).click();
  await page.reload();
  await chatLauncher.click();
  assert.equal(
    await page.getByRole("textbox", { name: "Your question" }).inputValue(),
    "What is volume?",
  );
  await page.route("**/api/v1/market/chat", (route) =>
    route.fulfill({ json: { answer: "Volume counts traded shares." } }),
  );
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByText("Volume counts traded shares.").waitFor();
  await page.reload();
  await chatLauncher.click();
  await page.getByText("Volume counts traded shares.").waitFor();
  await page.unroute("**/api/v1/market/chat");
  await page.getByRole("button", { name: "Minimize chatbot" }).click();
  await page.getByRole("link", { name: "MCP tools", exact: true }).click();
  await page
    .getByRole("heading", { name: "Create your workspace", exact: true })
    .waitFor();
  await page.getByLabel("Your name", { exact: true }).fill("Browser Owner");
  await page
    .getByLabel("Email", { exact: true })
    .fill("browser-owner@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("Browser-research-2026!");
  const passwordField = page.getByLabel("Password", { exact: true });
  assert.equal(await passwordField.getAttribute("type"), "password");
  await page
    .getByRole("button", { name: "Show password", exact: true })
    .click();
  assert.equal(await passwordField.getAttribute("type"), "text");
  await page
    .getByRole("button", { name: "Hide password", exact: true })
    .click();
  assert.equal(await passwordField.getAttribute("type"), "password");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.getByRole("link", { name: "Markets", exact: true }).click();
  await page.getByRole("heading", { name: "Market overview" }).waitFor();
  await page.getByText("Load a stock directory").waitFor();
  const signedIn = await (
    await page.request.get(origin + "/api/v1/market/auth/session")
  ).json();
  const sessionCookie = (await page.context().cookies())
    .map((c) => c.name + "=" + c.value)
    .join("; ");
  for (let n = 0; n < 51; n++) {
    const day = new Date(Date.UTC(2024, 0, n + 1)).toISOString().slice(0, 10);
    const rows = [
      "TradDt,ISIN,SctySrs,TckrSymb,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,PrvsClsgPric,TtlTradgVol,Src,Sgmt",
    ];
    for (let i = 0; i < 7; i++) {
      const p = 100 + (i + 1) * n;
      rows.push(
        [
          day,
          "INE" + String(i).padStart(9, "0"),
          "EQ",
          "TEST" + i,
          "Fixture company " + i,
          p,
          p + 2,
          p - 2,
          p,
          p - i - 1,
          10000 + i * 100 + n * 10,
          "NSE",
          "CM",
        ].join(","),
      );
    }
    const res = await fetch(origin + "/api/v1/market/import", {
      method: "POST",
      headers: {
        "X-Desk-Request": "market",
        "X-CSRF-Token": signedIn.csrf,
        Cookie: sessionCookie,
      },
      body: rows.join("\n"),
    });
    assert.equal(res.status, 200);
  }
  await page.reload();
  await page.getByRole("textbox", { name: "Search stocks" }).fill("company 5");
  await page.getByRole("link", { name: "TEST5 Fixture company 5" }).click();
  await page.getByRole("link", { name: "Set up a broker to buy" }).click();
  await page.getByRole("button", { name: "Add broker", exact: true }).click();
  const setupDialog = page.getByRole("dialog", { name: "Add broker" });
  await setupDialog.getByRole("button", { name: "Zerodha Kite" }).click();
  await setupDialog
    .getByRole("button", { name: "Customise broker links" })
    .click();
  assert.equal(
    await setupDialog.getByLabel("Trading website").inputValue(),
    "https://kite.zerodha.com/",
  );
  await setupDialog
    .getByLabel("Search broker or trading app")
    .fill("Sample Unlisted Broker");
  await setupDialog.getByRole("button", { name: /as a custom broker/ }).click();
  assert.equal(
    await setupDialog.getByLabel("Account label").inputValue(),
    "Sample Unlisted Broker",
  );
  assert.equal(
    await setupDialog.getByLabel("Trading website").inputValue(),
    "",
  );
  await setupDialog.getByRole("button", { name: "Cancel" }).click();
  const addBroker = async (provider, query, label, template = "") => {
    await page.getByRole("button", { name: "Add broker", exact: true }).click();
    const setup = page.getByRole("dialog", { name: "Add broker" });
    await setup.getByLabel("Search broker or trading app").fill(query);
    if (provider === "groww")
      await setup.getByRole("button", { name: "Groww", exact: true }).click();
    else await setup.getByLabel("Choose broker").selectOption(provider);
    await setup.getByLabel("Account label").fill(label);
    if (template) {
      await setup.getByLabel("Trading website").fill("https://broker.example/");
      await setup.getByLabel("Stock URL template").fill(template);
      await setup
        .getByRole("button", { name: "Preview template for this share" })
        .click();
      await setup
        .getByRole("link", { name: "https://broker.example/NSE/quote/TEST5" })
        .waitFor();
    }
    await setup.getByRole("button", { name: "Save broker" }).click();
    await page
      .locator(".brokerAccount")
      .filter({ hasText: label })
      .first()
      .waitFor();
  };
  await addBroker("groww", "groww", "Groww");
  await addBroker(
    "custom",
    "",
    "Personal broker",
    "https://broker.example/{exchange}/quote/{symbol}",
  );
  await addBroker("angel", "angel", "Angel One");
  const initial = await (
    await page.request.get(origin + "/api/v1/market/brokers")
  ).json();
  const growwId = initial.profiles.find((p) => p.provider === "groww").id;
  await page.route("**/stocks/INE000000005/brokers/*/destination", (route) =>
    route.fulfill({
      json: {
        url: route
          .request()
          .url()
          .endsWith("/" + growwId + "/destination")
          ? "https://groww.in/stocks/test-company-five"
          : null,
      },
    }),
  );
  await page.getByRole("link", { name: "Back to share" }).click();
  const growwBuy = page.getByRole("link", { name: "Buy on Groww" });
  await growwBuy.waitFor();
  assert.equal(
    await growwBuy.getAttribute("href"),
    "https://groww.in/stocks/test-company-five",
  );
  const picker = page.getByLabel("Buy with broker");
  assert.equal(await picker.locator("option").count(), 3);
  await picker.selectOption({ label: "Angel One" });
  assert.equal(
    await page
      .getByRole("link", { name: "Open Angel One" })
      .getAttribute("href"),
    "https://www.angelone.in/trade/",
  );
  await page.getByRole("button", { name: "Set share link" }).click();
  await page
    .getByLabel("Exact Angel One share link")
    .fill("https://broker.example/angel/test5");
  await page.getByRole("button", { name: "Save share link" }).click();
  assert.equal(
    await page
      .getByRole("link", { name: "Buy on Angel One" })
      .getAttribute("href"),
    "https://broker.example/angel/test5",
  );
  await picker.selectOption({ label: "Personal broker" });
  const customBuy = page.getByRole("link", { name: "Buy on Personal broker" });
  await customBuy.waitFor();
  await page.reload();
  await growwBuy.waitFor();
  await page.getByRole("link", { name: "Manage brokers" }).click();
  const personal = page
    .locator(".brokerAccount")
    .filter({ hasText: "Personal broker" });
  await personal.getByRole("button", { name: "Make default" }).click();
  await personal.getByText("Default", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Back to share" }).click();
  await page.reload();
  await customBuy.waitFor();
  await page
    .context()
    .route("https://broker.example/**", (route) =>
      route.fulfill({ body: "Broker stock page" }),
    );
  const tabOpened = page.waitForEvent("popup");
  await customBuy.click();
  const brokerTab = await tabOpened;
  await brokerTab.waitForLoadState();
  assert.equal(brokerTab.url(), "https://broker.example/NSE/quote/TEST5");
  await brokerTab.close();
  await page.getByRole("button", { name: "Save TEST5 to watchlist" }).click();
  await page
    .getByRole("button", { name: "Remove TEST5 from watchlist" })
    .waitFor();
  await page.getByLabel("Algorithm", { exact: true }).selectOption("rsi");
  await page.getByRole("button", { name: "Analyze stock" }).click();
  await page.getByRole("heading", { name: "Signal breakdown" }).waitFor();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Algorithms" })
    .click();
  await page.getByRole("heading", { name: /Algorithm library/ }).waitFor();
  assert.equal(await page.locator(".algoCard").count(), 20);
  await page.getByRole("button", { name: "Scan stocks" }).click();
  await page.getByRole("heading", { name: "Best Search shortlist" }).waitFor();
  assert.equal(await page.locator(".scanOutput tbody tr").count(), 5);
  await page.getByLabel("Algorithm", { exact: true }).selectOption("donchian");
  await page.getByLabel("Universe", { exact: true }).selectOption("watchlist");
  await page.getByRole("button", { name: "Scan stocks" }).click();
  await page
    .getByRole("heading", { name: "Donchian breakout shortlist" })
    .waitFor();
  assert.equal(await page.locator(".scanOutput tbody tr").count(), 1);
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Automation setup" })
    .click();
  await page.getByRole("heading", { name: "Automation setup" }).waitFor();
  await page.getByLabel("Balance source").selectOption({ label: "Groww" });
  await page.getByLabel("Access token for Groww").waitFor();
  await page.getByLabel("Balance source").selectOption("paper");
  await page.getByLabel("Paper balance ₹").fill("850");
  await page.getByLabel("Daily buy limit ₹").fill("800");
  await page.getByLabel("Cash to reserve ₹").fill("60");
  await page
    .getByLabel("Stock selection", { exact: true })
    .selectOption("manual");
  await page.getByLabel("Find NSE stock").fill("TEST5");
  await page.getByRole("button", { name: "TEST5 · Fixture company 5" }).click();
  await page.getByLabel("Fixed base price ₹ (optional)").fill("100");
  await page.getByLabel("Quantity", { exact: true }).fill("5");
  await page.getByRole("button", { name: "Add lower level" }).click();
  await page.getByLabel("Drop from base %").nth(1).fill("5");
  await page.getByLabel("Quantity", { exact: true }).nth(1).fill("3");
  await page.getByLabel("Stop-loss %").fill("5");
  await page.getByLabel("Profit target %").fill("10");
  await page.getByRole("button", { name: "Save and check setup" }).click();
  await page.getByText("After prior fill", { exact: true }).waitFor();
  assert.match(await page.locator(".setupTotals").innerText(), /785\.00/);
  await page.getByRole("button", { name: "Start daily checks" }).click();
  await page.getByText("Plan checks running", { exact: true }).waitFor();
  await page.reload();
  await page.getByRole("button", { name: "Pause daily checks" }).click();
  await page.getByText("Plan checks paused", { exact: true }).waitFor();
  assert.equal(
    await page.getByLabel("Quantity", { exact: true }).nth(1).inputValue(),
    "3",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Automation setup overflows mobile",
  );
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Watchlist" })
    .click();
  await page.getByRole("link", { name: "TEST5 Fixture company 5" }).waitFor();
  await page.getByRole("link", { name: "TEST5 Fixture company 5" }).click();
  await customBuy.waitFor();
  await picker.selectOption({ label: "Angel One" });
  await page.getByRole("link", { name: "Buy on Angel One" }).waitFor();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "Mobile broker picker overflows",
  );
  await page.getByRole("link", { name: "Manage brokers" }).click();
  const angel = page.locator(".brokerAccount").filter({ hasText: "Angel One" });
  await angel.getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Account label").fill("Second account");
  await page.getByRole("button", { name: "Save broker" }).click();
  const renamed = page
    .locator(".brokerAccount")
    .filter({ hasText: "Second account" });
  await renamed.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("button", { name: "Remove account" }).click();
  await page.getByText("Broker account removed.", { exact: true }).waitFor();
  await page.getByRole("link", { name: "Back to share" }).click();
  await customBuy.waitFor();
  assert.equal(await picker.locator("option").count(), 2);
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.getByRole("link", { name: "AI se samjho" }).click();
  await page
    .getByRole("heading", { name: "Your research assistant" })
    .waitFor();
  await page.getByRole("button", { name: "TEST5 ×", exact: true }).waitFor();
  await page.route("**/api/v1/market/ai/status", (route) =>
    route.fulfill({ json: { configured: true, model: "test-model" } }),
  );
  const aiRequests = [];
  await page.route("**/api/v1/market/ai/research", (route) => {
    aiRequests.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        answer: "Test evidence: latest session only.",
        model: "test-model",
        generated_at: new Date().toISOString(),
        evidence: { as_of: "2026-12-24" },
      },
    });
  });
  await page.reload();
  await page.getByRole("button", { name: "TEST5 ×", exact: true }).waitFor();
  await page.getByRole("button", { name: "Ask AI", exact: true }).click();
  await page
    .getByText("Test evidence: latest session only.", { exact: true })
    .waitFor();
  assert.equal(aiRequests[0].mode, "explain");
  assert.equal(aiRequests[0].isins.length, 1);
  await page
    .getByLabel("Your question", { exact: true })
    .fill("Risk detail batao");
  await page
    .getByRole("button", { name: "Ask follow-up", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Ask follow-up", exact: true })
    .waitFor({ state: "visible" });
  await page.waitForFunction(
    () => !document.querySelector(".aiControls button.primary:disabled"),
  );
  assert.equal(aiRequests[1].history.length, 2);
  for (const task of [
    "AI Stock Finder",
    "Compare stocks",
    "Watchlist briefing",
    "News & results reader",
    "Paper-trade coach",
  ]) {
    await page.getByRole("button", { name: task, exact: true }).click();
  }
  await page
    .getByLabel("Upload paper terminal trade export (.csv)")
    .setInputFiles({
      name: "paper.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "id,side,qty,price,realized,charges,ts\n1,BUY,2,100,0,1,123",
      ),
    });
  await page.getByRole("button", { name: "Ask AI", exact: true }).click();
  await page
    .getByText("Test evidence: latest session only.", { exact: true })
    .waitFor();
  assert.equal(aiRequests.at(-1).mode, "coach");
  assert(aiRequests.at(-1).document.includes("BUY"));
  await page.setViewportSize({ width: 390, height: 844 });
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    "AI mobile layout overflows",
  );
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto(origin + "/#library");
  await page
    .getByRole("heading", { name: "Document library", exact: true })
    .waitFor();
  await page.getByLabel("Upload document", { exact: true }).setInputFiles({
    name: "demo-report.txt",
    mimeType: "text/plain",
    buffer: Buffer.from(
      "The company reports debt of INR 42 crore. Foreign currency exposure and raw-material prices are principal business risks.",
    ),
  });
  await page
    .getByText("Document added. Keyword retrieval is ready.", { exact: true })
    .waitFor();
  await page
    .getByLabel("Question about your documents", { exact: true })
    .fill("What debt and risks are disclosed?");
  await page
    .getByRole("button", { name: "Ask documents", exact: true })
    .click();
  await page
    .locator(".conversationMessage.assistant")
    .getByText(/42 crore/)
    .first()
    .waitFor();
  await page.reload();
  await page
    .getByLabel("Saved conversation")
    .selectOption({ label: "What debt and risks are disclosed?" });
  await page
    .locator(".conversationMessage.assistant")
    .getByText(/42 crore/)
    .first()
    .waitFor();
  await page.goto(origin + "/#agent");
  await page.getByRole("heading", { name: "AI tools", exact: true }).waitFor();
  await page
    .getByLabel("Tool", { exact: true })
    .selectOption("update_watchlist");
  await page
    .getByLabel("Arguments (JSON)", { exact: true })
    .fill(JSON.stringify({ isin: "INE000000006", enabled: true }));
  await page.getByRole("button", { name: "Run tool", exact: true }).click();
  await page
    .getByRole("button", { name: "Approve action", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Approve action", exact: true })
    .click();
  await page.getByText("No pending changes.", { exact: true }).waitFor();
  const ownWatchlist = await (
    await page.request.get(origin + "/api/v1/market/stocks?view=watchlist")
  ).json();
  assert(ownWatchlist.items.some((s) => s.isin === "INE000000006"));
  await page.goto(origin + "/#reports");
  await page
    .getByRole("heading", { name: "Scheduled reports", exact: true })
    .waitFor();
  await page
    .getByLabel("Report name", { exact: true })
    .fill("Browser daily research");
  await page.getByLabel("Algorithm", { exact: true }).selectOption("gap");
  await page
    .getByRole("button", { name: "Create schedule", exact: true })
    .click();
  const reportRow = page
    .locator(".tokenRow")
    .filter({ hasText: "Browser daily research" });
  await reportRow.getByRole("button", { name: "Run now", exact: true }).click();
  await page
    .locator(".reportRun")
    .filter({ hasText: "completed" })
    .first()
    .waitFor();
  const other = await browser.newContext({
    viewport: { width: 1440, height: 950 },
  });
  const otherPage = await other.newPage();
  await otherPage.goto(origin);
  await otherPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await otherPage
    .getByRole("heading", { name: "Welcome back", exact: true })
    .waitFor();
  await otherPage
    .getByRole("button", { name: "Create an account", exact: true })
    .click();
  await otherPage
    .getByLabel("Your name", { exact: true })
    .fill("Second Researcher");
  await otherPage
    .getByLabel("Email", { exact: true })
    .fill("second-researcher@example.test");
  await otherPage
    .getByLabel("Password", { exact: true })
    .fill("Second-researcher-2026!");
  await otherPage
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await otherPage
    .getByRole("heading", { name: "Market overview", exact: true })
    .waitFor();
  await otherPage.goto(origin + "/#library");
  await otherPage
    .getByText("Upload your first document to begin.", { exact: true })
    .waitFor();
  assert.equal(
    await otherPage.getByText("demo-report.txt", { exact: true }).count(),
    0,
  );
  await otherPage
    .getByRole("button", { name: "Sign out", exact: true })
    .click();
  await otherPage
    .getByRole("heading", { name: "Welcome back", exact: true })
    .waitFor();
  await other.close();
  await page.goto(origin + "/?workspace=replay");
  await page.getByRole("heading", { name: "Your research desk" }).waitFor();
  await page.getByRole("button", { name: "Open chatbot" }).click();
  await page.getByText("Volume counts traded shares.").waitFor();
  await page.getByRole("button", { name: "Minimize chatbot" }).click();
  assert.equal(await page.locator(".shortlist tbody tr").count(), 5);
  const shots = process.env.DESK_SCREENSHOT_DIR;
  if (shots) {
    await mkdir(shots, { recursive: true });
    await page.screenshot({
      path: resolve(shots, "desktop.png"),
      fullPage: true,
    });
  }
  const nav = async (name) =>
    page
      .getByRole("navigation")
      .getByRole("button", { name, exact: true })
      .click();
  await nav("Stock Finder");
  await page.getByLabel("Maximum share price").fill("4000");
  await page.getByRole("button", { name: "Save and run screen" }).click();
  await page.getByRole("heading", { name: "Your research desk" }).waitFor();
  const eligible = page
    .locator(".shortlist tr")
    .filter({ hasText: "Eligible" })
    .first();
  await eligible.getByRole("button").click();
  await page.getByRole("button", { name: "Open research brief" }).click();
  await page.getByRole("button", { name: "Queue paper entry" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Paper entry queued" })
    .waitFor();
  await nav("Portfolio");
  await page.getByRole("button", { name: "Next bar" }).click();
  await page.getByRole("button", { name: "Close paper position" }).click();
  await page
    .getByRole("status")
    .filter({ hasText: "Paper position closed" })
    .waitFor();
  await nav("Performance");
  await page.getByRole("heading", { name: "Paper ledger" }).waitFor();
  await nav("Automation");
  await page.getByRole("button", { name: "Halt new entries" }).click();
  await page.getByRole("button", { name: "Resume entries" }).waitFor();
  await nav("Market Outlook");
  await page
    .getByRole("heading", { name: "Direction into the close" })
    .waitFor();
  await nav("Activity");
  await page.getByRole("heading", { name: "Event log" }).waitFor();
  await page
    .getByRole("button", { name: "Data sources", exact: true })
    .first()
    .click();
  await page.getByRole("heading", { name: "Upstox market feed" }).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await nav("Today");
  await page.getByRole("heading", { name: "Your research desk" }).waitFor();
  await page.locator(".sidebar").waitFor({ state: "hidden" });
  const dismiss = page.getByRole("button", { name: "Dismiss message" });
  if (await dismiss.isVisible()) await dismiss.click();
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    "Mobile layout overflows horizontally",
  );
  if (shots)
    await page.screenshot({
      path: resolve(shots, "mobile.png"),
      fullPage: true,
    });
  assert.deepEqual(pageErrors, []);
  console.log(
    "Passed: signup/login, private document chat, MCP approvals, scheduled reports, second-user isolation, multi-broker setup, desktop/mobile research and paper trading.",
  );
} finally {
  if (browser) await browser.close();
  if (server.exitCode === null) server.kill();
  await exit;
  for (const suffix of [
    "",
    "-wal",
    "-shm",
    ".market",
    ".market-wal",
    ".market-shm",
  ])
    await rm(database + suffix, { force: true });
  const workspaceFolder = database + ".workspaces";
  assert.equal(dirname(workspaceFolder), resolve(backend, "var"));
  assert(workspaceFolder.startsWith(resolve(backend, "var", "browser-")));
  await rm(workspaceFolder, { recursive: true, force: true });
}
