import type { Router, Request, Response } from "express";
import { transaction, type Tx } from "../infrastructure/database.js";
import { command } from "../trading/engine.js";
import { dedupGate } from "../infrastructure/cache.js";
import type { Session } from "../auth/session.js";

export const session = (res: Response) => res.locals.session as Session;
export const param = (req: Request, name: string) => String(req.params[name]);
type Work = (t: Tx, id: string, req: Request) => Promise<unknown>;
export function ownedRoutes(r: Router, notify: (owner: string) => void) {
  const get = (path: string, work: Work) =>
    r.get(path, async (req, res) =>
      res.json(await transaction((t) => work(t, session(res).owner, req), false)),
    );
  const write = (method: "post" | "put" | "delete", path: string, work: Work, idem = false) =>
    r[method](path, async (req, res) => {
      const id = session(res).owner,
        key = req.get("Idempotency-Key") || "";
      const exec = () =>
        transaction((t) =>
          idem
            ? command(t, id, key, [req.method, req.path, req.body], () => work(t, id, req))
            : work(t, id, req),
        );
      const result = idem ? await dedupGate(id + ":" + key, exec) : await exec();
      notify(id);
      res.json(result ?? { ok: true });
    });
  return { get, write };
}
export type OwnedRoutes = ReturnType<typeof ownedRoutes>;
