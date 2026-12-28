import { useState } from "react";
import { ArrowUpRight, Settings2 } from "lucide-react";
import { BrokerDialog } from "./BrokerDialog";
import { brokersChanged, useBrokers, type BrokerProfile } from "./accounts";
import { sendMarket, useMarket, type Stock } from "../market/api";

function Buy({ url, name }: { url: string; name: string }) {
  return (
    <a
      className="primary brokerBuy"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      Buy on {name} <ArrowUpRight size={16} />
    </a>
  );
}

function Website({
  account,
  symbol,
}: {
  account: BrokerProfile;
  symbol: string;
}) {
  if (!account.portal) return null;
  return (
    <div className="brokerWebsite">
      <a
        className="secondary"
        href={account.portal}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open {account.name} <ArrowUpRight size={15} />
      </a>
      <small>Search for NSE · {symbol}</small>
    </div>
  );
}

function AutomaticLink({
  path,
  account,
  symbol,
}: {
  path: string;
  account: BrokerProfile;
  symbol: string;
}) {
  const [attempt, retry] = useState(0);
  const { data, error } = useMarket<{ url: string | null }>(
    path + "/destination",
    attempt,
  );
  if (data?.url) return <Buy name={account.name} url={data.url} />;
  if (error || data)
    return (
      <>
        <Website account={account} symbol={symbol} />
        <div className="brokerIssue" role="status">
          {error || "No verified stock page found."}
          <button className="linkBtn" onClick={() => retry((n) => n + 1)}>
            Retry lookup
          </button>
        </div>
      </>
    );
  return (
    <button className="primary" disabled>
      Finding stock page…
    </button>
  );
}

function ShareLink({
  path,
  account,
  stock,
  close,
}: {
  path: string;
  account: BrokerProfile;
  stock: Stock;
  close: () => void;
}) {
  const [url, setUrl] = useState(account.stock_url),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <BrokerDialog
      title={"Stock link for " + stock.symbol}
      close={close}
      busy={busy}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            await sendMarket(path + "/link", { url }, "PUT");
            close();
            brokersChanged();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy}>
          <label>
            Exact {account.name} share link
            <input
              type="url"
              maxLength={2000}
              value={url}
              placeholder="Paste the HTTPS link from your broker"
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <small>
            Save the page for {stock.symbol} ({stock.isin}). This link applies
            only to this share and account.
          </small>
          {error && <p role="alert">{error}</p>}
          <button className="primary">Save share link</button>
        </fieldset>
      </form>
    </BrokerDialog>
  );
}

export function StockBroker({ stock }: { stock: Stock }) {
  const base = "/stocks/" + encodeURIComponent(stock.isin) + "/brokers";
  const { data, error } = useBrokers(base);
  const [selection, choose] = useState<number | null>(null),
    [editing, edit] = useState<number | null>(null);
  const account =
    data?.profiles.find((p) => p.id === selection) ||
    data?.profiles.find((p) => p.id === data.default_id);
  const setup = "#setup?stock=" + encodeURIComponent(stock.isin);
  if (error)
    return (
      <div className="brokerIssue" role="status">
        {error}{" "}
        <button className="linkBtn" onClick={brokersChanged}>
          Retry
        </button>
      </div>
    );
  if (!data)
    return (
      <button disabled className="secondary">
        Loading brokers…
      </button>
    );
  if (!account)
    return (
      <a className="primary" href={setup}>
        <Settings2 size={16} /> Set up a broker to buy
      </a>
    );
  const path = base + "/" + account.id;
  return (
    <div className="brokerPicker">
      <label>
        Buy with
        <select
          value={account.id}
          aria-label="Buy with broker"
          onChange={(e) => {
            choose(Number(e.target.value));
            edit(null);
          }}
        >
          {data.profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.id === data.default_id ? " · default" : ""}
            </option>
          ))}
        </select>
      </label>
      <div className="setupActions">
        {account.url ? (
          <Buy url={account.url} name={account.name} />
        ) : account.automatic ? (
          <AutomaticLink
            key={path}
            path={path}
            account={account}
            symbol={stock.symbol}
          />
        ) : (
          <>
            <Website account={account} symbol={stock.symbol} />
            <button
              className={account.portal ? "linkBtn" : "primary"}
              onClick={() => edit(account.id)}
            >
              Set link for {stock.symbol}
            </button>
          </>
        )}
        {(account.automatic || account.url) && (
          <button className="linkBtn" onClick={() => edit(account.id)}>
            {account.stock_url ? "Edit share link" : "Set share link"}
          </button>
        )}
        <a href={setup} className="linkBtn">
          Manage brokers
        </a>
      </div>
      {data.profiles.some(
        (p) => p.id !== account.id && p.provider === account.provider,
      ) && <small>Check the signed-in account on your broker’s site.</small>}
      {editing === account.id && (
        <ShareLink
          key={path}
          path={path}
          account={account}
          stock={stock}
          close={() => edit(null)}
        />
      )}
    </div>
  );
}
