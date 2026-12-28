import test from "node:test";
import assert from "node:assert/strict";
import { setup, seed } from "./helpers.js";
import { ResearchRequest, FinderPlan, tradeSummary } from "../src/ai/research.js";

function env(t, values) {
  const previous = Object.fromEntries(
    Object.keys(values).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, values);
  t.after(() => {
    for (const [key, value] of Object.entries(previous))
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
  });
}
test("AI missing credentials returns an explicit configuration error and no invented answer", async (t) => {
  env(t, { OPENAI_API_KEY: "" });
  const { request } = await setup(t);
  assert.equal(
    (await request("GET", "/market/ai/status")).body.configured,
    false,
  );
  const result = await request("POST", "/market/ai/research", {
    mode: "briefing",
  });
  assert.equal(result.status, 503);
  assert.match(result.body.detail, /backend\/.env/);
});
test("Responses API payload keeps keys server-side, disables storage and returns grounded stock evidence", async (t) => {
  env(t, { OPENAI_API_KEY: "test-secret", DESK_AI_MODEL: "test-model" });
  const calls = [];
  const fetcher = async (url, init) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    assert.equal(init.headers.Authorization, "Bearer test-secret");
    const payload = JSON.parse(init.body);
    calls.push(payload);
    return Response.json({
      status: "completed",
      output: [
        {
          type: "message",
          role: "assistant",
          content: [{ type: "output_text", text: "Evidence answer" }],
        },
      ],
    });
  };
  const { request, market } = await setup(t, { fetcher });
  seed(market, 1);
  const result = await request("POST", "/market/ai/research", {
    mode: "explain",
    isins: ["INE000000005"],
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.answer, "Evidence answer");
  assert.equal(calls[0].store, false);
  assert.equal(calls[0].model, "test-model");
  assert.equal(calls[0].max_output_tokens, 2400);
  const evidence = result.body.evidence.stocks[0];
  assert.equal(evidence.available_indicators.length, 20);
  assert.equal(evidence.continuous_sessions, 1);
  assert(!JSON.stringify(result.body).includes("test-secret"));
});
test("finder validates AI filters and applies exact deterministic multi-indicator ranking", async (t) => {
  env(t, { OPENAI_API_KEY: "test-secret" });
  const { market, ai } = await setup(t);
  seed(market, 51);
  const plan = FinderPlan.parse({
    algorithms: ["roc", "atr"],
    maximum: 250,
    unsupported: ["PE ratios"],
  });
  const { ranks } = market.analysis();
  for (const row of ai.finder(plan).results) {
    assert(row.stock.close <= 25000);
    assert.equal(
      row.score,
      (ranks.roc[row.stock.isin] + ranks.atr[row.stock.isin]) / 2,
    );
  }
  const answers = [JSON.stringify(plan), "Summary"];
  ai.complete = async () => answers.shift();
  const result = await ai.research(
    ResearchRequest.parse({
      mode: "finder",
      question: "Low volatility aur momentum below 250",
    }),
  );
  assert.equal(result.answer, "Summary");
  assert.deepEqual(result.evidence.plan.unsupported, ["PE ratios"]);
  ai.complete = async () => '{"algorithms":["invented"]}';
  await assert.rejects(
    ai.research(ResearchRequest.parse({ mode: "finder" })),
    (error) => error.status === 502,
  );
});
test("all task contexts preserve source provenance, limits, and missing information", async (t) => {
  env(t, { OPENAI_API_KEY: "test-secret", UPSTOX_MARKET_TOKEN: "" });
  const { market, ai } = await setup(t);
  seed(market, 1);
  market.watch("INE000000005", true);
  ai.complete = async (_instructions, text) => {
    assert(!text.includes("test-secret"));
    return "Grounded answer";
  };
  const compare = await ai.research(
    ResearchRequest.parse({
      mode: "compare",
      isins: ["INE000000005", "INE000000006"],
    }),
  );
  assert.equal(compare.evidence.stocks.length, 2);
  const brief = await ai.research(ResearchRequest.parse({ mode: "briefing" }));
  assert.equal(brief.evidence.watchlist.total, 1);
  const news = await ai.research(
    ResearchRequest.parse({
      mode: "news",
      document: "Revenue grew from 10 to 12.",
      document_name: "results.txt",
    }),
  );
  assert.equal(news.evidence.owner_document.verified, false);
  assert.equal(news.evidence.owner_document.name, "results.txt");
  const coach = await ai.research(
    ResearchRequest.parse({
      mode: "coach",
      document: "id,side,qty,price,realized,charges,ts\n1,BUY,2,100,0,1,123",
    }),
  );
  assert.equal(
    coach.evidence.paper_trades.totals.realized_less_all_exported_charges_inr,
    "-1",
  );
  await assert.rejects(
    ai.research(
      ResearchRequest.parse({ mode: "news", isins: ["INE000000005"] }),
    ),
    (error) => error.status === 503,
  );
  assert.throws(() => tradeSummary("bad,csv\n1,2"));
  for (const body of [
    { mode: "explain" },
    { mode: "compare", isins: ["same", "same"] },
    { mode: "coach" },
    { mode: "news", document: "x".repeat(60001) },
  ])
    assert(!ResearchRequest.safeParse(body).success);
});
test("provider errors and incomplete output are sanitized; simultaneous requests are bounded", async (t) => {
  env(t, { OPENAI_API_KEY: "test-secret" });
  const { ai } = await setup(t, {
    fetcher: async () =>
      new Response("private provider detail", { status: 401 }),
  });
  await assert.rejects(
    ai.complete("rules", "question"),
    (error) => error.status === 502 && !error.detail.includes("private"),
  );
  ai.fetcher = async () => Response.json({ status: "incomplete", output: [] });
  await assert.rejects(
    ai.complete("rules", "question"),
    (error) => error.status === 502,
  );
  ai.active = 2;
  await assert.rejects(
    ai.research(ResearchRequest.parse({ mode: "briefing" })),
    (error) => error.status === 429,
  );
});
