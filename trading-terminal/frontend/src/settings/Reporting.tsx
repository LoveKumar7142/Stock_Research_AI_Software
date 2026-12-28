import { useDesk } from "../desk/context";
import { useData, request, qc } from "../desk/api";
import { format } from "../desk/format";
import { Load } from "../desk/ui";
import { type Row } from "../desk/models";

export function Reports() {
  const { data, error } = useData("dashboard");
  return data ? (
    <>
      <p>Estimated savings compared with ₹20 per executed order.</p>
      <dl>
        {[
          ["Daily", 1],
          ["Weekly", 7],
          ["Monthly", 30],
          ["Yearly", 365],
        ].map(([l, n]) => (
          <div key={l}>
            <dt>{l}</dt>
            <dd>{format(data.savings[n])}</dd>
          </div>
        ))}
      </dl>
      <a href="/api/export.csv" download>
        Export trade report
      </a>
    </>
  ) : (
    <Load error={error} />
  );
}
export function Notes() {
  const { data } = useData<Row[]>("contract-notes"),
    { toast } = useDesk();
  return (
    <>
      <p>
        Import a JSON summary with reference, date (YYYY-MM-DD) and charges as a rupee string. Imported
        notes are kept for comparison with the paper ledger.
      </p>
      <label>
        Import contract note summary
        <input
          type="file"
          accept=".json,application/json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              if (f.size > 64000) throw Error("File exceeds 64 KB");
              await request("contract-notes", "POST", JSON.parse(await f.text()));
              await qc.invalidateQueries({ queryKey: ["contract-notes"] });
              toast("Note imported");
            } catch (e) {
              toast((e as Error).message);
            }
          }}
        />
      </label>
      {data?.map((n) => {
        const r = JSON.parse(n.detail);
        return (
          <div className="record" key={n.id}>
            {r.date} · {r.reference} · {format(r.charges)}
          </div>
        );
      })}
    </>
  );
}
