import test from "node:test";
import assert from "node:assert/strict";
import { setup, seed } from "./helpers.js";
import { Plan, SavePlan } from "../src/brokers/automation-schemas.js";

const plan = () =>
  Plan.parse({
    funds: "paper",
    paper_cash: 85000,
    daily_limit: 80000,
    reserve: 6000,
    algorithm: "gap",
    slots: [
      {
        isin: "INE000000005",
        base: 10000,
        stop_bps: 500,
        target_bps: 1000,
        levels: [
          { drop_bps: 0, quantity: 5 },
          { drop_bps: 500, quantity: 3 },
        ],
      },
    ],
  });
test("daily plan matches Python allocation and weighted exits; scheduling skips duplicate checks", async (t) => {
  const { market, automation, request } = await setup(t);
  seed(market, 1);
  const p = plan(),
    saved = automation.save(SavePlan.parse({ revision: 0, plan: p }));
  const result = await automation.run({
      revision: saved.revision,
      enable: true,
    }),
    report = result.report,
    levels = report.slots[0].levels;
  assert.deepEqual(
    [report.budget, report.allocated, report.remaining],
    [79000, 78500, 500],
  );
  assert.deepEqual(
    [levels[1].price, levels[1].quantity, levels[1].status],
    [9500, 3, "After prior fill"],
  );
  assert.deepEqual([levels[1].stop, levels[1].target], [9321, 10794]);
  const evaluate = automation.evaluate;
  automation.evaluate = () => {
    throw new Error("Duplicate check");
  };
  await automation.run({ scheduled: true });
  automation.evaluate = evaluate;
  seed(market, 2);
  await automation.run({ scheduled: true });
  assert.equal(automation.snapshot().report.session, "2024-01-02");
  assert.equal(automation.pause(saved.revision).monitoring, false);
  p.daily_limit = 60000;
  automation.save(SavePlan.parse({ revision: saved.revision, plan: p }));
  assert.equal(
    (await request("POST", "/market/automation/start", { revision: 1 })).status,
    409,
  );
  const limited = (await automation.run({ revision: 2 })).report;
  assert.equal(limited.allocated, 50000);
  assert.equal(limited.slots[0].levels[1].status, "Exceeds budget");
});

test("broker balances stay isolated by account; removal pauses a dependent plan and tokens never serialize", async (t) => {
  const { brokers, automation, market } = await setup(t);
  seed(market, 1);
  const groww = brokers.save({
    name: "Groww one",
    provider: "groww",
    template: "",
    portal: "",
  }).default_id;
  const saved = brokers.save({
    name: "Groww two",
    provider: "groww",
    template: "",
    portal: "",
  });
  const other = saved.profiles.find((p) => p.id !== groww).id;
  const seen = [];
  automation.cash = async (_provider, token) => {
    seen.push(token);
    return token === "first-token" ? 85000 : 20000;
  };
  await automation.accountBalance(groww, "first-token");
  await automation.accountBalance(other, "other-token");
  assert.equal((await automation.accountBalance(groww)).cash, 85000);
  assert.deepEqual(seen, ["first-token", "other-token", "first-token"]);
  assert(!JSON.stringify(brokers.profiles()).includes("first-token"));
  const p = plan();
  p.funds = "groww";
  p.funds_account_id = groww;
  p.paper_cash = null;
  automation.save(SavePlan.parse({ revision: 0, plan: p }));
  await automation.run({ revision: 1, enable: true });
  brokers.remove(groww);
  assert.equal(automation.snapshot().monitoring, false);
  assert.match(automation.snapshot().issue, /removed/);
  assert(!automation.accountTokens.has(groww));
  assert(automation.accountTokens.has(other));
});

test("official balance parser uses exact paise and preserves valid tokens on failures", async (t) => {
  const { automation } = await setup(t);
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  for (const [broker, data] of [
    [
      "groww",
      {
        status: "SUCCESS",
        payload: {
          clear_cash: 100,
          equity_margin_details: { cnc_balance_available: 78.23 },
        },
      },
    ],
    [
      "upstox",
      {
        status: "success",
        data: {
          available_to_trade: { cash_available_to_trade: { total: 78.23 } },
        },
      },
    ],
  ]) {
    globalThis.fetch = async (_url, init) => {
      assert.equal(init.headers.Authorization, "Bearer test-token");
      return Response.json(data);
    };
    assert.equal((await automation.balance(broker, "test-token")).cash, 7823);
    globalThis.fetch = async () => new Response("", { status: 401 });
    await assert.rejects(
      automation.balance(broker, "expired-token"),
      (error) => error.status === 403,
    );
    assert.equal(automation.tokenFor(broker), "test-token");
  }
});

test("rejects duplicate picks, unordered levels, live modes and inexact or invalid monetary inputs", () => {
  const p = plan();
  p.slots.push({ ...p.slots[0] });
  assert(!Plan.safeParse(p).success);
  const q = plan();
  q.slots[0].levels.reverse();
  assert(!Plan.safeParse(q).success);
  assert(!Plan.safeParse({ ...plan(), funds: "live" }).success);
  assert(!Plan.safeParse({ ...plan(), daily_limit: "100" }).success);
});
