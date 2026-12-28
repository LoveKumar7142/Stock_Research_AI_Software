import { z } from "zod";
import { id } from "./router.js";
import { Account, BrokerDraft } from "../brokers/schemas.js";
import { stockPage } from "../brokers/stock-links.js";

export function registerBrokers(add, { market, brokers }) {
  const prefix = "/api/v1/market";
  add("get", prefix + "/broker-directory", () => brokers.catalog());
  add("get", prefix + "/brokers", () => brokers.profiles());
  add("post", prefix + "/brokers", (_, b) => brokers.save(b), Account);
  add(
    "put",
    prefix + "/brokers/default",
    (_, b) => brokers.select(b.id),
    z.strictObject({
      id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
    }),
  );
  add(
    "put",
    prefix + "/brokers/:account_id",
    (req, b) => brokers.save(b, id(req.params.account_id)),
    Account,
  );
  add("delete", prefix + "/brokers/:account_id", (req) =>
    brokers.remove(id(req.params.account_id)),
  );
  add("get", prefix + "/stocks/:isin/brokers", (req) =>
    brokers.profiles(market.stock(req.params.isin)),
  );
  add(
    "put",
    prefix + "/stocks/:isin/brokers/:account_id/link",
    (req, b) =>
      brokers.saveLink(req.params.isin, id(req.params.account_id), b.url),
    z.strictObject({ url: z.string().trim().max(2000) }),
  );
  add("get", prefix + "/stocks/:isin/brokers/:account_id/destination", (req) =>
    brokers.destination(req.params.isin, id(req.params.account_id)),
  );
  add("get", prefix + "/stocks/:isin/groww-link", async (req) => ({
    url: await brokers.groww(market.stock(req.params.isin)),
  }));
  add("get", prefix + "/stocks/:isin/broker-settings", (req) =>
    brokers.settings(market.stock(req.params.isin)),
  );
  add(
    "put",
    prefix + "/stocks/:isin/broker-settings",
    (req, b) => brokers.legacySave(market.stock(req.params.isin), b),
    BrokerDraft,
  );
  add(
    "post",
    prefix + "/stocks/:isin/broker-preview",
    async (req, b) => {
      const stock = market.stock(req.params.isin);
      if (b.profile_id === "groww") return { url: await brokers.groww(stock) };
      const templateURL = stockPage(b.template, stock, true);
      return { url: stockPage(b.stock_url, stock) || templateURL };
    },
    BrokerDraft,
  );
}
