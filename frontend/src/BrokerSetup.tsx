import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Plus, WalletCards, X } from "lucide-react";
import { api } from "./api";
import { sendMarket, sessionDate, sharePrice, useMarket } from "./marketApi";
import { Empty, Notice } from "./ui";

export type BrokerProfile = {
  id: number;
  provider: string;
  name: string;
  template: string;
  portal: string;
  automatic: boolean;
  balance_supported: boolean;
  session_configured: boolean;
  stock_url: string;
  url?: string | null;
};
type Accounts = { default_id: number | null; profiles: BrokerProfile[] };
type Provider = {
  id: string;
  name: string;
  member: string;
  portal: string;
  automatic: boolean;
  balance_supported: boolean;
};
type Directory = { items: Provider[]; source: string; as_of: string };
const changed = "desk-brokers-changed";
export function brokersChanged() {
  window.dispatchEvent(new Event(changed));
  try {
    localStorage.setItem(changed, String(Date.now()));
  } catch {
    /* Local-only refresh is sufficient here. */
  }
}
export function useBrokers(path = "/brokers") {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setVersion((n) => n + 1);
    const sync = (e: StorageEvent) => {
      if (e.key === changed) refresh();
    };
    window.addEventListener(changed, refresh);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(changed, refresh);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return useMarket<Accounts>(path, version);
}

export function BrokerDialog({
  title,
  close,
  children,
  busy = false,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="brokerDialog"
      aria-labelledby="broker-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="brokerDialogHead">
        <h2 id="broker-dialog-title">{title}</h2>
        <button
          className="iconBtn"
          aria-label="Close dialog"
          onClick={close}
          disabled={busy}
        >
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}

function AccountEditor({
  profile,
  directory,
  close,
  saved,
  isin,
}: {
  profile?: BrokerProfile;
  directory: Directory;
  close: () => void;
  saved: (msg: string) => void;
  isin: string;
}) {
  const [provider, setProvider] = useState(profile?.provider || "");
  const [query, search] = useState(""),
    [name, rename] = useState(profile?.name || "");
  const [template, setTemplate] = useState(profile?.template || ""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [portal, setPortal] = useState(profile?.portal || ""),
    [preview, setPreview] = useState("");
  const [showLinks, setShowLinks] = useState(!!profile?.template);
  const found = directory.items.filter((p) =>
    (p.name + " " + p.member)
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const picked = directory.items.find((p) => p.id === provider);
  const choose = (id: string) => {
    const item = directory.items.find((p) => p.id === id);
    setProvider(id);
    setError("");
    rename(item?.name || "");
    setPortal(item?.portal || "");
    setTemplate("");
    setPreview("");
    setShowLinks(false);
  };
  async function previewLink() {
    setBusy(true);
    setError("");
    try {
      const result = await sendMarket<{ url: string }>(
        "/stocks/" + isin + "/broker-preview",
        { profile_id: "new", template },
      );
      setPreview(result.url);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <BrokerDialog
      title={profile ? "Edit broker account" : "Add broker"}
      close={close}
      busy={busy}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError("");
          try {
            await sendMarket(
              profile ? "/brokers/" + profile.id : "/brokers",
              { name, provider, template, portal },
              profile ? "PUT" : "POST",
            );
            saved(
              profile
                ? "Broker account updated."
                : name.trim() + " added to your brokers.",
            );
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy}>
          {!profile && (
            <>
              <label>
                Search broker or trading app
                <input
                  type="search"
                  value={query}
                  maxLength={160}
                  onChange={(e) => {
                    search(e.target.value);
                    if (provider) choose("");
                  }}
                  placeholder="Search by app or registered name"
                />
              </label>
              {query.trim() && !provider && (
                <div className="setupMatches">
                  {found.slice(0, 5).map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => choose(p.id)}
                    >
                      {p.name}
                    </button>
                  ))}
                  {!found.length && (
                    <button
                      type="button"
                      onClick={() => {
                        choose("custom");
                        rename(query.trim());
                      }}
                    >
                      Add “{query.trim()}” as a custom broker
                    </button>
                  )}
                </div>
              )}
              <label>
                Choose broker
                <select
                  value={provider}
                  onChange={(e) => choose(e.target.value)}
                  required
                >
                  <option value="">Select a broker</option>
                  <option value="custom">Custom broker / other app</option>
                  {picked && !found.includes(picked) && (
                    <option value={picked.id}>{picked.name}</option>
                  )}
                  {found.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              {!query && !provider && (
                <div className="brokerQuick">
                  <small>Automatic stock lookup</small>
                  {directory.items
                    .filter((p) => p.automatic)
                    .map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        onClick={() => choose(p.id)}
                      >
                        {p.name}
                      </button>
                    ))}
                </div>
              )}
            </>
          )}
          {provider && (
            <>
              {picked && <small>Registered name · {picked.member}</small>}
              <label>
                Account label
                <input
                  required
                  maxLength={160}
                  value={name}
                  onChange={(e) => rename(e.target.value)}
                  placeholder="Name shown in your Buy dropdown"
                />
              </label>
              {picked?.automatic ? (
                <p className="brokerHint">
                  {provider === "zerodha"
                    ? "Opens the selected NSE share’s Kite chart."
                    : "Looks up the selected NSE share on this broker."}
                  {picked.balance_supported &&
                    " You can also connect read-only funds after saving."}
                </p>
              ) : (
                <p>
                  Save your broker’s website, use a stock URL template, or add
                  the exact link from any stock page later.
                </p>
              )}
              {picked?.automatic && (
                <button
                  type="button"
                  className="linkBtn brokerLinksToggle"
                  aria-expanded={showLinks}
                  onClick={() => setShowLinks(!showLinks)}
                >
                  {showLinks ? "Hide optional links" : "Customise broker links"}
                </button>
              )}
              {(!picked?.automatic || showLinks) && (
                <>
                  <label>
                    Trading website (optional)
                    <input
                      type="url"
                      value={portal}
                      onChange={(e) => setPortal(e.target.value)}
                      maxLength={2000}
                      spellCheck={false}
                      autoCapitalize="none"
                      placeholder="https://broker.example/"
                    />
                  </label>
                  <small>
                    Used when a share link is unavailable. Only use public HTTPS
                    links without passwords or tokens.
                  </small>
                  <label>
                    Stock URL template (optional)
                    <input
                      value={template}
                      onChange={(e) => {
                        setTemplate(e.target.value);
                        setPreview("");
                      }}
                      maxLength={2000}
                      spellCheck={false}
                      autoCapitalize="none"
                      placeholder="https://broker.example/stocks/{symbol}"
                    />
                  </label>
                  <small>
                    Copy the format from your broker’s stock page. Use{" "}
                    {"{symbol}"} or {"{isin}"}, and optionally {"{exchange}"}.
                  </small>
                  {isin &&
                    template.trim() &&
                    (preview ? (
                      <div className="brokerPreview">
                        Link for this share
                        <a
                          href={preview}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {preview}
                        </a>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="linkBtn"
                        onClick={previewLink}
                      >
                        Preview template for this share
                      </button>
                    ))}
                </>
              )}
            </>
          )}
          {error && <Notice>{error}</Notice>}
          <div className="brokerFormActions">
            <button type="button" className="secondary" onClick={close}>
              Cancel
            </button>
            <button disabled={!provider || busy} className="primary">
              {busy ? "Saving…" : "Save broker"}
            </button>
          </div>
        </fieldset>
      </form>
    </BrokerDialog>
  );
}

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

export function BrokerSetup({ isin = "" }: { isin?: string }) {
  const accounts = useBrokers(),
    directory = useMarket<Directory>("/broker-directory");
  const [editor, edit] = useState<BrokerProfile | "new" | null>(null),
    [remove, askRemove] = useState<BrokerProfile | null>(null);
  const [funds, showFunds] = useState<number | null>(null),
    [error, setError] = useState(""),
    [message, say] = useState(""),
    [busy, setBusy] = useState(false);
  function done(msg: string) {
    edit(null);
    askRemove(null);
    setError("");
    say(msg);
    brokersChanged();
  }
  async function mutate(
    path: string,
    method: string,
    value: unknown,
    msg: string,
  ) {
    setBusy(true);
    setError("");
    try {
      await sendMarket(path, value, method);
      done(msg);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const list = accounts.data;
  return (
    <>
      <header className="marketHeading">
        <div>
          <h1>My setup</h1>
          <p>
            Manage your broker accounts and choose where a stock’s Buy button
            opens.
          </p>
        </div>
        {isin && (
          <a className="secondary" href={"#stock/" + isin}>
            Back to share <ArrowRight size={15} />
          </a>
        )}
      </header>
      <section className="card panel brokerManager">
        <div className="setupTitle">
          <h2>My brokers</h2>
          <button
            className="primary"
            disabled={!directory.data || !list || busy}
            onClick={() => {
              setError("");
              edit("new");
            }}
          >
            <Plus size={16} /> Add broker
          </button>
        </div>
        {message && <p role="status">{message}</p>}
        {(error || accounts.error || directory.error) && (
          <Notice>
            {error || accounts.error || directory.error}{" "}
            <button className="linkBtn" onClick={() => location.reload()}>
              Reload
            </button>
          </Notice>
        )}
        {!list && !accounts.error && <Empty>Loading broker accounts…</Empty>}
        {list && !list.profiles.length && (
          <div className="brokerBlank">
            <WalletCards size={25} />
            <h3>Add your first broker account</h3>
            <p>
              Your first account becomes the default. You can switch brokers on
              any stock.
            </p>
          </div>
        )}
        {list?.profiles.map((p) => (
          <article className="brokerAccount" key={p.id}>
            <div className="setupTitle">
              <div>
                <h3>
                  {p.name}{" "}
                  {p.id === list.default_id && (
                    <small className="brokerDefault">Default</small>
                  )}
                </h3>
                <small>
                  {directory.data?.items.find((d) => d.id === p.provider)
                    ?.name || "Custom broker"}{" "}
                  ·{" "}
                  {p.template
                    ? "Stock URL template"
                    : p.automatic
                      ? "Automatic stock lookup"
                      : p.portal
                        ? "Trading website and per-share links"
                        : "Per-share links"}
                </small>
              </div>
              <div className="setupActions">
                {p.id !== list.default_id && (
                  <button
                    disabled={busy}
                    className="secondary"
                    onClick={() =>
                      void mutate(
                        "/brokers/default",
                        "PUT",
                        { id: p.id },
                        p.name + " is your default.",
                      )
                    }
                  >
                    Make default
                  </button>
                )}
                <button className="secondary" onClick={() => edit(p)}>
                  Edit
                </button>
                <button
                  className="linkBtn"
                  onClick={() => {
                    setError("");
                    askRemove(p);
                  }}
                >
                  Remove
                </button>
              </div>
            </div>
            {p.balance_supported && (
              <button
                className="linkBtn"
                onClick={() => showFunds(funds === p.id ? null : p.id)}
              >
                {funds === p.id
                  ? "Hide balance setup"
                  : "Set up balance access"}
              </button>
            )}
            {funds === p.id && <BalanceConnection profile={p} />}
          </article>
        ))}
        <small>
          Account labels organise your links. Verify the signed-in account and
          confirm each order on your broker’s site.
        </small>
        {directory.data && (
          <small>
            Directory includes {directory.data.items.length} member names from
            the{" "}
            <a href={directory.data.source} target="_blank" rel="noreferrer">
              {sessionDate(directory.data.as_of)} NSE report (XLS)
            </a>
            .{" "}
            <a
              href="https://www.sebi.gov.in/sebiweb/other/OtherAction.do?doRecognisedFpi=yes&intmId=30"
              target="_blank"
              rel="noreferrer"
            >
              Full equity broker register ↗
            </a>
          </small>
        )}
      </section>
      <section className="card panel brokerPlan">
        <div>
          <h2>Stock plan</h2>
          <p>Set your budget, stocks, quantities and daily checks.</p>
        </div>
        <a className="secondary" href="#automation">
          Automation setup <ArrowRight size={15} />
        </a>
      </section>
      {editor && directory.data && (
        <AccountEditor
          isin={isin}
          directory={directory.data}
          profile={editor === "new" ? undefined : editor}
          close={() => edit(null)}
          saved={done}
        />
      )}
      {remove && (
        <BrokerDialog
          title={"Remove " + remove.name + "?"}
          close={() => askRemove(null)}
          busy={busy}
        >
          <p>
            This removes the account and its saved share links from this
            workspace. A daily plan using this account’s balance will pause.
          </p>
          {list?.default_id === remove.id && list.profiles.length > 1 && (
            <p>The first remaining account by name will become your default.</p>
          )}
          {error && <Notice>{error}</Notice>}
          <div className="brokerFormActions">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => askRemove(null)}
            >
              Keep account
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() =>
                void mutate(
                  "/brokers/" + remove.id,
                  "DELETE",
                  {},
                  "Broker account removed.",
                )
              }
            >
              Remove account
            </button>
          </div>
        </BrokerDialog>
      )}
    </>
  );
}
