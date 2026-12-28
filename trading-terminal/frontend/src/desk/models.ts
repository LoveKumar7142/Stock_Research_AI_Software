export type Row = Record<string, any>;
export type Instrument = {
  id: string;
  symbol: string;
  venue: string;
  kind: string;
  underlying: string;
  expiry: string | null;
  strike: string | null;
  opt: string | null;
  lot: number;
  tick: string;
  price: string;
  bid: string;
  ask: string;
  prev: string;
  oi: number;
  volume: number;
  ts: number;
};
export type Session = { owner: string; login: string; csrf: string; expires: number };

export type TicketInit = {
  i: Instrument;
  side: "BUY" | "SELL";
  product?: string;
  order?: Row;
  lots?: number;
};
