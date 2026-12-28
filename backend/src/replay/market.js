// Frozen, explicitly fictional data exported once from the original seeded fixture.
// No Python process, interpreter or random price generator runs in production.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { round, mean } from "../infrastructure/numbers.js";

export const SESSION_BARS = 75,
  FIRST = 24,
  LAST = 70 * 75 - 1,
  HISTORY = 310;
export const DATASET = "fictional-cash-2026-12-v1";
let fixture;
export function data() {
  if (!fixture) {
    fixture = JSON.parse(
      gunzipSync(
        readFileSync(new URL("../data/replay.json.gz", import.meta.url)),
      ),
    );
    fixture.daily = Object.fromEntries(
      Object.entries(fixture.sessions).map(([symbol, sessions]) => [
        symbol,
        sessions.map((bars) => ({
          open: bars[0].open,
          high: Math.max(...bars.map((b) => b.high)),
          low: Math.min(...bars.map((b) => b.low)),
          close: bars.at(-1).close,
          volume: bars.reduce((sum, b) => sum + b.volume, 0),
        })),
      ]),
    );
  }
  return fixture;
}
export function stamp(cursor) {
  const day = Math.floor(cursor / SESSION_BARS),
    slot = cursor % SESSION_BARS;
  const date = data().dates[HISTORY + day];
  const minutes = 9 * 60 + 20 + 5 * slot;
  return `${date}T${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}:00+05:30`;
}
export const percent = (a, b) => round(100 * (a / b - 1), 3);
export function frame(symbol, cursor) {
  const index = HISTORY + Math.floor(cursor / SESSION_BARS),
    slot = cursor % SESSION_BARS;
  return [
    data().sessions[symbol][index].slice(0, slot + 1),
    data().daily[symbol].slice(0, index),
  ];
}
export function barAt(symbol, cursor) {
  return data().sessions[symbol][HISTORY + Math.floor(cursor / SESSION_BARS)][
    cursor % SESSION_BARS
  ];
}
export function outlook(cursor) {
  const symbols = Object.keys(data().sessions),
    changes = [],
    paths = [],
    outcomes = [];
  for (const symbol of symbols) {
    const [bars, prior] = frame(symbol, cursor);
    changes.push(percent(bars.at(-1).close, prior.at(-1).close));
    paths.push(bars.map((b) => percent(b.close, prior.at(-1).close)));
  }
  const advances = changes.filter((c) => c > 0).length,
    declines = changes.filter((c) => c < 0).length;
  const spread = (advances - declines) / changes.length,
    day = Math.floor(cursor / SESSION_BARS),
    slot = cursor % SESSION_BARS;
  if (slot < SESSION_BARS - 1)
    for (let i = HISTORY + day - 60; i < HISTORY + day; i++)
      outcomes.push(
        mean(
          symbols.map((symbol) => {
            const session = data().sessions[symbol][i];
            return percent(session.at(-1).close, session[slot + 1].open);
          }),
        ),
      );
  const bullish = outcomes.filter((v) => v > 0.2).length,
    bearish = outcomes.filter((v) => v < -0.2).length;
  return {
    advances,
    declines,
    flat: changes.length - advances - declines,
    bullish,
    bearish,
    sideways: outcomes.length - bullish - bearish,
    sessions: outcomes.length,
    bias:
      spread > 0.2
        ? "Buying pressure"
        : spread < -0.2
          ? "Selling pressure"
          : "Mixed pressure",
    change: round(mean(changes), 2),
    history: paths[0].map((_, i) => round(mean(paths.map((p) => p[i])), 3)),
    as_of: stamp(cursor),
    universe: symbols.length,
    benchmark: "Equal-weight replay basket",
  };
}
export function evidence(symbol, cursor) {
  const index = data().catalog.findIndex((r) => r[0] === symbol),
    first = Date.parse(stamp(Math.floor(cursor / SESSION_BARS) * SESSION_BARS));
  let stories = [
    [
      "Company update",
      "The company reported a higher order intake in its simulated operating update.",
      "support",
      1,
    ],
    [
      "Sector review",
      "The sector brief flags input-cost pressure that could narrow margins.",
      "caution",
      7,
    ],
  ];
  if (index % 4 === 3)
    stories.push([
      "Exchange disclosure",
      "A material trading suspension is under review in this scenario.",
      "adverse",
      16,
    ]);
  if (index % 5 === 4) stories = [];
  const iso = (value) =>
    new Date(value + 330 * 60000).toISOString().replace(".000Z", "+05:30");
  return stories
    .map(([source, title, kind, delay]) => ({
      source: "Fixture · " + source,
      title,
      kind,
      url: null,
      published: iso(first + delay * 5 * 60000 - 3 * 60000),
      first_seen: iso(first + delay * 5 * 60000),
    }))
    .filter((item) => Date.parse(item.first_seen) <= Date.parse(stamp(cursor)));
}
export function financials(symbol, cursor) {
  const index = data().catalog.findIndex((r) => r[0] === symbol),
    current = HISTORY + Math.floor(cursor / SESSION_BARS),
    end = Math.floor((current - 10) / 63) * 63,
    quarter = Math.floor(end / 63);
  const earnings_growth = round(
      6 + 12 * Math.sin(index * 0.9 + quarter * 0.35),
      1,
    ),
    debt_equity = round(0.35 + (index % 5) * 0.32, 2);
  return {
    source: "Fixture · quarterly filing",
    period_end: data().dates[end],
    available: data().dates[end + 10],
    earnings_growth,
    debt_equity,
    qualified: earnings_growth > 0 && debt_equity < 1.5,
  };
}
export function features(closes, volumes) {
  const momentum = percent(
      closes.at(-1),
      closes.at(-Math.min(13, closes.length)),
    ),
    gap = percent(closes.at(-1), mean(closes.slice(-20)));
  const recent = volumes.slice(-21, -1),
    relvol =
      volumes.at(-1) / Math.max(1, mean(recent.length ? recent : volumes));
  return [
    round(2 * momentum + gap + 0.4 * Math.log(Math.max(0.01, relvol)), 3),
    momentum,
    round(relvol, 2),
  ];
}
const quantile = (values, p) => {
  const ordered = [...values].sort((a, b) => a - b),
    at = (ordered.length - 1) * p,
    left = Math.floor(at);
  return (
    ordered[left] +
    (ordered[Math.min(left + 1, ordered.length - 1)] - ordered[left]) *
      (at - left)
  );
};
export function scenarios(symbol, cursor, horizon, risk) {
  const sessions = data().sessions[symbol],
    daily = data().daily[symbol],
    slot = cursor % SESSION_BARS,
    cutoff = HISTORY + Math.floor(cursor / SESSION_BARS);
  if (horizon === "Intraday" && slot === SESSION_BARS - 1) return null;
  const paths = [];
  if (horizon === "Intraday")
    for (const session of sessions.slice(cutoff - 60, cutoff))
      paths.push(session.slice(slot + 1));
  else
    for (let end = cutoff; end > 62; end -= 63)
      paths.push(daily.slice(end - 63, end));
  const samples = [];
  let wins = 0;
  for (const path of paths) {
    const ref = path[0].open,
      target = ref * (1 + risk.target_pct / 100),
      stop = ref * (1 - risk.stop_pct / 100);
    samples.push(percent(path.at(-1).close, ref));
    for (const bar of path) {
      if (bar.open <= stop) break;
      if (bar.open >= target) {
        wins++;
        break;
      }
      if (bar.low <= stop) break;
      if (bar.high >= target) {
        wins++;
        break;
      }
    }
  }
  return {
    low: round(quantile(samples, 0.1), 2),
    median: round(quantile(samples, 0.5), 2),
    high: round(quantile(samples, 0.9), 2),
    observations: samples.length,
    target_hits: wins,
    horizon:
      horizon === "Intraday"
        ? "Next bar open to session close"
        : "63 completed sessions",
    calibration: "Unvalidated historical sample",
  };
}
export function buildReport(profile, risk, cursor) {
  const raw = [];
  for (const [symbol, name, sector] of data().catalog) {
    const [bars, days] = frame(symbol, cursor),
      recent = profile.horizon === "Intraday" ? bars : days.slice(-64);
    if (recent.length < 2) continue;
    const mark = bars.at(-1).close,
      volume = bars.reduce((sum, b) => sum + b.volume, 0);
    if (!(
      profile.min_price * 100 <= mark &&
      mark <= Math.min(profile.max_price, profile.capital) * 100 &&
      ["All sectors", sector].includes(profile.sector) &&
      volume >= profile.min_volume
    ))
      continue;
    let [score, momentum, relative_volume] = features(
      recent.map((b) => b.close),
      recent.map((b) => b.volume),
    );
    const filing =
      profile.horizon === "Long term" ? financials(symbol, cursor) : null;
    if (filing)
      score = round(
        score + 0.1 * filing.earnings_growth - 0.5 * filing.debt_equity,
        3,
      );
    raw.push({
      symbol,
      name,
      sector,
      price: mark,
      score,
      filing,
      momentum,
      relative_volume,
      change: percent(mark, days.at(-1).close),
      history: recent.map((b) => b.close),
      volume,
    });
  }
  raw.sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol));
  const candidates = raw.slice(0, 5).map((item, i) => {
    const news = evidence(item.symbol, cursor);
    let status = "Eligible",
      reason =
        "Price momentum is positive and the fixture evidence check passed.";
    if (news.some((e) => e.kind === "adverse")) {
      status = "Rejected";
      reason = "A material adverse disclosure blocks a simulated entry.";
    } else if (!news.length) {
      status = "Wait";
      reason =
        "No dated company or sector evidence is available for this candidate at the scan cutoff.";
    } else if (item.score <= 0 || item.momentum <= 0) {
      status = "Wait";
      reason =
        "The baseline score or recent price momentum is below the entry threshold.";
    } else if (item.filing && !item.filing.qualified) {
      status = "Wait";
      reason =
        "The available quarterly filing fails the growth or leverage screen.";
    } else if (
      profile.horizon === "Intraday" &&
      cursor % SESSION_BARS >= SESSION_BARS - 2
    ) {
      status = "Wait";
      reason = "The remaining replay session is too short for a new entry.";
    } else if (item.filing)
      reason =
        "Daily momentum is positive. The available fictional filing passes the earnings-growth and leverage checks.";
    if (cursor >= LAST - 1) {
      status = "Wait";
      reason = "The replay is ending.";
    }
    const price = item.price,
      stop = Math.max(
        1,
        Math.min(price - 1, round(price * (1 - risk.stop_pct / 100))),
      ),
      target = Math.max(price + 1, round(price * (1 + risk.target_pct / 100)));
    const cost = Math.max(1, Math.ceil((price * 20) / 10000)),
      quantity = Math.min(
        Math.floor((profile.capital * 100) / (price + cost)),
        Math.floor((risk.risk_rupees * 100) / (price - stop + cost)),
      );
    return {
      ...item,
      rank: i + 1,
      status,
      reason,
      evidence: news,
      scenario: scenarios(item.symbol, cursor, profile.horizon, risk),
      stop,
      target,
      quantity,
      estimated_cost: quantity * cost,
      upside: quantity * (target - price - cost),
      downside: quantity * (price - stop + cost),
    };
  });
  return {
    cursor,
    as_of: stamp(cursor),
    dataset: DATASET,
    model:
      profile.horizon === "Intraday"
        ? "momentum-volume-v1"
        : "daily-momentum-quality-v1",
    profile,
    risk,
    screened: data().catalog.length,
    matched: raw.length,
    candidates,
  };
}
