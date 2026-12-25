import { useCallback, useEffect, useState } from "react";
import {
  Bookmark,
  ChartNoAxesCombined,
  ChevronRight,
  Database,
  FlaskConical,
  Layers3,
  Menu,
  PanelLeftClose,
  RefreshCw,
  Settings2,
  WalletCards,
  Sparkles,
} from "lucide-react";
import { Empty, Notice } from "./ui";
import {
  readMarket,
  sessionDate,
  useMarket,
  type Catalog,
  type MarketStatus,
} from "./marketApi";
import { SingleStock, StockBrowser } from "./MarketStocks";
import { Algorithms, MarketSources } from "./StockScreens";
import { AutomationSetup } from "./AutomationSetup";
import { BrokerSetup } from "./BrokerSetup";
import { AIResearch } from "./AIResearch";
import "./markets.css";

const links = [
  ["markets", "Markets", ChartNoAxesCombined],
  ["watchlist", "Watchlist", Bookmark],
  ["algorithms", "Algorithms", FlaskConical],
  ["ai", "AI Research", Sparkles],
  ["setup", "My setup", WalletCards],
  ["automation", "Automation setup", Settings2],
  ["sources", "Data sources", Database],
] as const;
const route = () => window.location.hash.slice(1) || "markets";
export function MarketsApp() {
  const [page, setPage] = useState(route),
    [menu, setMenu] = useState(false),
    [s, setStatus] = useState<MarketStatus | null>(null);
  const [version, setVersion] = useState(0),
    [error, setError] = useState("");
  const catalog = useMarket<Catalog>("/algorithms");
  const reload = useCallback(() => setVersion((n) => n + 1), []);
  useEffect(() => {
    const nav = () => {
      setPage(route());
      setMenu(false);
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", nav);
    return () => window.removeEventListener("hashchange", nav);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const refresh = () =>
      readMarket<MarketStatus>("/status", controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) {
            setStatus(data);
            setError("");
          }
        })
        .catch((e) => {
          if (!controller.signal.aborted) setError(e.message);
        });
    void refresh();
    const timer = setInterval(
      () => {
        if (document.visibilityState === "visible") void refresh();
      },
      s?.job.running ? 2000 : 30000,
    );
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [version, s?.job.running]);
  const stock = page.startsWith("stock/") ? page.slice(6) : "";
  const section = page.split("?")[0];
  const backToStock = new URLSearchParams(page.split("?")[1]).get("stock") || "";
  const active = links.find((i) => i[0] === section) ?? links[0];
  const revision = version + (s?.revision ?? 0);
  return (
    <div className="frame marketWorkspace">
      {menu && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={"sidebar " + (menu ? "mobileOpen" : "")}>
        <a className="brand" href="#markets">
          <img src="/mark.svg" alt="" />
          <span>Stock Intelligence</span>
        </a>
        <button
          className="mobileClose iconBtn"
          aria-label="Close navigation"
          onClick={() => setMenu(false)}
        >
          <PanelLeftClose size={18} />
        </button>
        <nav aria-label="Main navigation">
          <div className="navTitle">RESEARCH WORKSPACE</div>
          {links.map(([key, title, Icon]) => (
            <a
              key={key}
              className={"navItem " + (active[0] === key ? "active" : "")}
              href={"#" + key}
              onClick={() => setMenu(false)}
              aria-current={active[0] === key ? "page" : undefined}
            >
              <Icon size={18} />
              {title}
              {active[0] === key && (
                <ChevronRight className="navArrow" size={14} />
              )}
            </a>
          ))}
          <a className="navItem" href={import.meta.env.VITE_TERMINAL_URL || "http://127.0.0.1:8100"}><Layers3 size={18} /> F&amp;O paper terminal</a>
        </nav>
        <div className="sideBottom">
          <div className="account">
            <span className="avatar">
              <Layers3 size={17} />
            </span>
            <div>
              <b>Personal workspace</b>
              <small>NSE equity research</small>
            </div>
          </div>
        </div>
      </aside>
      <div className="mainBody">
        <header className="topbar">
          <div className="crumb">
            <button
              className="menu iconBtn"
              aria-label="Open navigation"
              onClick={() => setMenu(true)}
            >
              <Menu size={20} />
            </button>
            <Layers3 size={16} />
            <span>Workspace</span>
            <ChevronRight size={14} />
            <b>{stock ? "Stock detail" : active[1]}</b>
          </div>
          <div className="headTools">
            <a href="#setup" className="setupShortcut"><Settings2 size={15}/> My setup</a>
            <span className="eodTag">
              <i /> End-of-day
            </span>
            <small>{sessionDate(s?.as_of ?? null)}</small>
          </div>
        </header>
        <main>
          {error && (
            <Notice>
              {error}{" "}
              <button className="linkBtn" onClick={reload}>
                Retry
              </button>
            </Notice>
          )}
          {catalog.error && (
            <Notice>
              {catalog.error}{" "}
              <button className="linkBtn" onClick={() => location.reload()}>
                Retry
              </button>
            </Notice>
          )}
          {section === "setup" ? <BrokerSetup isin={/^INE[A-Z0-9]{9}$/.test(backToStock) ? backToStock : ""}/> : !s ? (
            <Empty>Connecting to the stock directory…</Empty>
          ) : (
            <>
              {s.job.running && (
                <div className="syncLine">
                  <RefreshCw size={13} /> {s.job.phase} · {s.job.sessions}{" "}
                  sessions
                </div>
              )}
              {stock && catalog.data ? (
                <SingleStock
                  key={stock}
                  isin={stock}
                  version={revision}
                  catalog={catalog.data}
                  onChange={reload}
                />
              ) : section === "ai" ? (
                <AIResearch key={page} initialIsin={backToStock}/>
              ) : page === "algorithms" ? (
                catalog.data ? (
                  <Algorithms catalog={catalog.data} s={s} />
                ) : (
                  <Empty>Loading algorithm library…</Empty>
                )
              ) : page === "automation" ? (
                catalog.data ? <AutomationSetup catalog={catalog.data} /> : <Empty>Loading setup…</Empty>
              ) : page === "sources" ? (
                <MarketSources s={s} reload={reload} />
              ) : (
                <StockBrowser
                  key={page}
                  s={s}
                  saved={page === "watchlist"}
                  version={revision}
                  onChange={reload}
                />
              )}
            </>
          )}
        </main>
        <footer>
          <span>
            <ChartNoAxesCombined size={14} /> Stock Intelligence
          </span>
          <span>National Stock Exchange of India · Daily research</span>
        </footer>
      </div>
    </div>
  );
}
