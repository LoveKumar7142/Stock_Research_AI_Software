# Optional research replay screens

The standard frontend opens the Markets workspace. These fictional paper views require an explicitly enabled replay server and `/?workspace=replay`.

Light Research Desk for a single operator, built with React, TypeScript and Vite. The dashboard talks to the Node.js/Express backend via same-origin `/api/v1` requests. Browser state holds navigation and form drafts. The backend owns research runs, risk limits, quotes and paper execution.

## Start

For the combined app, build the frontend once and use [the backend launcher](../backend/README.md). To work on the UI independently, start the backend on port 8000, then in this directory run:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open http://127.0.0.1:5173. Vite proxies API requests to the local backend. To rebuild the standalone web bundle in `dist/`, run `npm.cmd run build`.

## Screens

| Screen | Primary action |
| --- | --- |
| Today | Review breadth, paper equity and the active screen. Select a row to inspect its research brief. |
| Stock Finder | Update the price range, allocation, sector, volume and holding horizon. |
| Research | Inspect current or archived evidence, historical outcomes and cost-adjusted scenarios. Queue eligible simulated entries. |
| Market Outlook | Inspect breadth and historic direction frequencies for the replay basket. |
| Portfolio | Track orders and both holding books. Advance the replay or close a paper position. |
| Automation | Control the replay clock, stop new entries and edit risk limits. |
| Performance | Inspect realized P&L, mark-to-market results and model evaluation status. |
| Activity | Filter the timestamped journal. |
| Data sources | Inspect dataset provenance, read-only Upstox snapshots, headlines, stream health and quote age. |

## Verification

Run `npm.cmd run build` for TypeScript checks and the deployable bundle. With the backend dependencies installed, run `npx.cmd playwright install chromium` once if needed, then `npm.cmd run test:smoke`. The test starts a temporary backend on a free loopback port, uses a new fictional account and checks desktop and mobile interactions. It removes its test ledger when it exits. The optional `DESK_SCREENSHOT_DIR` environment variable saves the two tested layouts.

Page components are in `src/Research.tsx`, `src/Operations.tsx` and `src/App.tsx`. Shared charts and shortlist controls are in `src/ui.tsx`. Contracts and money formatting are in `src/api.ts`.
