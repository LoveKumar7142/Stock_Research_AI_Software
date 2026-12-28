import { useState } from "react";
import { useDesk } from "../desk/context";
import { request, qc } from "../desk/api";
import { type Row } from "../desk/models";

export function FormSettings({
  path,
  base,
  labels,
  numeric,
}: {
  path: string;
  base: Row;
  labels: Record<string, string>;
  numeric: string[];
}) {
  const { toast } = useDesk(),
    [draft, F] = useState<Row>(() =>
      Object.fromEntries(
        Object.keys(labels).map((k) => [k, k === "halted" ? !!base[k] : String(base[k])]),
      ),
    ),
    [busy, B] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        B(true);
        try {
          const b = { ...draft };
          for (const k of numeric) b[k] = Number(b[k]);
          await request(path, "PUT", b);
          await qc.invalidateQueries();
          toast("Settings saved");
        } catch (e) {
          toast((e as Error).message);
        } finally {
          B(false);
        }
      }}
    >
      {Object.entries(labels).map(([k, label]) => (
        <label key={k}>
          {label}
          {k === "halted" ? (
            <input
              type="checkbox"
              checked={draft[k]}
              onChange={(e) => F({ ...draft, [k]: e.target.checked })}
            />
          ) : (
            <input
              type="number"
              step={numeric.includes(k) ? 1 : "any"}
              min="0"
              required
              value={draft[k]}
              onChange={(e) => F({ ...draft, [k]: e.target.value })}
            />
          )}
        </label>
      ))}
      <button className="primary" disabled={busy}>
        Save settings
      </button>
    </form>
  );
}
