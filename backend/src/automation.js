import { z } from "zod";
import Decimal from "decimal.js";
import { BY_KEY } from "./indicators.js";
import { HttpError, requireThat, fetchJSON } from "./http.js";
import { isoNow, istDay } from "./config.js";

const Money = z.number().int().positive().max(100000000000);
const Level = z.strictObject({
  drop_bps: z.number().int().min(0).max(9999),
  quantity: z.number().int().positive().max(1000000),
});
const Slot = z
  .strictObject({
    isin: z
      .string()
      .regex(/^INE[A-Z0-9]{9}$/)
      .nullable()
      .default(null),
    base: Money.nullable().default(null),
    levels: z.array(Level).min(1).max(10),
    stop_bps: z.number().int().positive().max(9999),
    target_bps: z.number().int().positive().max(100000),
  })
  .refine(
    (s) =>
      s.levels.every(
        (level, i) => !i || level.drop_bps > s.levels[i - 1].drop_bps,
      ),
    "Each next level must have a larger drop from the base.",
  );
export const Plan = z
  .strictObject({
    funds: z.enum(["paper", "groww", "upstox"]),
    funds_account_id: z
      .number()
      .int()
      .positive()
      .max(Number.MAX_SAFE_INTEGER)
      .nullable()
      .default(null),
    paper_cash: Money.nullable().default(null),
    daily_limit: Money,
    reserve: z.number().int().min(0).max(100000000000),
    algorithm: z.string(),
    minimum: Money.nullable().default(null),
    maximum: Money.nullable().default(null),
    slots: z.array(Slot).min(1).max(5),
  })
  .superRefine((p, ctx) => {
    const issue = (message) => ctx.addIssue({ code: "custom", message });
    if (p.funds === "paper" && p.paper_cash === null)
      issue("Enter a paper cash balance.");
    if (p.funds === "paper" && p.funds_account_id !== null)
      issue("Choose one balance source.");
    if (p.algorithm !== "best" && !BY_KEY[p.algorithm])
      issue("Choose an algorithm from the library.");
    if (p.minimum !== null && p.maximum !== null && p.minimum > p.maximum)
      issue("Minimum scan price exceeds maximum scan price.");
    const picks = p.slots.map((s) => s.isin).filter(Boolean);
    if (picks.length !== new Set(picks).size)
      issue("Choose each stock once and add its levels inside the same slot.");
  });
export const Revision = z.strictObject({ revision: z.number().int().min(0) });
export const SavePlan = z.strictObject({
  revision: z.number().int().min(0),
  plan: Plan,
});
const safeInteger = (n) => {
  const value = new Decimal(n).toNumber();
  requireThat(
    Number.isSafeInteger(value),
    422,
    "This allocation exceeds exact monetary precision. Reduce price or quantity.",
  );
  return value;
};

export class Automation {
  constructor(market) {
    this.market = market;
    this.db = market.store;
    this.tokens = new Map();
    this.accountTokens = new Map();
    this.busy = false;
    this.pending = Promise.resolve();
  }
  tokenFor(broker) {
    return (
      this.tokens.get(broker) ||
      process.env[broker.toUpperCase() + "_ACCESS_TOKEN"]
    );
  }
  async cash(broker, supplied = null) {
    requireThat(
      ["groww", "upstox"].includes(broker),
      422,
      "Choose Groww or Upstox.",
    );
    const token = supplied || this.tokenFor(broker);
    requireThat(
      token,
      409,
      `Connect your ${broker} session in Automation setup.`,
    );
    requireThat(
      typeof token === "string" && /^[\x21-\x7e]{1,8192}$/.test(token),
      422,
      "Enter a valid broker access token.",
    );
    const groww = broker === "groww";
    const url = groww
      ? "https://api.groww.in/v1/margins/detail/user"
      : "https://api.upstox.com/v3/user/get-funds-and-margin";
    try {
      const data = await fetchJSON(url, {
        timeout: 8000,
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/json",
          ...(groww ? { "X-API-VERSION": "1.0" } : { "Api-Version": "3.0" }),
        },
      });
      requireThat(
        String(data.status).toLowerCase() === "success",
        502,
        "Invalid broker response.",
      );
      const available = groww
        ? Decimal.min(
            new Decimal(data.payload.clear_cash),
            new Decimal(
              data.payload.equity_margin_details.cnc_balance_available,
            ),
          )
        : new Decimal(
            data.data.available_to_trade.cash_available_to_trade.total,
          );
      requireThat(available.isFinite(), 502, "Invalid broker cash.");
      return safeInteger(Decimal.max(0, available.times(100).trunc()));
    } catch (error) {
      if (/HTTP (401|403)\./.test(error.message))
        throw new HttpError(
          403,
          "The broker rejected this session. Obtain a fresh access token.",
        );
      throw new HttpError(
        502,
        "Could not verify available cash with the broker. Retry the balance check.",
      );
    }
  }
  async balance(broker, token) {
    const cash = await this.cash(broker, token);
    if (token) this.tokens.set(broker, token);
    return { cash, checked: isoNow() };
  }
  checkAccount(id, expected = null) {
    const account = this.db.get(
      "SELECT provider FROM broker_profiles WHERE id=?",
      id,
    );
    requireThat(
      account &&
        ["groww", "upstox"].includes(account.provider) &&
        (!expected || account.provider === expected),
      409,
      "Choose a saved broker account that supports balance checks.",
    );
    return account.provider;
  }
  async accountBalance(id, supplied) {
    const provider = this.checkAccount(id),
      token = supplied || this.accountTokens.get(id);
    requireThat(
      token,
      409,
      "Enter this account’s broker-issued access token in My setup.",
    );
    const cash = await this.cash(provider, token);
    this.checkAccount(id, provider);
    if (supplied) this.accountTokens.set(id, token);
    return { cash, checked: isoNow() };
  }
  snapshot() {
    const row = this.db.get("SELECT * FROM automation_setup WHERE id=1");
    return {
      revision: row.revision,
      plan: row.plan ? JSON.parse(row.plan) : null,
      monitoring: !!row.monitoring,
      checked: row.checked,
      issue: row.issue,
      report: row.report ? JSON.parse(row.report) : null,
      sessions: {
        groww: !!this.tokenFor("groww"),
        upstox: !!this.tokenFor("upstox"),
      },
    };
  }
  save({ revision, plan }) {
    this.db.transaction(() => {
      if (plan.funds_account_id)
        this.checkAccount(plan.funds_account_id, plan.funds);
      for (const slot of plan.slots)
        if (slot.isin) this.market.stock(slot.isin);
      requireThat(
        this.db.run(
          `UPDATE automation_setup SET plan=?,revision=revision+1,monitoring=0,checked=NULL,check_key=NULL,report=NULL,issue=NULL
        WHERE id=1 AND revision=?`,
          JSON.stringify(plan),
          revision,
        ).changes,
        409,
        "The setup changed in another tab. Reload before saving.",
      );
    });
    return this.snapshot();
  }
  async evaluate(plan) {
    const cash = plan.funds_account_id
      ? (await this.accountBalance(plan.funds_account_id)).cash
      : plan.funds === "paper"
        ? plan.paper_cash
        : await this.cash(plan.funds);
    const budget = Math.min(plan.daily_limit, Math.max(0, cash - plan.reserve));
    let remaining = budget;
    const fixed = new Set(plan.slots.map((s) => s.isin).filter(Boolean));
    const chosen = Object.fromEntries(
      [...fixed].map((isin) => [isin, this.market.stock(isin)]),
    );
    const day = this.market.status().as_of;
    let ranked = [];
    if (plan.slots.some((s) => !s.isin)) {
      const scan = this.market.scan({
        algorithm: plan.algorithm,
        minimum: plan.minimum === null ? null : plan.minimum / 100,
        maximum: plan.maximum === null ? null : plan.maximum / 100,
      });
      requireThat(
        scan.as_of === day,
        503,
        "The market data changed during this check. Retry.",
      );
      ranked = scan.results
        .map((r) => r.stock)
        .filter((s) => !fixed.has(s.isin));
    }
    const slots = plan.slots.map((slot, index) => {
      const stock = slot.isin ? chosen[slot.isin] : ranked.shift(),
        base = slot.base || stock?.close || null;
      const result = {
        slot: index + 1,
        symbol: stock?.symbol || null,
        base,
        isin: stock?.isin || null,
        levels: [],
        issue: null,
      };
      if (!stock || !base) {
        result.issue = !stock
          ? "No eligible stock for this slot."
          : "No closing price. Enter a base price.";
        return result;
      }
      let cumulative = new Decimal(0),
        quantity = 0,
        blocked = false;
      for (const [i, level] of slot.levels.entries()) {
        const price = safeInteger(
          new Decimal(base)
            .times(10000 - level.drop_bps)
            .div(10000)
            .floor(),
        );
        const cost = safeInteger(new Decimal(price).times(level.quantity));
        cumulative = cumulative.plus(cost);
        quantity += level.quantity;
        let status;
        if (!price) {
          status = "Below one paisa";
          blocked = true;
        } else if (blocked) status = "Prior level blocked";
        else if (cost > remaining) {
          status = "Exceeds budget";
          blocked = true;
        } else {
          remaining -= cost;
          status = i === 0 ? "First level" : "After prior fill";
        }
        result.levels.push({
          price,
          quantity: level.quantity,
          cost,
          status,
          stop: safeInteger(
            cumulative
              .times(10000 - slot.stop_bps)
              .div(quantity * 10000)
              .floor(),
          ),
          target: safeInteger(
            cumulative
              .times(10000 + slot.target_bps)
              .div(quantity * 10000)
              .ceil(),
          ),
        });
      }
      return result;
    });
    return {
      session: day,
      cash,
      budget,
      allocated: budget - remaining,
      remaining,
      slots,
    };
  }
  async run({ revision = null, scheduled = false, enable = false } = {}) {
    if (this.busy && scheduled) return;
    requireThat(
      !this.busy,
      409,
      "A plan check is already running. Wait for it to finish.",
    );
    this.busy = true;
    try {
      const row = this.db.get("SELECT * FROM automation_setup WHERE id=1");
      const key = istDay() + "/" + this.market.status().revision;
      if (scheduled) {
        if (
          !row.monitoring ||
          (row.check_key === key &&
            (!row.issue || Date.now() - Date.parse(row.checked) < 15 * 60000))
        )
          return;
      } else
        requireThat(
          revision === row.revision,
          409,
          "Reload the saved setup before running a check.",
        );
      requireThat(row.plan, 409, "Save your setup first.");
      let report = null,
        issue = null;
      try {
        report = await this.evaluate(Plan.parse(JSON.parse(row.plan)));
      } catch (error) {
        if (!(error instanceof HttpError) && !(error instanceof z.ZodError))
          throw error;
        issue =
          error instanceof HttpError
            ? error.detail
            : "The saved plan needs valid inputs. Save it again.";
      }
      const changed = this.db.run(
        `UPDATE automation_setup SET checked=?,check_key=?,issue=?,report=?,monitoring=CASE WHEN ? THEN 1 ELSE monitoring END
        WHERE id=1 AND revision=?`,
        isoNow(),
        key,
        issue,
        report ? JSON.stringify(report) : null,
        Number(enable && !issue),
        row.revision,
      ).changes;
      if (!scheduled)
        requireThat(
          changed,
          409,
          "The setup changed during the check. Reload the saved plan.",
        );
      return scheduled ? null : this.snapshot();
    } finally {
      this.busy = false;
    }
  }
  pause(revision) {
    requireThat(
      !this.busy,
      409,
      "Wait for the current plan check before pausing.",
    );
    requireThat(
      this.db.run(
        "UPDATE automation_setup SET monitoring=0 WHERE id=1 AND revision=?",
        revision,
      ).changes,
      409,
      "Reload the updated setup before pausing.",
    );
    return this.snapshot();
  }
  monitor() {
    this.pending = this.run({ scheduled: true }).catch(() =>
      console.error("Scheduled plan check failed."),
    );
    return this.pending;
  }
}
