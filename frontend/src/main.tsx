import { createRoot } from "react-dom/client";
import { lazy, Suspense } from "react";
import { MarketsApp } from "./market/MarketsApp";
import "./style.css";
import { AuthGate } from "./auth/Auth";
import { PublicChat } from "./chat/PublicChat";

const Replay = lazy(() =>
  fetch("/api/v1/system/health")
    .then((r) => (r.ok ? r.json() : null))
    .then(async (health) =>
      health?.replay_enabled
        ? { default: (await import("./replay/ReplayApp")).App }
        : { default: MarketsApp },
    )
    .catch(() => ({ default: MarketsApp })),
);
const replay =
  new URLSearchParams(location.search).get("workspace") === "replay";
createRoot(document.getElementById("root")!).render(
  <>
    <AuthGate>
      {replay ? (
        <Suspense fallback={<p>Opening paper workspace…</p>}>
          <Replay />
        </Suspense>
      ) : (
        <MarketsApp />
      )}
    </AuthGate>
    <PublicChat />
  </>,
);
