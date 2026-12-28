import { useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "../auth/Auth";
import { PasswordInput } from "../PasswordInput";
import { sendMarket, useMarket } from "../market/api";
import { Notice } from "../ui";
import { Heading } from "./shared";

export function AdminPanel() {
  const { user } = useAuth(),
    [version, setVersion] = useState(0),
    overview = useMarket<{
      users: number;
      documents: number;
      jobs: number;
      failures: number;
      provider_calls_today: number;
      reports_queued: number;
      report_worker_online: boolean;
    }>("/admin/overview", version),
    users = useMarket<{
      items: {
        id: string;
        name: string;
        email: string;
        role: "admin" | "user";
        active: number;
        calls: number;
      }[];
    }>("/admin/users", version);
  const [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [link, setLink] = useState("");
  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    setLink("");
    try {
      await work();
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading eyebrow="ADMINISTRATION" title="Platform overview">
        Manage access and inspect operational usage without reading private user
        documents.
      </Heading>
      {(error || overview.error) && <Notice>{error || overview.error}</Notice>}
      <div className="platformStats">
        {[
          ["Users", overview.data?.users],
          ["Documents", overview.data?.documents],
          ["Active schedules", overview.data?.jobs],
          ["Failed reports", overview.data?.failures],
          ["AI requests today", overview.data?.provider_calls_today],
          ["Queued reports", overview.data?.reports_queued],
          [
            "Report worker",
            overview.data
              ? overview.data.report_worker_online
                ? "Online"
                : "No heartbeat"
              : undefined,
          ],
        ].map(([label, value]) => (
          <section className="card panel" key={label}>
            <small>{label}</small>
            <strong>{value ?? "—"}</strong>
          </section>
        ))}
      </div>
      <section className="card panel">
        <h2>
          <ShieldCheck size={20} /> User access
        </h2>
        <label>
          Administrator password
          <PasswordInput
            aria-label="Administrator password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Required to change access or issue recovery links"
          />
        </label>
        {users.data?.items.map((target) => (
          <article className="tokenRow" key={target.id}>
            <span>
              <b>{target.name}</b>
              <small>
                {target.email} · {target.role} ·{" "}
                {target.active ? "Active" : "Disabled"} · {target.calls} AI
                requests today
              </small>
            </span>
            <div className="platformActions">
              <button
                disabled={busy || !password || target.id === user?.id}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket("/admin/users/" + target.id, {
                      role: target.role,
                      active: !target.active,
                      password,
                    });
                  })
                }
              >
                {target.active ? "Disable" : "Enable"}
              </button>
              <button
                disabled={busy || !password || target.id === user?.id}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket("/admin/users/" + target.id, {
                      role: target.role === "admin" ? "user" : "admin",
                      active: !!target.active,
                      password,
                    });
                  })
                }
              >
                {target.role === "admin" ? "Make user" : "Make admin"}
              </button>
              <button
                disabled={busy || !password}
                onClick={() =>
                  void perform(async () => {
                    const r = await sendMarket<{ url: string }>(
                      "/admin/users/" + target.id + "/recovery",
                      { password },
                    );
                    setLink(r.url);
                  })
                }
              >
                Recovery link
              </button>
            </div>
          </article>
        ))}
        {link && (
          <div className="platformSuccess">
            <p>
              Single-use recovery link, valid for 20 minutes. Share privately
              with the account owner.
            </p>
            <input aria-label="Recovery link" readOnly value={link} />
            <button onClick={() => void navigator.clipboard.writeText(link)}>
              Copy link
            </button>
          </div>
        )}
      </section>
    </>
  );
}
