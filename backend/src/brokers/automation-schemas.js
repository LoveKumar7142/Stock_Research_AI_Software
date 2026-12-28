import { z } from "zod";
import { BY_KEY } from "../market/indicators.js";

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
