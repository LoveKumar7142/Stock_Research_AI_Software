import { useState } from "react";
import { ArrowRight, Plus, WalletCards } from "lucide-react";
import { sendMarket, sessionDate, useMarket } from "../market/api";
import { Empty, Notice, PageHeading } from "../ui";
import type { BrokerProfile } from "./accounts";
import type { Directory } from "./accounts";
import { brokersChanged } from "./accounts";
import { useBrokers } from "./accounts";
import { BrokerDialog } from "./BrokerDialog";
import { AccountEditor } from "./AccountEditor";
import { BalanceConnection } from "./BalanceConnection";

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
      <PageHeading
        title="My setup"
        actions={
          <>
            {isin && (
              <a className="secondary" href={"#stock/" + isin}>
                Back to share <ArrowRight size={15} />
              </a>
            )}
          </>
        }
      >
        Manage your broker accounts and choose where a stock’s Buy button opens.
      </PageHeading>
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
