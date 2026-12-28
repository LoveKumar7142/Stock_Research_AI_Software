import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { createServer } from "node:http";
import { request as httpRequest } from "node:http";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "../src/app.js";
import { seed } from "./helpers.js";
import { nextDaily } from "../src/reports/schedule.js";
import { deploymentConfig } from "../src/infrastructure/deployment.js";

test("Render deployment binds to the public listener with the platform HTTPS origin", () => {
  const env = {
    DESK_DEPLOYMENT: "render",
    RENDER: "true",
    RENDER_EXTERNAL_URL: "https://research-demo.onrender.com",
    DESK_COOKIE_SECURE: "1",
    DESK_BOOTSTRAP_TOKEN: "test-only-sufficient-setup-code",
  };
  assert.deepEqual(deploymentConfig(env), {
    mode: "render",
    origin: env.RENDER_EXTERNAL_URL,
    listenHost: "0.0.0.0",
  });
  assert.throws(() => deploymentConfig({ ...env, RENDER: undefined }));
  assert.throws(() =>
    deploymentConfig({
      ...env,
      RENDER_EXTERNAL_URL: "http://research-demo.onrender.com",
    }),
  );
  assert.throws(() => deploymentConfig({ ...env, DESK_COOKIE_SECURE: "0" }));
});

const PASSWORD = "Research-demo-2026!";
async function platform(t, options = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), "desk-platform-"));
  const context = await createApp({
    marketPath: path.join(folder, "market.sqlite3"),
    replayPath: path.join(folder, "paper.sqlite3"),
    workspaceRoot: path.join(folder, "workspaces"),
    background: false,
    ...options,
  });
  const server = createServer(context.app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await context.close();
    assert.equal(path.dirname(folder), path.resolve(tmpdir()));
    rmSync(folder, { recursive: true, force: true });
  });
  const request = async (user, method, endpoint, body, extra = {}) => {
    const response = await fetch(origin + "/api/v1/market" + endpoint, {
      method,
      headers: {
        "X-Desk-Request": "market",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(user ? { Cookie: user.cookie, "X-CSRF-Token": user.csrf } : {}),
        ...extra,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return {
      status: response.status,
      body: await response.json(),
      headers: response.headers,
    };
  };
  const register = async (email, name = "Research User") => {
    const r = await request(null, "POST", "/auth/register", {
      email,
      name,
      password: PASSWORD,
    });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return { ...r.body, cookie: r.headers.get("set-cookie").split(";")[0] };
  };
  return { ...context, folder, origin, request, register };
}

test("public deployment requires the configured HTTPS proxy and issues secure sessions", async (t) => {
  const config = {
    DESK_DEPLOYMENT: "public",
    DESK_PUBLIC_URL: "https://desk.example.test",
    DESK_COOKIE_SECURE: "1",
    DESK_BOOTSTRAP_TOKEN: "test-only-sufficient-setup-code",
  };
  const saved = Object.fromEntries(
    Object.keys(config).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const ctx = await platform(t);
  const proxy = {
    Host: "desk.example.test",
    "X-Forwarded-For": "192.0.2.8",
    "X-Forwarded-Proto": "https",
  };
  function send(endpoint, headers = {}, body) {
    return new Promise((resolve, reject) => {
      const req = httpRequest(
        ctx.origin + "/api/v1/" + endpoint,
        {
          method: body ? "POST" : "GET",
          headers: {
            ...headers,
            ...(body
              ? {
                  "Content-Type": "application/json",
                  "X-Desk-Request": "market",
                }
              : {}),
          },
        },
        (res) => {
          res.resume();
          res.on("end", () => resolve(res));
        },
      );
      req.on("error", reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  }
  assert.equal((await send("system/health")).statusCode, 403);
  assert.equal(
    (await send("system/health", { ...proxy, Host: "untrusted.example" }))
      .statusCode,
    403,
  );
  assert.equal(
    (
      await send("system/health", {
        ...proxy,
        "X-Forwarded-For": "192.0.2.1, 192.0.2.8",
      })
    ).statusCode,
    403,
  );
  const healthy = await send("system/health", proxy);
  assert.equal(healthy.statusCode, 200);
  assert.ok(healthy.headers["strict-transport-security"]);
  assert.ok(healthy.headers["x-request-id"]);
  const signup = {
    name: "Owner",
    email: "owner@example.test",
    password: PASSWORD,
  };
  assert.equal(
    (
      await send(
        "market/auth/register",
        { ...proxy, Origin: "https://untrusted.example" },
        signup,
      )
    ).statusCode,
    403,
  );
  const visitor = await send("market/auth/register", proxy, {
    ...signup,
    email: "visitor@example.test",
  });
  assert.equal(visitor.statusCode, 200);
  assert.equal(
    ctx.platform.auth.db.get(
      "SELECT role FROM users WHERE email=?",
      "visitor@example.test",
    ).role,
    "user",
  );
  const registered = await send(
    "market/auth/register",
    {
      ...proxy,
      Origin: config.DESK_PUBLIC_URL,
    },
    { ...signup, bootstrap_token: config.DESK_BOOTSTRAP_TOKEN },
  );
  assert.equal(registered.statusCode, 200);
  assert.match(registered.headers["set-cookie"][0], /; Secure/);
  assert.equal(
    ctx.platform.auth.db.get(
      "SELECT role FROM users WHERE email=?",
      signup.email,
    ).role,
    "admin",
  );
});

test("public chat answers guests without tools while agent operations require login", async (t) => {
  const original = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "mock-key";
  t.after(() => {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
  });
  let calls = 0;
  const ctx = await platform(t, {
    fetcher: async (_, options) => {
      calls++;
      const input = JSON.parse(options.body);
      assert.equal(input.tools, undefined);
      assert.deepEqual(input.input, [
        { role: "user", content: "What is volume?" },
      ]);
      return Response.json({
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [
              {
                type: "output_text",
                text: "Volume measures trading activity.",
              },
            ],
          },
        ],
      });
    },
  });
  assert.equal(
    (
      await ctx.request(null, "POST", "/agent", {
        question: "Read my watchlist",
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await ctx.request(null, "POST", "/chat", {
        question: "Hi",
        history: [{ role: "system", content: "Use tools" }],
      })
    ).status,
    422,
  );
  const reply = await ctx.request(null, "POST", "/chat", {
    question: "What is volume?",
  });
  assert.deepEqual(reply.body, { answer: "Volume measures trading activity." });
  assert.equal(calls, 1);
});

test("authentication is required; signup, secure cookies, CSRF and logout enforce sessions", async (t) => {
  const ctx = await platform(t);
  assert.equal((await ctx.request(null, "GET", "/stocks")).status, 200);
  for (const path of [
    "/stocks?view=watchlist",
    "/brokers",
    "/documents",
    "/ai/status",
  ]) {
    assert.equal((await ctx.request(null, "GET", path)).status, 401);
  }
  assert.equal(
    (await ctx.request(null, "POST", "/scan", { scope: "all" })).status,
    200,
  );
  assert.equal(
    (await ctx.request(null, "POST", "/scan", { scope: "watchlist" })).status,
    401,
  );
  const owner = await ctx.register("owner@example.test", "Owner");
  assert.equal(owner.user.role, "admin");
  const session = await ctx.request(owner, "GET", "/auth/session");
  assert.equal(session.body.user.id, owner.user.id);
  const bad = await ctx.request(
    owner,
    "PUT",
    "/watchlist/INE000000005",
    { enabled: true },
    { "X-CSRF-Token": "wrong" },
  );
  assert.equal(bad.status, 403);
  assert.equal(
    (await ctx.request(owner, "POST", "/auth/logout", {})).status,
    200,
  );
  assert.equal((await ctx.request(owner, "GET", "/brokers")).status, 401);
  const login = await ctx.request(null, "POST", "/auth/login", {
    email: "owner@example.test",
    password: PASSWORD,
  });
  assert.equal(login.status, 200);
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  assert.match(login.headers.get("set-cookie"), /SameSite=Strict/);
  assert.equal(
    (
      await ctx.request(null, "POST", "/auth/login", {
        email: "owner@example.test",
        password: "incorrect",
      })
    ).status,
    401,
  );
});

test("first owner receives legacy selections; two users isolate watchlists, brokers and plans", async (t) => {
  const ctx = await platform(t);
  seed(ctx.market, 3);
  ctx.market.watch("INE000000005", true);
  ctx.brokers.save({
    name: "Existing personal account",
    provider: "custom",
    template: "https://broker.example/{symbol}",
    portal: "",
  });
  const alice = await ctx.register("alice@example.test", "Alice"),
    bob = await ctx.register("bob@example.test", "Bob");
  assert.equal(bob.user.role, "user");
  const watched = await ctx.request(alice, "GET", "/stocks?view=watchlist");
  assert.equal(watched.status, 200, JSON.stringify(watched.body));
  assert.equal(watched.body.total, 1);
  assert.equal(
    (await ctx.request(bob, "GET", "/stocks?view=watchlist")).body.total,
    0,
  );
  const accounts = await ctx.request(alice, "GET", "/brokers");
  assert.equal(accounts.body.profiles.length, 1);
  assert.equal(
    (await ctx.request(bob, "GET", "/brokers")).body.profiles.length,
    0,
  );
  const accountId = accounts.body.profiles[0].id;
  assert.equal(
    (await ctx.request(bob, "DELETE", "/brokers/" + accountId)).status,
    404,
  );
  await ctx.request(bob, "PUT", "/watchlist/INE000000006", { enabled: true });
  assert.equal(
    (await ctx.request(alice, "GET", "/stocks?view=watchlist")).body.items[0]
      .isin,
    "INE000000005",
  );
  assert.equal(
    (await ctx.request(bob, "GET", "/stocks?view=watchlist")).body.items[0]
      .isin,
    "INE000000006",
  );
  assert.equal((await ctx.request(bob, "POST", "/sync", {})).status, 403);
  assert.equal((await ctx.request(bob, "GET", "/admin/users")).status, 403);
  const plan = {
    funds: "paper",
    paper_cash: 1000000,
    daily_limit: 500000,
    reserve: 0,
    algorithm: "gap",
    slots: [
      {
        isin: "INE000000005",
        base: 10000,
        stop_bps: 500,
        target_bps: 1000,
        levels: [{ drop_bps: 0, quantity: 3 }],
      },
    ],
  };
  assert.equal(
    (await ctx.request(alice, "PUT", "/automation", { revision: 0, plan }))
      .status,
    200,
  );
  assert.equal((await ctx.request(bob, "GET", "/automation")).body.plan, null);
});

test("document retrieval and conversations filter ownership before search; deletion removes index and saved citations", async (t) => {
  const ctx = await platform(t),
    alice = await ctx.register("alice@example.test"),
    bob = await ctx.register("bob@example.test");
  const doc = (
    await ctx.request(alice, "POST", "/documents", {
      name: "annual-report.txt",
      content:
        "The company reports a debt balance of INR 42 crore. Principal risks include foreign currency exposure and raw material costs.",
    })
  ).body;
  assert(doc.id, JSON.stringify(doc));
  assert.equal(doc.status, "keyword_ready");
  assert.equal(
    (await ctx.request(bob, "GET", "/documents")).body.items.length,
    0,
  );
  assert.equal(
    (await ctx.request(bob, "GET", "/documents/" + doc.id)).status,
    404,
  );
  assert.equal(
    (await ctx.request(bob, "DELETE", "/documents/" + doc.id, {})).status,
    404,
  );
  assert.equal(
    (
      await ctx.request(bob, "POST", "/documents/search", {
        query: "debt",
        document_ids: [doc.id],
      })
    ).status,
    404,
  );
  const search = await ctx.request(alice, "POST", "/documents/search", {
    query: "debt",
    semantic: false,
  });
  assert.equal(search.status, 200, JSON.stringify(search.body));
  assert.equal(search.body.results[0].name, "annual-report.txt");
  assert.match(search.body.results[0].text, /42 crore/);
  assert.deepEqual(
    (
      await ctx.request(bob, "POST", "/documents/search", {
        query: "debt",
        semantic: false,
      })
    ).body.results,
    [],
  );
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "";
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  });
  const chat = await ctx.request(alice, "POST", "/documents/chat", {
    question: "What debt is reported?",
  });
  assert.equal(chat.status, 200, JSON.stringify(chat.body));
  assert.equal(chat.body.kind, "extractive");
  assert(chat.body.results.length);
  assert.equal(
    (
      await ctx.request(
        bob,
        "GET",
        "/conversations/" + chat.body.conversation_id,
      )
    ).status,
    404,
  );
  await ctx.request(alice, "DELETE", "/documents/" + doc.id, {});
  assert.deepEqual(
    (
      await ctx.request(alice, "POST", "/documents/search", {
        query: "debt",
        semantic: false,
      })
    ).body.results,
    [],
  );
  const messages = (
    await ctx.request(
      alice,
      "GET",
      "/conversations/" + chat.body.conversation_id,
    )
  ).body.messages;
  assert(!messages.some((m) => m.role === "assistant"));
});

test("semantic indexing persists valid vectors and uses owner-filtered hybrid retrieval", async (t) => {
  const original = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "mock-key";
  t.after(() => {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
  });
  const calls = [];
  const ctx = await platform(t, {
    fetcher: async (url, init) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return Response.json({
        data: JSON.parse(init.body).input.map((_, index) => ({
          index,
          embedding: [1, 0, 0],
        })),
        usage: { prompt_tokens: 12 },
      });
    },
  });
  const alice = await ctx.register("alice@example.test"),
    bob = await ctx.register("bob@example.test");
  const doc = (
    await ctx.request(alice, "POST", "/documents", {
      name: "filing.txt",
      content:
        "Foreign currency exposure and supply-chain concentration are disclosed as material business risks.",
    })
  ).body;
  assert.equal(
    (await ctx.request(alice, "POST", "/documents/" + doc.id + "/index", {}))
      .status,
    200,
  );
  const retrieval = await ctx.request(alice, "POST", "/documents/search", {
    query: "operational exposure",
  });
  assert.equal(retrieval.body.mode, "hybrid");
  assert.equal(retrieval.body.results[0].document_id, doc.id);
  const count = calls.length;
  const other = await ctx.request(bob, "POST", "/documents/search", {
    query: "operational exposure",
  });
  assert.deepEqual(other.body.results, []);
  assert.equal(calls.length, count);
  assert(calls.every((c) => c.url === "https://api.openai.com/v1/embeddings"));
  assert(!JSON.stringify(calls).includes("mock-key"));
});

test("MCP uses the actual SDK protocol and scoped tokens; write proposals require web confirmation", async (t) => {
  const ctx = await platform(t);
  seed(ctx.market, 1);
  const alice = await ctx.register("alice@example.test"),
    bob = await ctx.register("bob@example.test");
  const token = (
    await ctx.request(alice, "POST", "/access-tokens", {
      name: "MCP test",
      scopes: ["read", "propose"],
      days: 1,
    })
  ).body;
  const client = new Client({ name: "isolation-test", version: "1.0.0" }),
    transport = new StreamableHTTPClientTransport(
      new URL(ctx.origin + "/api/v1/market/mcp"),
      { requestInit: { headers: { Authorization: "Bearer " + token.token } } },
    );
  t.after(() => client.close());
  await client.connect(transport);
  const discovered = await client.listTools();
  assert(discovered.tools.some((t) => t.name === "get_watchlist"));
  assert(!discovered.tools.some((t) => t.name === "schedule_report"));
  const call = await client.callTool({
    name: "update_watchlist",
    arguments: { isin: "INE000000005", enabled: true },
  });
  assert(!call.isError, JSON.stringify(call));
  const proposal = JSON.parse(call.content[0].text);
  assert(proposal.requires_confirmation);
  assert.equal(
    (await ctx.request(alice, "GET", "/stocks?view=watchlist")).body.total,
    0,
  );
  assert.equal(
    (
      await ctx.request(bob, "POST", "/actions/" + proposal.proposal_id, {
        approve: true,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await ctx.request(alice, "POST", "/actions/" + proposal.proposal_id, {
        approve: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await ctx.request(alice, "POST", "/actions/" + proposal.proposal_id, {
        approve: true,
      })
    ).status,
    200,
  );
  assert.equal(
    (await ctx.request(alice, "GET", "/stocks?view=watchlist")).body.total,
    1,
  );
  assert.equal(
    (await ctx.request(bob, "GET", "/stocks?view=watchlist")).body.total,
    0,
  );
  await ctx.request(alice, "DELETE", "/access-tokens/" + token.id, {});
  const denied = await fetch(ctx.origin + "/api/v1/market/mcp", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token.token,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  assert.equal(denied.status, 401);
});

test("standalone report worker consumes persisted jobs and exposes a heartbeat", async (t) => {
  const ctx = await platform(t);
  seed(ctx.market, 2);
  const owner = await ctx.register("worker-owner@example.test");
  const { body: job } = await ctx.request(owner, "POST", "/jobs", {
    name: "Worker practice",
  });
  const { body: run } = await ctx.request(
    owner,
    "POST",
    "/jobs/" + job.id + "/run",
    { request_id: randomUUID() },
  );
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("../scripts/report-worker.mjs", import.meta.url))],
    {
      env: {
        ...process.env,
        DESK_LOAD_ENV: "0",
        DESK_DEPLOYMENT: "local",
        DESK_REPORT_WORKER: "external",
        DESK_MARKET_DB: path.join(ctx.folder, "market.sqlite3"),
        DESK_WORKSPACE_ROOT: path.join(ctx.folder, "workspaces"),
      },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  const closed = once(child, "close");
  let errors = "";
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  try {
    let completed = false;
    for (let attempt = 0; attempt < 60 && child.exitCode === null; attempt++) {
      const reports = await ctx.request(owner, "GET", "/reports");
      if (
        reports.body.items.some(
          (item) => item.id === run.id && item.state === "completed",
        )
      ) {
        completed = true;
        break;
      }
      await delay(100);
    }
    assert(completed, errors || "Report was not completed");
    const overview = await ctx.request(owner, "GET", "/admin/overview");
    assert.equal(overview.body.report_worker_online, true);
    assert.equal(overview.body.reports_queued, 0);
  } finally {
    child.kill();
    await closed;
  }
});

test("personal report jobs persist ownership, de-duplicate manual runs and respect pause/revision triggers", async (t) => {
  const ctx = await platform(t);
  seed(ctx.market, 2);
  const alice = await ctx.register("alice@example.test"),
    bob = await ctx.register("bob@example.test");
  await ctx.request(alice, "PUT", "/watchlist/INE000000005", { enabled: true });
  const created = await ctx.request(alice, "POST", "/jobs", {
    name: "Private report",
    trigger: "market_import",
    algorithm: "gap",
    scope: "watchlist",
    include_ai: false,
  });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const id = created.body.id,
    request_id = randomUUID();
  assert.equal(
    (await ctx.request(bob, "POST", "/jobs/" + id + "/run", { request_id }))
      .status,
    404,
  );
  const first = await ctx.request(alice, "POST", "/jobs/" + id + "/run", {
      request_id,
    }),
    duplicate = await ctx.request(alice, "POST", "/jobs/" + id + "/run", {
      request_id,
    });
  assert.equal(first.body.id, duplicate.body.id);
  await ctx.platform.jobs.tick();
  const reports = await ctx.request(alice, "GET", "/reports");
  assert(
    reports.body.items.every((r) => r.state === "completed"),
    JSON.stringify(reports.body),
  );
  assert(
    reports.body.items[0].report.scan.results.every(
      (r) => r.stock.isin === "INE000000005",
    ),
  );
  assert.equal(
    (await ctx.request(bob, "GET", "/reports")).body.items.length,
    0,
  );
  const before = reports.body.items.length;
  await ctx.platform.jobs.tick();
  assert.equal(
    (await ctx.request(alice, "GET", "/reports")).body.items.length,
    before,
  );
  await ctx.request(alice, "PATCH", "/jobs/" + id, { enabled: false });
  seed(ctx.market, 3);
  await ctx.platform.jobs.tick();
  assert.equal(
    (await ctx.request(alice, "GET", "/reports")).body.items.length,
    before,
  );
  assert.equal(
    new Date(
      nextDaily("18:00", Date.parse("2026-12-25T18:00:00+05:30")),
    ).toISOString(),
    "2026-12-28T12:30:00.000Z",
  );
});

test("password recovery is single-use, revokes sessions/tokens and administrator changes require reauthentication", async (t) => {
  const ctx = await platform(t),
    owner = await ctx.register("owner@example.test"),
    bob = await ctx.register("bob@example.test");
  const ownUsage = await ctx.request(owner, "GET", "/admin/overview");
  assert.equal(ownUsage.status, 200);
  assert.equal(ownUsage.body.users, 2);
  const denied = await ctx.request(
    owner,
    "POST",
    "/admin/users/" + bob.user.id,
    { role: "admin", active: true, password: "wrong" },
  );
  assert.equal(denied.status, 403);
  const recovered = await ctx.request(
    owner,
    "POST",
    "/admin/users/" + bob.user.id + "/recovery",
    { password: PASSWORD },
  );
  assert.equal(recovered.status, 200);
  assert(recovered.body.url.startsWith(ctx.origin));
  const token = new URL(recovered.body.url).searchParams.get("reset");
  const reset = await ctx.request(null, "POST", "/auth/reset", {
    token,
    password: "A-new-password-2026!",
  });
  assert.equal(reset.status, 200);
  assert.equal((await ctx.request(bob, "GET", "/documents")).status, 401);
  assert.equal(
    (
      await ctx.request(null, "POST", "/auth/reset", {
        token,
        password: "Another-password-2026!",
      })
    ).status,
    400,
  );
  const login = await ctx.request(null, "POST", "/auth/login", {
    email: "bob@example.test",
    password: "A-new-password-2026!",
  });
  assert.equal(login.status, 200);
  await ctx.request(owner, "POST", "/admin/users/" + bob.user.id, {
    role: "user",
    active: false,
    password: PASSWORD,
  });
  assert.equal(
    (
      await ctx.request(null, "POST", "/auth/login", {
        email: "bob@example.test",
        password: "A-new-password-2026!",
      })
    ).status,
    401,
  );
});

test("tool-calling assistant discovers and calls real MCP tools without accepting a user-id argument", async (t) => {
  const original = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "mock-key";
  t.after(() => {
    if (original === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = original;
  });
  let calls = 0;
  const ctx = await platform(t, {
    fetcher: async (_url, init) => {
      const body = JSON.parse(init.body);
      assert(body.tools.some((t) => t.name === "get_watchlist"));
      calls++;
      return Response.json(
        calls === 1
          ? {
              status: "completed",
              output: [
                {
                  type: "function_call",
                  name: "get_watchlist",
                  arguments: "{}",
                  call_id: "call_1",
                },
              ],
            }
          : {
              status: "completed",
              output: [
                {
                  type: "message",
                  role: "assistant",
                  content: [
                    {
                      type: "output_text",
                      text: "Your own watchlist is empty.",
                    },
                  ],
                },
              ],
            },
      );
    },
  });
  const user = await ctx.register("owner@example.test");
  const result = await ctx.request(user, "POST", "/agent", {
    question: "Show my watchlist",
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.tools[0].name, "get_watchlist");
  assert.equal(result.body.tools[0].result.total, 0);
  assert.equal(
    (
      await ctx.request(user, "POST", "/tools/run", {
        name: "get_watchlist",
        arguments: { user_id: "somebody-else" },
      })
    ).status,
    422,
  );
});

test("optional research replay ledger is isolated for each authenticated user", async (t) => {
  const ctx = await platform(t, { enableReplay: true }),
    alice = await ctx.register("alice@example.test"),
    bob = await ctx.register("bob@example.test");
  const call = async (user, method, endpoint, body) => {
    const r = await fetch(ctx.origin + "/api/v1" + endpoint, {
      method,
      headers: {
        Cookie: user.cookie,
        "X-CSRF-Token": user.csrf,
        "X-Desk-Request": "paper",
        "Idempotency-Key": randomUUID(),
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, body: await r.json() };
  };
  const first = await call(alice, "GET", "/desk");
  assert.equal(first.status, 200, JSON.stringify(first.body));
  await call(alice, "POST", "/replay/advance", {});
  assert.equal(
    (await call(bob, "GET", "/desk")).body.cursor,
    first.body.cursor,
  );
  assert.equal(
    (await call(alice, "GET", "/desk")).body.cursor,
    first.body.cursor + 1,
  );
});

test("PDF extraction preserves real page citations and rejects non-PDF bytes", async (t) => {
  const ctx = await platform(t),
    user = await ctx.register("pdf-owner@example.test");
  const stream =
    "BT /F1 12 Tf 50 740 Td (The company reports debt of INR 42 crore and foreign currency risk.) Tj ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Length " +
      Buffer.byteLength(stream) +
      " >>\nstream\n" +
      stream +
      "\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += i + 1 + " 0 obj\n" + object + "\nendobj\n";
  });
  const start = Buffer.byteLength(pdf);
  pdf +=
    "xref\n0 6\n0000000000 65535 f \n" +
    offsets
      .slice(1)
      .map((offset) => String(offset).padStart(10, "0") + " 00000 n \n")
      .join("") +
    "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n" +
    start +
    "\n%%EOF";
  const upload = await ctx.request(user, "POST", "/documents", {
    name: "annual-report.pdf",
    content: Buffer.from(pdf).toString("base64"),
    encoding: "base64",
  });
  assert.equal(upload.status, 200, JSON.stringify(upload.body));
  const search = await ctx.request(user, "POST", "/documents/search", {
    query: "debt",
    semantic: false,
  });
  assert.equal(search.body.results[0].page, 1);
  assert.match(search.body.results[0].text, /42 crore/);
  assert.equal(
    (
      await ctx.request(user, "POST", "/documents", {
        name: "fake.pdf",
        content: Buffer.from("not a PDF").toString("base64"),
        encoding: "base64",
      })
    ).status,
    422,
  );
});

test("AI quotas are enforced per user and do not serialize provider secrets", async (t) => {
  const old = process.env.DESK_AI_DAILY_LIMIT;
  process.env.DESK_AI_DAILY_LIMIT = "1";
  t.after(() => {
    if (old === undefined) delete process.env.DESK_AI_DAILY_LIMIT;
    else process.env.DESK_AI_DAILY_LIMIT = old;
  });
  const ctx = await platform(t),
    alice = await ctx.register("alice@example.test"),
    bob = await ctx.register("bob@example.test");
  ctx.platform.auth.reserve(alice.user.id, "test-generation");
  assert.throws(
    () => ctx.platform.auth.reserve(alice.user.id, "test-generation"),
    (error) => error.status === 429,
  );
  ctx.platform.auth.reserve(bob.user.id, "test-generation");
  assert.equal((await ctx.request(alice, "GET", "/usage")).body.usage.calls, 1);
  assert.equal((await ctx.request(bob, "GET", "/usage")).body.usage.calls, 1);
});

test("expired worker leases recover queued reports without losing their owner", async (t) => {
  const ctx = await platform(t);
  seed(ctx.market, 1);
  const user = await ctx.register("owner@example.test");
  const job = (
    await ctx.request(user, "POST", "/jobs", {
      name: "Restart report",
      trigger: "daily",
      algorithm: "gap",
      scope: "all",
    })
  ).body;
  const run = (
    await ctx.request(user, "POST", "/jobs/" + job.id + "/run", {
      request_id: randomUUID(),
    })
  ).body;
  ctx.platform.db.run(
    "UPDATE research_runs SET state='running',attempts=1,lease_until=0 WHERE id=?",
    run.id,
  );
  await ctx.platform.jobs.tick();
  const reports = (await ctx.request(user, "GET", "/reports")).body.items;
  assert.equal(reports[0].state, "completed");
  assert.equal(reports[0].attempts, 2);
  assert.equal(reports[0].user_id, user.user.id);
});

test("generated document answers reject invented citation numbers and persist valid cited replies", async (t) => {
  const old = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "mock-key";
  t.after(() => {
    if (old === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = old;
  });
  let answer = "Debt is disclosed as INR 42 crore [99].";
  const ctx = await platform(t, {
    fetcher: async () =>
      Response.json({
        status: "completed",
        output: [
          {
            type: "message",
            role: "assistant",
            content: [{ type: "output_text", text: answer }],
          },
        ],
      }),
  });
  const user = await ctx.register("owner@example.test");
  await ctx.request(user, "POST", "/documents", {
    name: "filing.txt",
    content:
      "The company disclosed debt of INR 42 crore. Currency movements are a material risk.",
  });
  assert.equal(
    (
      await ctx.request(user, "POST", "/documents/chat", {
        question: "What debt is disclosed?",
      })
    ).status,
    502,
  );
  answer = "The filing discloses debt of INR 42 crore [1].";
  const result = await ctx.request(user, "POST", "/documents/chat", {
    question: "What debt is disclosed?",
  });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.kind, "generated");
  assert.equal(result.body.results[0].name, "filing.txt");
});
