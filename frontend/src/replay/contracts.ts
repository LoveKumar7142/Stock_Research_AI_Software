import type { MarketFeed, News } from "../market/api";

export type Profile = {
  min_price: number;
  max_price: number;
  capital: number;
  min_volume: number;
  sector: string;
  horizon: "Intraday" | "Long term";
};
export type Risk = {
  risk_rupees: number;
  daily_loss: number;
  max_positions: number;
  stop_pct: number;
  target_pct: number;
  trailing: boolean;
};
export type Evidence = {
  source: string;
  title: string;
  kind: string;
  url: string | null;
  published: string;
  first_seen: string;
};
export type Scenario = {
  low: number;
  median: number;
  high: number;
  observations: number;
  target_hits: number;
  horizon: string;
  calibration: string;
};
export type Candidate = {
  symbol: string;
  name: string;
  sector: string;
  rank: number;
  price: number;
  score: number;
  momentum: number;
  change: number;
  filing?: {
    source: string;
    period_end: string;
    available: string;
    earnings_growth: number;
    debt_equity: number;
    qualified: boolean;
  } | null;
  relative_volume: number;
  history: number[];
  volume: number;
  status: string;
  reason: string;
  evidence: Evidence[];
  scenario: Scenario | null;
  stop: number;
  target: number;
  quantity: number;
  estimated_cost: number;
  upside: number;
  downside: number;
};
export type Report = {
  id: number;
  cursor: number;
  as_of: string;
  dataset: string;
  model: string;
  profile: Profile;
  risk: Risk;
  screened: number;
  matched: number;
  candidates: Candidate[];
};
export type Order = {
  id: number;
  symbol: string;
  side: string;
  status: string;
  qty: number;
  price: number;
  fee: number;
  reason: string;
  realized: number;
  as_of: string;
  run_id: number;
};
export type Position = {
  symbol: string;
  book: string;
  qty: number;
  mark: number;
  entry: number;
  stop: number;
  target: number;
  pnl: number;
  value: number;
};
export type ProviderPick = {
  symbol: string;
  sector: string;
  score: number;
  price: number;
  momentum: number;
  relative_volume: number;
  bar_end: string;
  articles: News[];
  review?: { verdict: string; flags: string[]; publishers: number };
};
export type SourceReport = {
  as_of: string;
  universe: number;
  matched: number;
  candidates: ProviderPick[];
  excluded: string[];
  news_issue: string | null;
};
export type Outlook = {
  bias: string;
  change: number;
  history: number[];
  advances: number;
  declines: number;
  flat: number;
  universe: number;
  benchmark: string;
  sessions: number;
  bullish: number;
  bearish: number;
  sideways: number;
};
export type Desk = {
  cursor: number;
  last_cursor: number;
  revision: number;
  as_of: string;
  profile: Profile;
  risk: Risk;
  sectors: string[];
  report: Report;
  outlook: Outlook;
  portfolio: {
    cash: number;
    equity: number;
    invested: number;
    total_pnl: number;
    day_pnl: number;
    positions: Position[];
  };
  automation: { enabled: boolean; halted: boolean; seconds: number };
  orders: Order[];
  activity: { id: number; as_of: string; kind: string; detail: string }[];
  performance: { closed: number; realized: number; wins: number };
  provider: {
    configured: boolean;
    report: SourceReport | null;
    stream: MarketFeed;
  };
};
export type Action = (
  path: string,
  body?: unknown,
  method?: string,
  success?: string,
  revision?: number,
) => Promise<boolean>;

export const pages = [
  "Today",
  "Stock Finder",
  "Research",
  "Market Outlook",
  "Portfolio",
  "Automation",
  "Performance",
  "Activity",
  "Data sources",
] as const;
export type Page = (typeof pages)[number];
