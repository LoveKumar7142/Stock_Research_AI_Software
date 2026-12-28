import { useState } from "react";
import { sendMarket } from "../market/api";
import { Notice } from "../ui";
import type { BrokerProfile } from "./accounts";
import type { Directory } from "./accounts";
import { BrokerDialog } from "./BrokerDialog";

export function AccountEditor({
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
