import { readFileSync } from "node:fs";
import { mean } from "../infrastructure/numbers.js";

export const RULES = JSON.parse(
  readFileSync(new URL("../data/algorithms.json", import.meta.url), "utf8"),
);
export const BY_KEY = Object.fromEntries(RULES.map((rule) => [rule.key, rule]));
export const FAMILIES = [...new Set(RULES.map((rule) => rule.family))];
export const WINDOW = 60;
const ratio = (a, b) => (b ? a / b : null);
const change = (a, b) => (b ? 100 * (a / b - 1) : null);
const deviation = (values) => {
  const m = mean(values);
  return Math.sqrt(mean(values.map((v) => (v - m) ** 2)));
};
export function averagePath(values, period, alpha) {
  if (values.length < period) return [];
  const result = [mean(values.slice(0, period))];
  for (const value of values.slice(period))
    result.push(result.at(-1) + alpha * (value - result.at(-1)));
  return result;
}
const oscillator = (positive, negative) =>
  positive + negative ? (100 * positive) / (positive + negative) : 50;
const location = (close, low, high) =>
  high > low ? (100 * (close - low)) / (high - low) : 50;
export function measure(bars) {
  const n = bars.length;
  if (!n) return {};
  const [o, h, l, c, v, p] = [
    "open",
    "high",
    "low",
    "close",
    "volume",
    "previous",
  ].map((k) => bars.map((b) => b[k]));
  const typical = h.map((x, i) => (x + l[i] + c[i]) / 3);
  const diff = c.slice(1).map((x, i) => x - c[i]);
  const values = {
    gap: change(o.at(-1), p.at(-1)),
    "close-strength": location(c.at(-1), l.at(-1), h.at(-1)),
  };
  if (n >= 14)
    values.stochastic = location(
      c.at(-1),
      Math.min(...l.slice(-14)),
      Math.max(...h.slice(-14)),
    );
  if (n >= 15) {
    const gains = averagePath(
      diff.map((x) => Math.max(0, x)),
      14,
      1 / 14,
    );
    const losses = averagePath(
      diff.map((x) => Math.max(0, -x)),
      14,
      1 / 14,
    );
    values.rsi = oscillator(gains.at(-1), losses.at(-1));
    const tr = h
      .slice(1)
      .map((high, i) =>
        Math.max(
          high - l[i + 1],
          Math.abs(high - c[i]),
          Math.abs(l[i + 1] - c[i]),
        ),
      );
    values.atr = (100 * averagePath(tr, 14, 1 / 14).at(-1)) / c.at(-1);
    let ups = 0,
      downs = 0;
    for (let i = n - 14; i < n; i++) {
      if (typical[i] > typical[i - 1]) ups += typical[i] * v[i];
      if (typical[i] < typical[i - 1]) downs += typical[i] * v[i];
    }
    values.mfi = oscillator(ups, downs);
  }
  if (n >= 20) {
    const recent = c.slice(-20),
      tp = typical.slice(-20),
      mt = mean(tp);
    values.reversion = ratio(mean(recent) - c.at(-1), deviation(recent));
    values.cci = ratio(
      tp.at(-1) - mt,
      0.015 * mean(tp.map((x) => Math.abs(x - mt))),
    );
    const flows = bars
      .slice(-20)
      .map((b) =>
        b.high > b.low
          ? ((2 * (b.close - b.low)) / (b.high - b.low) - 1) * b.volume
          : 0,
      );
    values.cmf = ratio(
      flows.reduce((a, b) => a + b, 0),
      v.slice(-20).reduce((a, b) => a + b, 0),
    );
    values["log-slope"] =
      100 *
      Math.expm1(
        recent.reduce((sum, x, i) => sum + (i - 9.5) * Math.log(x), 0) / 665,
      );
  }
  if (n >= 21) {
    values.roc = change(c.at(-1), c.at(-21));
    values.efficiency = ratio(
      c.at(-1) - c.at(-21),
      diff.slice(-20).reduce((sum, x) => sum + Math.abs(x), 0),
    );
    values.donchian = change(c.at(-1), Math.max(...h.slice(-21, -1)));
    values.rvol = ratio(v.at(-1), mean(v.slice(-21, -1)));
    values.obv = ratio(
      100 *
        diff
          .slice(-20)
          .reduce((sum, d, i) => sum + Math.sign(d) * v[n - 20 + i], 0),
      v.slice(-20).reduce((a, b) => a + b, 0),
    );
    values.downside = Math.sqrt(
      mean(
        diff
          .slice(-20)
          .map((d, i) => Math.min(0, (100 * d) / c[n - 21 + i]) ** 2),
      ),
    );
  }
  if (n >= 26) {
    let top = 0,
      bottom = 0;
    for (let i = 0; i < 26; i++) {
      if (h[n - 26 + i] >= h[n - 26 + top]) top = i;
      if (l[n - 26 + i] <= l[n - 26 + bottom]) bottom = i;
    }
    values.aroon = 4 * (top - bottom);
  }
  if (n >= 34) {
    const slow = averagePath(c, 26, 2 / 27),
      fast = averagePath(c, 12, 2 / 13).slice(-slow.length);
    const macd = slow.map((x, i) => fast[i] - x);
    values.macd =
      (100 * (macd.at(-1) - averagePath(macd, 9, 0.2).at(-1))) / c.at(-1);
  }
  if (n >= 50) {
    values["sma-distance"] = change(c.at(-1), mean(c.slice(-50)));
    values["ema-spread"] = change(
      averagePath(c, 20, 2 / 21).at(-1),
      averagePath(c, 50, 2 / 51).at(-1),
    );
  }
  return Object.fromEntries(
    Object.entries(values).filter(([, v]) => v !== null && Number.isFinite(v)),
  );
}

export function percentiles(values) {
  const ordered = Object.keys(values).sort((a, b) => values[a] - values[b]);
  const n = ordered.length,
    result = {};
  for (let i = 0; i < n;) {
    let end = i + 1;
    while (end < n && values[ordered[end]] === values[ordered[i]]) end++;
    const rank = n === 1 ? 50 : (100 * (i + end - 1)) / (2 * (n - 1));
    for (const key of ordered.slice(i, end)) result[key] = rank;
    i = end;
  }
  return result;
}
