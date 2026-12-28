import { useState } from "react";
import { useAuth } from "../auth/Auth";
import { PasswordInput } from "../PasswordInput";
import { sendMarket, useMarket } from "../market/api";
import { setSessionCSRF } from "../http";
import { Notice } from "../ui";
import { Heading, date } from "./shared";

export function AccountPage() {
  const { user, refresh } = useAuth(),
    usage = useMarket<{
      usage: { calls: number; input_tokens: number; output_tokens: number };
      daily_limit: number;
    }>("/usage"),
    activity = useMarket<{
      items: { id: number; kind: string; created_at: number }[];
    }>("/activity");
  const [current, setCurrent] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  return (
    <>
      <Heading eyebrow="ACCOUNT AND USAGE" title="Your account">
        Session security and activity for your personal workspace.
      </Heading>
      <div className="platformColumns">
        <section className="card panel">
          <h2>{user?.name}</h2>
          <p>{user?.email}</p>
          <span className="eodTag">{user?.role}</span>
          <h3>AI usage today</h3>
          <p>
            {usage.data?.usage.calls || 0} / {usage.data?.daily_limit || 50}{" "}
            requests · {usage.data?.usage.input_tokens || 0} input tokens ·{" "}
            {usage.data?.usage.output_tokens || 0} output tokens
          </p>
          <small>
            Embedding and generation requests share the quota. Actual provider
            billing depends on model usage; request counts are not a cost
            estimate.
          </small>
        </section>
        <section className="card panel">
          <h2>Change password</h2>
          <form
            className="platformForm"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              try {
                const r = await sendMarket<{ csrf: string }>("/auth/password", {
                  current_password: current,
                  password,
                });
                setSessionCSRF(r.csrf);
                await refresh();
                setCurrent("");
                setPassword("");
                setMessage(
                  "Password changed. Other sessions and MCP tokens were revoked.",
                );
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Current password
              <PasswordInput
                aria-label="Current password"
                required
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </label>
            <label>
              New password
              <PasswordInput
                aria-label="New password"
                required
                minLength={12}
                maxLength={128}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            <button className="primary" disabled={busy}>
              Update password
            </button>
            {error && <Notice>{error}</Notice>}
            {message && <p role="status">{message}</p>}
          </form>
        </section>
      </div>
      <section className="card panel">
        <h2>Recent activity</h2>
        {activity.data?.items.map((e) => (
          <div className="tokenRow" key={e.id}>
            <span>{e.kind}</span>
            <small>{date(e.created_at)}</small>
          </div>
        ))}
      </section>
    </>
  );
}
