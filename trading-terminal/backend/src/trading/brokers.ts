import { EventEmitter } from "node:events";
import { type Tx, type Row } from "../infrastructure/database.js";
import { Fault } from "../infrastructure/errors.js";
import { dayOf } from "../infrastructure/time.js";
import { listed, instrumentSQL } from "../market/simulation.js";
import { account, positions, place, modify, cancel, quote } from "./engine.js";
export const feed = new EventEmitter();
export interface BrokerAdapter {
  authenticate(t: Tx, owner: string): Promise<boolean>;
  validateSession(t: Tx, owner: string): Promise<boolean>;
  search(t: Tx, query: string): Promise<Row[]>;
  quotes(t: Tx): Promise<Row[]>;
  subscribe(cb: (v: Row[]) => void): () => void;
  optionChain(t: Tx, u: string): Promise<Row[]>;
  funds: typeof account;
  margin: typeof quote;
  placeOrder: typeof place;
  modifyOrder: typeof modify;
  cancelOrder: typeof cancel;
  positions: typeof positions;
  orderHistory(t: Tx, owner: string): Promise<Row[]>;
  tradeHistory(t: Tx, owner: string): Promise<Row[]>;
  holdings(t: Tx, owner: string): Promise<Row[]>;
}
export class PaperBrokerAdapter implements BrokerAdapter {
  async authenticate(t: Tx, id: string) {
    return !!(await t.one("SELECT id FROM paper_accounts WHERE id=?", [id]));
  }
  validateSession = this.authenticate;
  async search(t: Tx, q: string) {
    return (await listed(t)).filter((i) =>
      (i.symbol + " " + i.id).toLowerCase().includes(q.toLowerCase()),
    );
  }
  quotes = listed;
  subscribe(cb: (v: Row[]) => void) {
    feed.on("market", cb);
    return () => {
      feed.off("market", cb);
    };
  }
  optionChain(t: Tx, u: string) {
    return t.rows(
      instrumentSQL +
        " WHERE i.underlying=? AND i.kind='OPT' AND e.expiry>=? ORDER BY e.expiry,i.strike,i.opt",
      [u, dayOf(Date.now())],
    );
  }
  funds = account;
  margin = quote;
  placeOrder = place;
  modifyOrder = modify;
  cancelOrder = cancel;
  positions = positions;
  orderHistory(t: Tx, id: string) {
    return t.rows(
      "SELECT o.*,i.symbol,i.lot FROM orders o JOIN instruments i ON i.id=o.instrument WHERE owner=? ORDER BY created DESC,o.id DESC",
      [id],
    );
  }
  tradeHistory(t: Tx, id: string) {
    return t.rows(
      "SELECT t.*,i.symbol,c.breakdown FROM trades t JOIN instruments i ON i.id=t.instrument JOIN trading_charges c ON c.trade_id=t.id WHERE owner=? ORDER BY ts DESC,t.id DESC",
      [id],
    );
  }
  holdings(t: Tx, id: string) {
    return t.rows(
      "SELECT p.*,h.qty,i.symbol,q.price FROM holdings h JOIN positions p ON p.id=h.position_id JOIN instruments i ON i.id=p.instrument JOIN market_quotes q ON q.instrument=i.id WHERE p.owner=?",
      [id],
    );
  }
}
function unsupported(): never {
  throw new Fault(501, "Kotak Neo integration is not configured or verified");
}
export class KotakNeoBrokerAdapter implements BrokerAdapter {
  authenticate = unsupported;
  validateSession = unsupported;
  search = unsupported;
  quotes = unsupported;
  subscribe = unsupported;
  optionChain = unsupported;
  funds = unsupported;
  margin = unsupported;
  placeOrder = unsupported;
  modifyOrder = unsupported;
  cancelOrder = unsupported;
  orderHistory = unsupported;
  tradeHistory = unsupported;
  positions = unsupported;
  holdings = unsupported;
}
export function selectBroker(): BrokerAdapter {
  if (
    (process.env.TRADING_MODE || "paper") !== "paper" ||
    (process.env.LIVE_TRADING_ENABLED || "false") !== "false"
  )
    throw new Error("Only paper trading is enabled in this release");
  switch (process.env.BROKER_PROVIDER || "paper") {
    case "paper":
      return new PaperBrokerAdapter();
    case "kotak":
      return new KotakNeoBrokerAdapter();
    default:
      throw new Error("Unknown provider");
  }
}
