import { Decimal } from "decimal.js";
export const D = (x: Decimal.Value = 0) => new Decimal(x);
export const money = (x: Decimal.Value) => D(x).toFixed(2);
export const fixed = (x: Decimal.Value) => D(x).toFixed(4);
export function tick(
  price: Decimal.Value,
  step: Decimal.Value,
  round: Decimal.Rounding = Decimal.ROUND_HALF_UP,
) {
  return fixed(Decimal.max(step, D(price).div(step).toDecimalPlaces(0, round).times(step)));
}
export const defaultFees = {
  brokerage: "10",
  stt: "0.05",
  gst: "18",
  exchange: "0.03",
  sebi: "0.0001",
  stamp: "0.003",
  other: "0",
};
export type Fees = typeof defaultFees;
export function charge(turn: Decimal.Value, side: string, r: Fees, first: boolean) {
  const pct = (x: string) => money(D(turn).times(x).div(100));
  const brokerage = first ? money(r.brokerage) : "0.00",
    exchange = pct(r.exchange),
    sebi = pct(r.sebi),
    other = pct(r.other);
  const gst = money(D(brokerage).plus(exchange).plus(sebi).times(r.gst).div(100));
  const parts = {
    brokerage,
    exchange,
    sebi,
    other,
    gst,
    stt: side === "SELL" ? pct(r.stt) : "0.00",
    stamp: side === "BUY" ? pct(r.stamp) : "0.00",
  };
  return { ...parts, total: money(Object.values(parts).reduce((s, v) => s.plus(v), D())) };
}
