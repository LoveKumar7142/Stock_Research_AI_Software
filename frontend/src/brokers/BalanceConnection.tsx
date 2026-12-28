import { useState } from "react";
import { api } from "../http";
import { sharePrice } from "../market/api";
import type { BrokerProfile } from "./accounts";

export function BalanceConnection({ profile }: { profile: BrokerProfile }) {
  const [token, setToken] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  return (
    <div className="brokerSession">
      <label>
        Access token for {profile.name}
        <input
          type="password"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          placeholder={
            profile.session_configured
              ? "Use saved session or enter a new token"
              : "Paste this account’s broker-issued token"
          }
        />
      </label>
      <div className="setupActions">
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setMessage("");
            try {
              const r = await api<{ cash: number }>(
                "/market/automation/accounts/" + profile.id + "/balance",
                {
                  method: "POST",
                  headers: {
                    "X-Desk-Request": "market",
                    ...(token.trim() ? { "X-Broker-Token": token.trim() } : {}),
                  },
                },
              );
              setMessage("Verified available cash " + sharePrice(r.cash));
            } catch (err) {
              setMessage((err as Error).message);
            } finally {
              setToken("");
              setBusy(false);
            }
          }}
        >
          {busy ? "Checking…" : "Verify available cash"}
        </button>
        <a
          href={
            profile.provider === "groww"
              ? "https://groww.in/trade-api/api-keys"
              : "https://account.upstox.com/developer/apps"
          }
          target="_blank"
          rel="noreferrer"
        >
          Broker console ↗
        </a>
      </div>
      <small>
        The verified token stays in server memory for this account until
        restart.
      </small>
      {message && <p role="status">{message}</p>}
    </div>
  );
}
