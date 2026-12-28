import express from "express";
import type { BrokerAdapter } from "../trading/brokers.js";
import { ownedRoutes } from "./context.js";
import { registerSessionRoutes } from "./session.js";
import { registerMarketRoutes } from "./market.js";
import { registerOrderRoutes } from "./orders.js";
import { registerWatchlistRoutes } from "./watchlists.js";
import { registerAccountRoutes } from "./account.js";

export function api(broker: BrokerAdapter, notify: (owner: string) => void) {
  const router = express.Router();
  registerSessionRoutes(router);
  const routes = ownedRoutes(router, notify);
  registerMarketRoutes(router, routes, broker);
  registerOrderRoutes(routes, broker);
  registerWatchlistRoutes(routes);
  registerAccountRoutes(router, routes, broker);
  return router;
}
