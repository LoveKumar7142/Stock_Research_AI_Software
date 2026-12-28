import { z } from "zod";
import { id } from "./router.js";
import { Revision, SavePlan } from "../brokers/automation-schemas.js";

export function registerAutomation(add, { automation }) {
  const prefix = "/api/v1/market";
  add("get", prefix + "/automation", () => automation.snapshot());
  add("put", prefix + "/automation", (_, b) => automation.save(b), SavePlan);
  for (const action of ["check", "start", "pause"])
    add(
      "post",
      prefix + "/automation/" + action,
      (_, b) =>
        action === "pause"
          ? automation.pause(b.revision)
          : automation.run({
              revision: b.revision,
              enable: action === "start",
            }),
      Revision,
    );
  add("post", prefix + "/automation/balance/:broker", (req) =>
    automation.balance(
      z.enum(["groww", "upstox"]).parse(req.params.broker),
      req.get("x-broker-token"),
    ),
  );
  add("post", prefix + "/automation/accounts/:account_id/balance", (req) =>
    automation.accountBalance(
      id(req.params.account_id),
      req.get("x-broker-token"),
    ),
  );
}
