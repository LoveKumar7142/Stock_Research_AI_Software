import { z } from "zod";
import { insist } from "../infrastructure/errors.js";
import { uuid, type Tx } from "../infrastructure/database.js";
import { param, type OwnedRoutes } from "./context.js";

const name = z.string().trim().min(1).max(64);
export function registerWatchlistRoutes({ get, write }: OwnedRoutes) {
  get("/watchlists", async (t, id) => {
    const lists = await t.rows("SELECT * FROM watchlists WHERE owner=? ORDER BY name", [id]);
    for (const l of lists)
      l.items = (
        await t.rows("SELECT instrument FROM watchlist_items WHERE list_id=? ORDER BY rank_no", [l.id])
      ).map((i) => i.instrument);
    return lists;
  });
  async function ownList(t: Tx, id: string, list: string) {
    insist(
      await t.one("SELECT id FROM watchlists WHERE owner=? AND id=?", [id, list]),
      "Watchlist not found",
      404,
    );
  }
  write("post", "/watchlists", async (t, id, req) => {
    const n = name.parse(req.body.name);
    insist(
      !(await t.one("SELECT id FROM watchlists WHERE owner=? AND name=?", [id, n])),
      "Name already used",
      409,
    );
    const list = uuid();
    await t.run("INSERT INTO watchlists VALUES(?,?,?)", [list, id, n]);
    return { id: list };
  });
  write("put", "/watchlists/:id", async (t, id, req) => {
    const l = param(req, "id");
    await ownList(t, id, l);
    const b = z
      .object({ name: name.optional(), items: z.array(z.string().max(80)).max(250).optional() })
      .strict()
      .parse(req.body);
    if (b.name) {
      insist(
        !(await t.one("SELECT id FROM watchlists WHERE owner=? AND name=? AND id<>?", [id, b.name, l])),
        "Name already used",
        409,
      );
      await t.run("UPDATE watchlists SET name=? WHERE id=?", [b.name, l]);
    }
    if (b.items) {
      insist(new Set(b.items).size === b.items.length, "Duplicate instrument");
      await t.run("DELETE FROM watchlist_items WHERE list_id=?", [l]);
      for (const [i, v] of b.items.entries()) {
        insist(await t.one("SELECT id FROM instruments WHERE id=?", [v]), "Unknown instrument");
        await t.run("INSERT INTO watchlist_items VALUES(?,?,?)", [l, v, i]);
      }
    }
  });
  write("delete", "/watchlists/:id", async (t, id, req) => {
    await ownList(t, id, param(req, "id"));
    await t.run("DELETE FROM watchlists WHERE id=?", [param(req, "id")]);
  });
}
