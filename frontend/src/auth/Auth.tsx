import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { ShieldCheck, ChartNoAxesCombined, LockKeyhole } from "lucide-react";
import { api, setSessionCSRF } from "../http";
import { sendMarket } from "../market/api";
import { PasswordInput } from "../PasswordInput";
import "../platform.css";

export type User = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "user";
};
type Session = {
  user: User | null;
  csrf: string | null;
  needs_setup?: boolean;
  owner_setup_available?: boolean;
};
const Context = createContext<{
  user: User | null;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  signIn: () => void;
}>({
  user: null,
  logout: async () => {},
  refresh: async () => {},
  signIn: () => {},
});
export const useAuth = () => useContext(Context);
const privateRoute = () => {
  const section = location.hash.slice(1).split("?")[0];
  return (
    new URLSearchParams(location.search).get("workspace") === "replay" ||
    [
      "workspace",
      "watchlist",
      "ai",
      "library",
      "agent",
      "reports",
      "account",
      "setup",
      "automation",
      "admin",
    ].includes(section)
  );
};
export function AuthGate({ children }: { children: ReactNode }) {
  const [restricted, setRestricted] = useState(privateRoute);
  const [requested, setRequested] = useState(false);
  const [session, setSession] = useState<Session | null>(null),
    [error, setError] = useState("");
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">(
    new URLSearchParams(location.search).has("reset") ? "reset" : "login",
  );
  const [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [bootstrap, setBootstrap] = useState("");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const accept = (value: Session) => {
    setSessionCSRF(value.csrf || "");
    setSession(value);
  };
  const refresh = async () => {
    const value = await api<Session>("/market/auth/session");
    accept(value);
  };
  useEffect(() => {
    let active = true;
    api<Session>("/market/auth/session")
      .then((value) => {
        if (active) {
          accept(value);
          if (
            value.needs_setup &&
            !new URLSearchParams(location.search).has("reset")
          )
            setMode("register");
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    const expired = () => {
      setSessionCSRF("");
      setSession((s) => (s ? { ...s, user: null, csrf: null } : s));
    };
    window.addEventListener("desk:unauthorized", expired);
    const navigate = () => setRestricted(privateRoute());
    window.addEventListener("hashchange", navigate);
    return () => {
      active = false;
      window.removeEventListener("desk:unauthorized", expired);
      window.removeEventListener("hashchange", navigate);
    };
  }, []);
  async function logout() {
    await sendMarket("/auth/logout", {});
    accept({ user: null, csrf: null });
    setPassword("");
    setMode("login");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (mode === "forgot") {
        const result = await sendMarket<{ message: string }>("/auth/forgot", {
          email,
        });
        setMessage(result.message);
      } else if (mode === "reset") {
        const result = await sendMarket<{ message: string }>("/auth/reset", {
          token: new URLSearchParams(location.search).get("reset"),
          password,
        });
        history.replaceState(null, "", location.pathname + location.hash);
        accept({ user: null, csrf: null });
        setMode("login");
        setPassword("");
        setMessage(result.message);
      } else {
        const value = await sendMarket<Session>(
          "/auth/" + mode,
          mode === "register"
            ? {
                name,
                email,
                password,
                ...(bootstrap ? { bootstrap_token: bootstrap } : {}),
              }
            : { email, password },
        );
        accept(value);
        setPassword("");
        setBootstrap("");
        setRequested(false);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (mode !== "reset" && (session?.user || (!restricted && !requested)))
    return (
      <Context.Provider
        value={{
          user: session?.user ?? null,
          logout,
          refresh,
          signIn: () => setRequested(true),
        }}
      >
        <Fragment key={session?.user?.id ?? "guest"}>{children}</Fragment>
      </Context.Provider>
    );
  return (
    <div className="authShell">
      <section className="authStory">
        <div className="authBrand">
          <ChartNoAxesCombined size={28} /> Stock Intelligence
        </div>
        <div>
          <span className="platformEyebrow">
            YOUR PRIVATE RESEARCH WORKSPACE
          </span>
          <h1>
            Research with context.
            <br />
            Act with control.
          </h1>
          <p>
            Bring your documents, stock screens and AI tools together. Your
            watchlists, conversations and scheduled reports belong to your
            account.
          </p>
        </div>
        <div className="authPromise">
          <ShieldCheck size={20} />
          <span>Personal documents · cited answers · approved actions</span>
        </div>
      </section>
      <section className="authFormPanel">
        <form className="authForm" onSubmit={submit}>
          <LockKeyhole className="authGlyph" size={28} />
          <h2>
            {mode === "register"
              ? "Create your workspace"
              : mode === "forgot"
                ? "Recover your account"
                : mode === "reset"
                  ? "Set a new password"
                  : "Welcome back"}
          </h2>
          <p>
            {mode === "register"
              ? "Create an account for your own research workspace and paper trading practice."
              : "Sign in to continue your research."}
          </p>
          {!session && !error && <p role="status">Checking your session…</p>}
          {mode === "register" && (
            <label>
              Your name
              <input
                autoComplete="name"
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
          )}
          {mode !== "reset" && (
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
          )}
          {mode !== "forgot" && (
            <label>
              Password
              <PasswordInput
                key={mode}
                aria-label="Password"
                autoComplete={
                  mode === "login" ? "current-password" : "new-password"
                }
                required
                minLength={mode === "login" ? 1 : 12}
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <small>
                {mode === "login" ? "" : "Use at least 12 characters."}
              </small>
            </label>
          )}
          {mode === "register" && session?.owner_setup_available && (
            <details
              onToggle={(e) => {
                if (!e.currentTarget.open) setBootstrap("");
              }}
            >
              <summary>Set up the site administrator</summary>
              <label>
                Owner setup code
                <input
                  type="password"
                  autoComplete="off"
                  value={bootstrap}
                  onChange={(e) => setBootstrap(e.target.value)}
                />
              </label>
            </details>
          )}
          {error && (
            <div role="alert" className="platformError">
              {error}
            </div>
          )}
          {message && (
            <div role="status" className="platformSuccess">
              {message}
            </div>
          )}
          <button className="primary" disabled={busy || !session} type="submit">
            {busy
              ? "Please wait…"
              : mode === "register"
                ? "Create account"
                : mode === "forgot"
                  ? "Request reset link"
                  : mode === "reset"
                    ? "Reset password"
                    : "Sign in"}
          </button>
          <div className="authLinks">
            {mode !== "reset" && (
              <a
                href="/"
                onClick={(event) => {
                  if (
                    new URLSearchParams(location.search).get("workspace") ===
                    "replay"
                  )
                    return;
                  event.preventDefault();
                  if (restricted) location.hash = "markets";
                  setRequested(false);
                }}
              >
                Browse markets
              </a>
            )}
            {mode === "login" ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMode("register");
                    setError("");
                  }}
                >
                  Create an account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("forgot");
                    setError("");
                  }}
                >
                  Forgot password?
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMode("login");
                  setError("");
                  setMessage("");
                }}
              >
                Back to sign in
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
