# Delivery checklist

- [x] 1. Create npm workspaces, the MySQL schema, native SQLite storage and simulated instrument seeds.
- [x] 2. Implement owner registration, session expiration, password changes and responsive navigation.
- [x] 3. Build the dashboard, editable watchlists, instrument search and four underlying option chains.
- [x] 4. Add historical and streaming charts, volume, indicators, depth and reconnect handling.
- [x] 5. Implement order review, idempotent submission, matching, partial fills, modification and cancellation.
- [x] 6. Record the cash ledger, positions, holdings, P&L, partial exits and confirmed exit-all.
- [x] 7. Add effective-dated fees, comparisons, CSV reports, contract-note summaries and risk settings.
- [x] 8. Isolate future Kotak integration, secure the paper API and test execution and access controls.
- [x] 9. Build both applications, start the Windows and Compose configurations, exercise paper trades in Chromium and document launch and recovery.

## Verification on 10 December 2026

| Check | Result |
| --- | --- |
| Research Desk backend | 17 tests passed, including five-slot planning, sequential allocation, balance errors and scheduled checks. |
| Research Desk browser | Desktop and mobile workflows passed, including save, reload, start and pause for a paper plan. |
| Terminal engine | 12 tests passed, covering lots, reservations, fees, rejects, order types, exits, loss limits, idempotency, rollback, candles and the India date boundary. |
| Future broker adapter | The current Node adapter rejects unconfigured order calls with HTTP 501. The former Python stub has been removed. |
| Terminal on Windows | Production frontend and backend built. Chromium passed with native SQLite and an isolated paper account. The separate Vite frontend also served the API through its local proxy. |
| Terminal on Docker | MySQL 8.4 and Redis passed their health checks. Chromium passed against the packaged app with a separate disposable owner. |
| Both terminal browser runs | Registration and login, watchlist creation and search, chart interval, ticket price controls, double-click prevention, two-lot buy, partial exit, exit-all, order history, four CSV fills, brokerage comparison, contract-note import, mobile layout, disconnect/reconnect and offline PWA shell. |
| Security and dependencies | ESLint passed. The npm audit reported zero known vulnerabilities at verification time. Session cookies and CSRF rejection were checked in Chromium. |

The native personal terminal remained unclaimed during verification. Automated trades ran only against newly created QA accounts. Exchange settlement, live fills and brokerage-account connectivity require separate verification before real-money use.
