import type { BrokerAdapter } from "../trading/brokers.js";
import { insist } from "../infrastructure/errors.js";
import { ticket, ownOrder, active, changeReserve } from "../trading/engine.js";
import { D } from "../trading/money.js";
import { param, type OwnedRoutes } from "./context.js";

export function registerOrderRoutes({ get, write }: OwnedRoutes, broker: BrokerAdapter) {
  get("/orders", (t, id) => broker.orderHistory(t, id));
  get("/trades", (t, id) => broker.tradeHistory(t, id));
  get("/positions", (t, id) => broker.positions(t, id));
  get("/holdings", (t, id) => broker.holdings(t, id));
  get("/orders/:id", async (t, id, req) => {
    const o = await ownOrder(t, id, param(req, "id"));
    return {
      order: o,
      events: await t.rows("SELECT * FROM order_events WHERE order_id=? ORDER BY ts,id", [o.id]),
      trades: await t.rows("SELECT * FROM trades WHERE order_id=? ORDER BY ts", [o.id]),
    };
  });
  write("post", "/quote", (t, id, req) => broker.margin(t, id, ticket.parse(req.body)));
  write("post", "/orders/:id/quote", async (t, id, req) => {
    const o = await ownOrder(t, id, param(req, "id"));
    const b = ticket.parse(req.body);
    insist(
      o.instrument === b.instrument && o.side === b.side && o.product === b.product,
      "Order identity changed",
    );
    const i = (await t.one("SELECT lot FROM instruments WHERE id=?", [o.instrument]))!;
    const rest = b.lots - o.filled / i.lot;
    insist(rest > 0, "Lots must exceed fills");
    await changeReserve(t, id, D(o.reserved).neg());
    const q = await broker.margin(t, id, { ...b, lots: rest }, o.id);
    await changeReserve(t, id, o.reserved);
    return q;
  });
  write("post", "/orders", (t, id, req) => broker.placeOrder(t, id, ticket.parse(req.body)), true);
  write(
    "put",
    "/orders/:id",
    (t, id, req) => broker.modifyOrder(t, id, param(req, "id"), ticket.parse(req.body)),
    true,
  );
  write("delete", "/orders/:id", (t, id, req) => broker.cancelOrder(t, id, param(req, "id")), true);
  write(
    "post",
    "/exit-all",
    async (t, id, req) => {
      insist(req.body.confirm === "EXIT ALL", "Confirm exit all");
      const open = await t.rows("SELECT * FROM orders WHERE owner=? AND status IN " + active, [id]);
      for (const o of open) await broker.cancelOrder(t, id, o.id, "Exit all requested");
      const result = [];
      for (const p of await broker.positions(t, id))
        if (p.qty) {
          const out = await broker.placeOrder(t, id, {
            instrument: p.instrument,
            side: "SELL",
            product: p.product,
            type: "Market",
            lots: p.qty / p.lot,
            limit: null,
            trigger: null,
          });
          insist(out.status !== "Rejected", out.reason);
          result.push(out);
        }
      return result;
    },
    true,
  );
}
