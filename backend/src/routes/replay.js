import { z } from "zod";
import { requireThat } from "../infrastructure/errors.js";
import {
  Profile,
  Risk,
  Switch,
  Selection,
  Entry,
  TICK_SECONDS,
} from "../replay/service.js";
import * as m from "../replay/market.js";
import { providerSnapshot } from "../integrations/upstox-snapshot.js";

const conflict = (ok, detail) => requireThat(ok, 409, detail);

export function registerReplay(add, replay) {
  const execute = (req, body, action) =>
    replay.execute(
      {
        key: req.get("idempotency-key"),
        pathname: req.path,
        ifMatch: req.get("if-match"),
      },
      body,
      action,
    );
  add("get", "/api/v1/desk", () => replay.snapshot());
  add("get", "/api/v1/research-runs", () => replay.listRuns());
  add("get", "/api/v1/research-runs/:run_id", (req) =>
    replay.getRun(z.coerce.number().int().positive().parse(req.params.run_id)),
  );
  add("post", "/api/v1/research-runs", (req) =>
    execute(req, {}, () => replay.scan()),
  );
  for (const [endpoint, column, schema] of [
    ["/profiles/active", "profile", Profile],
    ["/risk-config", "risk", Risk],
  ])
    add(
      "put",
      "/api/v1" + endpoint,
      (req, body) =>
        execute(req, body, () => {
          conflict(
            req.get("if-match") === String(replay.account().revision),
            "Settings changed. Reload the current values and try again.",
          );
          return replay.configure(column, body);
        }),
      schema,
    );
  add(
    "post",
    "/api/v1/orders/paper",
    (req, b) =>
      execute(req, b, () => ({ id: replay.queue(b.run_id, b.symbol) })),
    Entry,
  );
  add("post", "/api/v1/replay/advance", (req) =>
    execute(req, {}, () => replay.advance()),
  );
  add(
    "post",
    "/api/v1/controls/halt",
    (req, b) =>
      execute(req, b, () => {
        const a = replay.account();
        if (b.enabled) replay.halt(a.cursor, "Owner halted new entries");
        else {
          conflict(
            replay.balance(a).day_pnl > -JSON.parse(a.risk).daily_loss * 100,
            "The daily loss limit is still active.",
          );
          replay.db.run("UPDATE account SET halted=0");
          replay.log(a.cursor, "Risk", "Owner resumed paper entries.");
        }
        return { halted: b.enabled };
      }),
    Switch,
  );
  add(
    "post",
    "/api/v1/automation",
    (req, b) =>
      execute(req, b, () => {
        const a = replay.account();
        conflict(!b.enabled || a.cursor < m.LAST, "Replay has ended.");
        replay.db.run(
          "UPDATE account SET autoplay=?,next_tick=?",
          Number(b.enabled),
          Date.now() / 1000 + TICK_SECONDS,
        );
        if (!b.enabled) replay.cancel("Automatic replay paused");
        replay.log(
          a.cursor,
          "Automation",
          "Automatic replay " + (b.enabled ? "started" : "paused"),
        );
        return b;
      }),
    Switch,
  );
  add(
    "post",
    "/api/v1/controls/liquidate",
    (req, b) =>
      execute(req, b, () => {
        const row = replay.db.get(
          "SELECT * FROM positions WHERE symbol=?",
          b.symbol,
        );
        conflict(row, "No open paper position in this symbol.");
        const cursor = replay.account().cursor;
        replay.sell(
          row,
          cursor,
          m.barAt(b.symbol, cursor).close,
          "Owner close",
        );
        return { closed: b.symbol };
      }),
    Selection,
  );
  add("post", "/api/v1/integrations/upstox/snapshot", async () => {
    const report = await providerSnapshot(JSON.parse(replay.account().profile));
    replay.db.run(
      "INSERT INTO provider_reports(as_of,payload) VALUES(?,?)",
      report.as_of,
      JSON.stringify(report),
    );
    return report;
  });
}
