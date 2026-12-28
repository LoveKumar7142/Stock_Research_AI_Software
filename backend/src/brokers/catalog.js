import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

export const directory = JSON.parse(
  readFileSync(
    new URL("../data/broker-directory.json", import.meta.url),
    "utf8",
  ),
);
export const {
  brands,
  portals,
  stock_sites: stockSites,
} = JSON.parse(
  readFileSync(
    new URL("../data/broker-constants.json", import.meta.url),
    "utf8",
  ),
);
export const automatic = new Set([
  "groww",
  "zerodha",
  ...Object.keys(stockSites),
]);
export const providers = Object.fromEntries(
  directory.members.map((member) => {
    const [id, name] = brands[member] || [
      "nse-" + createHash("sha256").update(member).digest("hex").slice(0, 16),
      member,
    ];
    return [
      id,
      {
        id,
        name,
        member,
        automatic: automatic.has(id),
        balance_supported: ["groww", "upstox"].includes(id),
        portal: portals[id] || "",
      },
    ];
  }),
);
