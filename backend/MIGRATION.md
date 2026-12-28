# Python to Node.js migration

The supported launcher is `npm start` from the project root, or `npm start` inside backend.
The running research server and its optional workers use JavaScript ES modules on Node.js 22.13+.
There is no Python subprocess, HTTP proxy to Python, virtualenv or Python package installation in the Node path.

| Module | Responsibility |
| --- | --- |
| `server.js` | CLI, loopback listener, shutdown and optional F&O terminal launch |
| `src/app.js`, `src/routes/`, `src/middleware/` | Express routes, validation, local request protection and OpenAPI docs |
| `src/infrastructure/environment.js` | Automatically load backend/.env and resolve application paths |
| `src/infrastructure/sqlite.js`, `src/market/repository.js` | Built-in SQLite driver, transactions and existing-schema migration |
| `src/market/exchange.js`, `src/market/service.js` | Official CSV/ZIP import, refresh jobs, search, watchlists and ranking |
| `src/market/indicators.js` | Twenty daily indicators and tie-aware percentiles |
| `src/brokers/service.js`, `src/brokers/automation.js` | Saved accounts, verified share handoffs, read-only funds and daily checks |
| `src/ai/research.js`, `src/market/news.js` | Six grounded AI research tasks and news evidence |
| `src/replay/service.js`, `src/replay/market.js` | Isolated fictional replay, reports, paper ledger and deterministic risk gates |
| `src/integrations/upstox-feed.js`, `src/integrations/upstox-snapshot.js` | Read-only Upstox LTPC worker and completed-bar snapshots |

The `/api/v1/market/*` and enabled replay contracts retain their paths and response fields. The health
endpoint additionally reports `runtime: "nodejs"`. OpenAPI remains available at `/openapi.json` and `/docs`.
Financial API prices remain integer paise. Trade export CSV amounts remain decimal INR. Decimal.js and
safe-integer checks keep monetary calculations exact; allocations beyond supported JSON integer precision
are rejected. Two long-running manual automation checks cannot overlap.

SQLite tables and default paths remain compatible. Startup adds the same legacy broker/position columns
only if they are absent. It never replaces the database or imports a fabricated market history.
Use one research server per database. Stop it before a filesystem backup, or use SQLite's backup API.

The fictional replay's exact original Python-seeded OHLCV series is frozen in `src/data/replay.json.gz`,
so existing report cutoffs and paper positions retain their prices. It is loaded only for enabled replay;
it never supplies prices to the real market directory. `src/data/parity.json` contains original calculation,
report and outlook references used by the Node tests. These checked-in data fixtures are self-contained;
no fixture generation step is needed to install, run or test the application.

The original Python backend, virtual environment, launcher, dependency manifests, tests and migration
export script have been removed. Backend source lives in `src/` and Node tests live in `tests-node/`.
The unused Python broker-integration stub has also been removed; the terminal's Node broker adapter
continues to reject unconfigured live operations. The production architecture document under architecture/
is a future-system design, not the deployed local runtime specification.

Verification uses isolated databases, provider mocks, numerical parity fixtures, paper fill/restart and
idempotency tests, and the existing React browser flows against Node. Tests do not spend API credits or
contact live broker balance endpoints. Live account permissions and external provider availability still
require the owner's own credentials and connectivity.
