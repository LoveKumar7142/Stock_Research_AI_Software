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
  LayoutDashboard,
  BookOpenText,
  CalendarClock,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { Empty, Notice } from "../ui";
import {
  readMarket,
  sessionDate,
  useMarket,
  type Catalog,
  type MarketStatus,
} from "./api";
import { SingleStock } from "./SingleStock";
import { StockBrowser } from "./StockBrowser";
import { Algorithms } from "./Algorithms";
import { MarketSources } from "./MarketSources";
import { AutomationSetup } from "../brokers/AutomationSetup";
import { BrokerSetup } from "../brokers/BrokerSetup";
import { AIResearch } from "./AIResearch";
import { PublicChat } from "../chat/PublicChat";
import { useAuth } from "../auth/Auth";
import {
  WorkspaceHome,
  DocumentLibrary,
  AgentTools,
  ReportJobs,
  AccountPage,
  AdminPanel,
} from "../platform";
import "../markets.css";

const links = [
  ["workspace", "My workspace", LayoutDashboard],
  ["markets", "Markets", ChartNoAxesCombined],
  ["watchlist", "Watchlist", Bookmark],
  ["algorithms", "Algorithms", FlaskConical],
  ["ai", "AI Research", Sparkles],
  ["library", "Documents", BookOpenText],
  ["agent", "MCP tools", Settings2],
  ["reports", "Scheduled reports", CalendarClock],
  ["account", "Account", UserRound],
  ["setup", "My setup", WalletCards],
  ["automation", "Automation setup", Settings2],
  ["sources", "Data sources", Database],
  ["paper", "F&O paper terminal", Layers3],
] as const;
const groups = [
  {
    label: "Markets",
    pages: ["markets", "algorithms", "watchlist", "sources", "paper"],
  },
  { label: "Research", pages: ["ai", "agent", "library", "reports"] },
  {
    label: "Workspace",
    pages: ["workspace", "setup", "automation", "account"],
  },
];
const guestPages = new Set([
  "markets",
  "algorithms",
  "sources",
  "agent",
  "setup",
  "paper",
]);
const route = () => window.location.hash.slice(1) || "markets";
export function MarketsApp() {
  const { user, logout, signIn } = useAuth();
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
  const backToStock =
    new URLSearchParams(page.split("?")[1]).get("stock") || "";
  const activeKey = stock ? "markets" : section;
  const active = links.find((i) => i[0] === activeKey) ?? links[1];
  const revision = version + (s?.revision ?? 0);
  const terminalUrl =
    import.meta.env.VITE_TERMINAL_URL ||
    (["127.0.0.1", "localhost", "[::1]"].includes(location.hostname)
      ? "http://127.0.0.1:8100"
      : "");
  const requiresSignIn =
    !user &&
    (section === "admin" ||
      links.some(([key]) => key === section && !guestPages.has(key)));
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
          {groups.map(({ label, pages }) => (
            <div className="marketNavGroup" key={label}>
              <div className="navTitle">{label}</div>
              {pages
                .map((page) => links.find(([key]) => key === page)!)
                .map(([key, title, Icon]) => (
                  <a
                    key={key}
                    className={"navItem " + (active[0] === key ? "active" : "")}
                    href={
                      key === "paper" && terminalUrl ? terminalUrl : "#" + key
                    }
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
              {label === "Workspace" && user?.role === "admin" && (
                <a
                  className={"navItem " + (section === "admin" ? "active" : "")}
                  href="#admin"
                  aria-current={section === "admin" ? "page" : undefined}
                  onClick={() => setMenu(false)}
                >
                  <ShieldCheck size={17} /> Administration
                </a>
              )}
            </div>
          ))}
        </nav>
        <div className="sideBottom">
          <div className="account">
            <span className="avatar">
              <UserRound size={17} />
            </span>
            <div>
              {user ? (
                <a
                  className="platformAccountLink"
                  href="#account"
                  aria-label="Account"
                >
                  <b>{user.name}</b>
                  <small>Account settings</small>
                </a>
              ) : (
                <b>Guest</b>
              )}
              <button
                className="accountSignout"
                onClick={() =>
                  user
                    ? void logout().catch((e) => setError(e.message))
                    : signIn()
                }
              >
                {user ? "Sign out" : "Sign in"}
              </button>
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
            <b>
              {stock
                ? "Stock detail"
                : section === "admin"
                  ? "Administration"
                  : active[1]}
            </b>
          </div>
          <div className="headTools">
            <a href="#setup" className="setupShortcut">
              <Settings2 size={15} /> My setup
            </a>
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
          {requiresSignIn ? (
            <Empty>
              <button className="primary" onClick={signIn}>
                Sign in to open {active[1]}
              </button>
            </Empty>
          ) : section === "paper" ? (
            <section className="card">
              <h1>F&amp;O paper terminal</h1>
              {terminalUrl ? (
                <a className="primary" href={terminalUrl}>
                  Open Delta Desk
                </a>
              ) : (
                <p>
                  Delta Desk is available once a hosted terminal URL is
                  configured.
                </p>
              )}
              {s?.replay && (
                <a className="secondary" href="/?workspace=replay">
                  Open paper replay
                </a>
              )}
            </section>
          ) : section === "workspace" ? (
            <WorkspaceHome />
          ) : section === "library" ? (
            <DocumentLibrary />
          ) : section === "agent" ? (
            <AgentTools onChange={reload} />
          ) : section === "reports" ? (
            <ReportJobs catalog={catalog.data} />
          ) : section === "account" ? (
            <AccountPage />
          ) : section === "admin" ? (
            <AdminPanel />
          ) : section === "setup" ? (
            <BrokerSetup
              isin={/^INE[A-Z0-9]{9}$/.test(backToStock) ? backToStock : ""}
            />
          ) : !s ? (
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
                <AIResearch key={page} initialIsin={backToStock} />
              ) : page === "algorithms" ? (
                catalog.data ? (
                  <Algorithms catalog={catalog.data} s={s} />
                ) : (
                  <Empty>Loading algorithm library…</Empty>
                )
              ) : page === "automation" ? (
                catalog.data ? (
                  <AutomationSetup catalog={catalog.data} />
                ) : (
                  <Empty>Loading setup…</Empty>
                )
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
      <div hidden={menu}>
        <PublicChat />
      </div>
    </div>
  );
}
