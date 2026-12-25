import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, NavLink, Navigate, useLocation } from "react-router-dom";
import { Provider, useDispatch, useSelector } from "react-redux";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  House,
  Bookmark,
  ListOrdered,
  Wallet,
  Settings2,
  Menu,
  Layers3,
  SunMoon,
  ArrowUpRight,
} from "lucide-react";
import {
  Context,
  store,
  qc,
  request,
  useData,
  sessionToken,
  useStream,
  sign,
  pct,
  sidebar,
  theme,
  Load,
  type Session,
  type Instrument,
  type TicketInit,
} from "./services";
import { Trading } from "./Trading";
import { Home, Watchlist, Chain, Details } from "./Markets";
import { Orders, Portfolio } from "./Books";
import { Settings } from "./Settings";
import "./style.css";
const tabs = [
  ["/", "Home", House],
  ["/watchlist", "Watchlist", Bookmark],
  ["/orders", "Orders", ListOrdered],
  ["/portfolio", "Portfolio", Wallet],
  ["/more", "More", Settings2],
] as const;
function App() {
  const [session, U] = useState<Session | null>(null),
    [ready, R] = useState(false),
    [boot, B] = useState(false),
    [issue, E] = useState("");
  const dark = useSelector((s: ReturnType<typeof store.getState>) => s.dark);
  function signed(s: Session | null) {
    sessionToken(s);
    U(s);
    if (!s) qc.clear();
  }
  async function load() {
    try {
      E("");
      const b = await request("bootstrap");
      B(b.setup);
      if (!b.setup) {
        try {
          signed(await request<Session>("me"));
        } catch {
          signed(null);
        }
      }
    } catch (e) {
      E((e as Error).message);
    } finally {
      R(true);
    }
  }
  useEffect(() => {
    void load();
    const end = () => signed(null);
    window.addEventListener("session-expired", end);
    return () => window.removeEventListener("session-expired", end);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  if (!ready) return <Load />;
  if (issue)
    return (
      <div className="login">
        <h1>Delta Desk</h1>
        <p>{issue}</p>
        <button onClick={load}>Reconnect</button>
      </div>
    );
  return session ? (
    <Terminal
      session={session}
      logout={async () => {
        try {
          await request("logout", "POST", {});
        } finally {
          signed(null);
          B(false);
        }
      }}
    />
  ) : (
    <Login
      create={boot}
      done={(s) => {
        signed(s);
        B(false);
      }}
    />
  );
}
function Login({ create, done }: { create: boolean; done: (s: Session) => void }) {
  const [login, L] = useState(""),
    [password, P] = useState(""),
    [err, E] = useState(""),
    [busy, B] = useState(false);
  return (
    <main className="login">
      <div className="brand">
        <img src="/mark.svg" alt="" />
        Delta Desk
      </div>
      <div className="panel">
        <small>PAPER TRADING TERMINAL</small>
        <h1>{create ? "Create owner account" : "Sign in"}</h1>
        <p>
          {create
            ? "Choose a local login to open your simulated ₹1,00,000 trading account."
            : "Open your personal paper trading desk."}
        </p>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            B(true);
            E("");
            try {
              done(await request<Session>(create ? "register" : "login", "POST", { login, password }));
            } catch (e) {
              E((e as Error).message);
            } finally {
              B(false);
            }
          }}
        >
          <label>
            Username
            <input
              autoComplete="username"
              required
              minLength={2}
              value={login}
              onChange={(e) => L(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              type="password"
              autoComplete={create ? "new-password" : "current-password"}
              minLength={12}
              required
              value={password}
              onChange={(e) => P(e.target.value)}
            />
          </label>
          {create && <small>Use at least 12 characters.</small>}
          {err && (
            <p role="alert" className="error">
              {err}
            </p>
          )}
          <button className="primary" disabled={busy}>
            {create ? "Create account" : "Sign in"}
          </button>
        </form>
      </div>
      <a href="http://127.0.0.1:8000/">Research Desk ↗</a>
    </main>
  );
}
function Terminal({ session, logout }: { session: Session; logout: () => void }) {
  const list = useData<Instrument[]>("instruments"),
    instruments = list.data || [],
    online = useStream(
      session,
      instruments.map((i) => i.id),
    );
  const [order, T] = useState<TicketInit | null>(null),
    [detail, D] = useState<Instrument | null>(null),
    [message, M] = useState("");
  const dispatch = useDispatch(),
    collapsed = useSelector((s: ReturnType<typeof store.getState>) => s.collapsed),
    location = useLocation();
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => M(""), 5000);
    return () => clearTimeout(t);
  }, [message]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname]);
  const nav = (mobile: boolean) => (
    <nav
      aria-label={mobile ? "Mobile navigation" : "Desktop navigation"}
      className={mobile ? "bottomNav" : "sideNav"}
    >
      {tabs.map(([url, name, I]) => (
        <NavLink key={url} to={url} end={url === "/"} title={name}>
          <I size={18} />
          <span>{name}</span>
        </NavLink>
      ))}
      {!mobile && (
        <NavLink to="/chain" title="Option chain">
          <Layers3 size={18} />
          <span>Option chain</span>
        </NavLink>
      )}
    </nav>
  );
  return (
    <Context.Provider value={{ session, logout, instruments, online, ticket: T, details: D, toast: M }}>
      <div className={"shell " + (collapsed ? "collapsed" : "")}>
        <aside>
          <div className="brand">
            <img src="/mark.svg" alt="" />
            <span>Delta Desk</span>
          </div>
          {nav(false)}
          <a className="researchLink" href="http://127.0.0.1:8000/">
            <ArrowUpRight size={16} />
            <span>Research Desk</span>
          </a>
        </aside>
        <div className="body">
          <header className="top">
            <button
              className="icon collapse"
              aria-label="Toggle sidebar"
              onClick={() => dispatch(sidebar())}
            >
              <Menu size={19} />
            </button>
            <div className="indices">
              {["NIFTY", "BANKNIFTY", "SENSEX"].map((id) => {
                const i = instruments.find((x) => x.id === id);
                return i ? (
                  <button key={id} onClick={() => D(i)}>
                    <b>{i.symbol}</b>
                    <span>
                      {Number(i.price).toLocaleString("en-IN", { maximumFractionDigits: 2 })}{" "}
                      <em className={pct(i) >= 0 ? "up" : "down"}>
                        {sign(Number(i.price) - Number(i.prev))} ({sign(pct(i))}%)
                      </em>
                    </span>
                  </button>
                ) : (
                  <small key={id}>{id}</small>
                );
              })}
            </div>
            <button className="icon" aria-label="Change theme" onClick={() => dispatch(theme())}>
              <SunMoon size={18} />
            </button>
          </header>
          <div className="marketStatus">
            <b>Paper mode</b>
            <span>Simulation session</span>
            <span className={online ? "up" : "down"}>{online ? "● Connected" : "○ Disconnected"}</span>
            <LinkChain />
          </div>
          <main className="content">
            {list.error ? (
              <Load error={list.error} />
            ) : (
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/watchlist" element={<Watchlist />} />
                <Route path="/orders" element={<Orders />} />
                <Route path="/portfolio" element={<Portfolio />} />
                <Route path="/more" element={<Settings />} />
                <Route path="/chain" element={<Chain />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            )}
          </main>
        </div>
        {nav(true)}
        {detail && <Details instrument={detail} close={() => D(null)} />}{" "}
        {order && <Trading init={order} close={() => T(null)} />}{" "}
        {message && (
          <div role="status" className="toast">
            {message}
            <button aria-label="Dismiss notification" onClick={() => M("")}>
              ×
            </button>
          </div>
        )}
      </div>
    </Context.Provider>
  );
}
function LinkChain() {
  return <NavLink to="/chain">Option chain ↗</NavLink>;
}
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </Provider>,
);
if ("serviceWorker" in navigator && import.meta.env.PROD)
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
