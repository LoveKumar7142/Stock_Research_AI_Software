# Stock Intelligence — Implementation Playbook

Version 1.0 — 8 December 2026

How it works, API plan and module-by-module construction checklist.

## 1. What we are building

A private stock research and trading application for one owner. Its main job is to find suitable stocks inside your selected range, explain them with evidence, estimate potential profit and downside, and execute only approved, risk-controlled decisions.

**Simple explanation.** Pehle aap range aur budget set karoge. System market data se candidates nikalega, top five par news research karega, ranking dobara check karega, phir entry conditions aur risk limits pass hone par trade karega. Har step ka record rahega.

**End-to-end flow.** Owner settings → fresh prices and reference data → market outlook → quantitative ranking → up to five candidates → company/news research → revised ranking and scenarios → portfolio/risk gate → paper or live execution → fills, protection, monitoring and daily review.

**Three operating modes.** Research-only shows reports without orders. Paper mode simulates orders and fills. Live mode uses real money only after testing and explicit owner activation. Paper and live need separate deployed credentials and data boundaries, not just a visual toggle.

**What this document gives the builder.** An integration count, a forty-endpoint application API plan, module responsibilities, page-to-backend mapping, data records, an example run and eighteen ordered work packages. The detailed architecture remains the technical reference.

**Status and assumptions.** Version 1.0, 8 December 2026. India/NSE/BSE, liquid cash equities and long-only trading are planning assumptions. Broker, capital, risk values and providers are not selected. This is a construction plan, not working software or a profitability claim.

**Recommended first slice.** Build one complete intraday paper-trading workflow first, then add the long-term model/book. Both are in scope; they require different datasets, horizons and validation. A useful first result is filters → shortlist → sourced research report, before any broker order integration.

## 2. How many external APIs do we need?

Plan for five business integration categories plus one managed owner-login integration: six application integrations in the reference design. This is a capability count, not six mandatory vendors, six endpoints or six calls. A broker may supply several categories; a category may need multiple feeds.

| ID / category | What it supplies | Need / selection rule |
| --- | --- | --- |
| E1 Broker and market data | Auth, instruments, prices/history, orders, fills, funds, positions and holdings. | Required for live trading. Assume market/history bundled only after coverage checks. |
| E2 News feed | Timely company, sector and macro news with timestamps and source links. | Required for the agreed news workflow. Check rights, delay and coverage. |
| E3 Company data/disclosures | Point-in-time financials, official announcements, corporate actions and historical availability. | Required capability for full scope. May be delivered by E1/E2 or a separate licensed provider. |
| E4 AI analysis | Structured extraction, event classification and cited research summaries. | Hosted model API proposed. It does not create trading authority or validated probabilities. |
| E5 Owner notifications | Critical alerts, delivery status and authentication reminders. | Select supported email/push/SMS service(s); two critical channels proposed. |
| E6 Owner identity | Managed login/MFA and owner identity validation. | Recommended reference choice. Broker login is separate from app login. |

**Optional additions.** Add a separate market-data service if E1 cannot meet licensed live/history/adjustment needs. Add a search/retrieval service only if licensed feeds cannot support the required research. That makes up to eight planned application integration categories; additional redundancy is a separate decision.

**Infrastructure is separate.** Cloud storage, secrets/KMS, managed database and observability also have interfaces/SDKs. They are deployment dependencies, not included in the six application integration categories. Keep a procurement register for both groups.

**Avoid buying duplicate services.** Verify whether the chosen broker already provides prices, history, fundamentals or news before purchasing another provider. Upstox currently documents multiple data/trading capabilities, but entitlement and suitability must be checked [S1]. NewsAPI free development access is delayed and not production access [S2].

## 3. What to build: data and prediction

Each module has one clear input and output. Build the data foundation before choosing complex models; an impressive prediction on incorrect historical data is not useful.

**M01 Owner settings — backend + frontend.** Build saved search profiles: exchange, price range, sectors, liquidity, budget and holding period. Version changes and validate ranges. Input: owner choices. Output: profile_version. Done: identical profile versions reproduce eligibility, and invalid inputs are rejected.

**M02 Provider adapters — backend/integration.** Build typed adapters for prices, news, company data and broker operations. Normalize identifiers/errors and respect entitlements/rate limits. Input: permitted provider responses. Output: internal records. Done: provider fixtures and outage/retry behavior pass; secrets never reach the browser.

**M03 Market-data pipeline — data engineer.** Build instrument master, session calendar, historical imports, live feed, gap detection and completed bars. Record event/arrival/availability times. Input: E1 or optional data service. Output: verified bars and fresh quotes. Done: stale/gapped data cannot authorize entries.

**M04 Features and eligibility — quant/data.** Build versioned return, volume, volatility, liquidity and fundamental features. Apply owner filters and exclusions before ranking. Input: point-in-time datasets and profile. Output: feature manifest plus eligible universe. Done: no future/revised information leaks into earlier decisions.

**M05 Market outlook — quant/ML.** Build benchmark-specific bullish/neutral/bearish estimates for a stated horizon. Keep observed current pressure separate from predicted direction. Input: market features. Output: timestamped outlook with uncertainty/expiry. Done: calibration and chronological evaluation are reported; weak signals can abstain.

**M06 Ranking and scenarios — quant/ML.** Compare simple momentum/quality/value or intraday baselines with tested models. Return up to five research candidates. Estimate entry/exit scenarios and downside, with probabilities only if validated. Input: features, horizon and strategy version. Output: ranked candidates and forecast records. Done: results beat or fail predefined baselines honestly after costs.

**Important boundary.** Algorithms and numerical models run inside our software. We do not need to buy a separate API for RSI, momentum, ranking or every strategy. The AI service summarizes/extracts news; it is not a ready-made reliable stock-prediction API.

## 4. What to build: research and execution

The shortlist is a research queue, not five automatic purchases. Research can reject a stock, and final execution has a separate deterministic risk gate.

**M07 Evidence research — backend + AI/quant.** Retrieve news/disclosures for the candidates and owned holdings, deduplicate stories, match companies and preserve source times. Ask for supporting and opposing evidence. Input: candidate IDs, E2/E3 and a bounded research task. Output: cited structured report, freshness and reason codes. Done: factual claims trace to sources; old news is not counted as new.

**M08 Final decision controller — quant/backend.** Combine approved quantitative rules with reviewed research features or explicit veto rules. Resolve conflicting strategies and reject stale reports. Input: model result, research, profile and current entry conditions. Output: WAIT, REJECT or intent proposal. Done: no arbitrary LLM confidence score can authorize an order.

**M09 Risk and reservations — backend.** Build account/book limits, stop-distance sizing, available-funds checks, pending-order reservations and fresh-state gates. Input: proposal and reconciled account. Output: approved bounded intent or reasoned rejection. Done: concurrent proposals cannot overspend or exceed aggregate risk.

**M10 Broker gateway — integration/backend.** Build one account writer with durable attempts, correlation tags, acknowledgement/fill tracking and unknown-order reconciliation. Input: approved intent. Output: broker order/execution records. Done: timeout-after-acceptance cannot create a duplicate entry; acknowledgement is never shown as a fill [S3].

**M11 Position protection — backend.** Build stops, target/time exits, partial-fill handling, cancellation races and permitted square-off. Prefer verified broker-held protection. Input: actual fills and outstanding orders. Output: protected remaining quantity or explicit degraded state. Done: rejected/unknown exits are visible and cannot produce an unintended short position.

**M12 Audit and operations — platform/backend.** Build alerts, balanced financial journal, activity history, model/report lineage, health checks, backups and recovery. Input: every transition and provider update. Output: traceable records and owner alerts. Done: an operator can explain any decision and recover without replaying an unknown order.

**Credential boundary.** Only the live execution gateway reads the trading token. Research, training and browser cannot place orders. A dedicated official-login callback may exchange/store credentials securely; it cannot expose them in responses, prompts or logs.

## 5. What UI pages need to do

Visual concepts already exist, but the final visual direction has not been selected. The following functional page contract can guide development independently of colour/theme.

| Page | What the owner sees or does | Backend dependency |
| --- | --- | --- |
| Setup / connection | Connect providers, verify owner login, choose research/paper mode. | M01/M02; APIs 1–7 |
| Today | Market context, saved profile, top-five status and next action. | M05–M08; APIs 7, 13–20 |
| Stock Finder | Price/budget/sector filters, exclusions and saved profiles. | M01/M04; APIs 8–10, 13, 16, 39 |
| Stock Research | Reasons, counterevidence, source links, target/stop and net scenarios. | M06/M07; APIs 17–18, 33 |
| Market Outlook | Named benchmark, horizon, current signals and uncertainty. | M05; APIs 19–20 |
| Portfolio / Orders | Owned quantity, filled/open orders, P&L and protection state. | M09–M11; APIs 21–24 |
| Automation & Risk | Limits, readiness, approved model and explicit live activation. | M08–M11; APIs 7, 11–12, 25–30, 35–36 |
| Activity / audit | Run/order timeline, failed actions and decision evidence. | M12; APIs 14–15, 30, 32–33 |
| Performance | Actual net results, baselines, drawdown and forecast quality. | M06/M12; APIs 31, 35, 40 |
| Settings / alerts | Connection health, channels, data quality and privacy. | M02/M12; APIs 3–6, 34, 37–38, 40 |

**State design is mandatory.** Every page needs loading, empty, partial, stale, failed and normal states. Distinguish paper/live and submitted/filled/protected. A report with missing data must show WAIT, not a convincing empty confidence badge.

**Emergency actions remain distinct.** Halt new entries, cancel entry orders and liquidate selected owned positions are separate actions. Show requested versus applied/filled status. A successful HTTP response does not mean every position was closed.

**Frontend rule.** The UI calls our backend only. It never stores broker API keys, sends order requests directly to a broker or computes the authoritative risk decision. Live updates use one authenticated application WebSocket connection.

## 6. Internal API plan: 1–20

Forty proposed REST endpoints in total, plus one authenticated WebSocket /events for dashboard updates. These are APIs we build, not forty purchased services. Authentication-provider endpoints, broker endpoints and cloud SDK calls are not part of this internal count.

| ID | Method and route | Purpose |
| --- | --- | --- |
| 1 | GET /session | Owner session and role |
| 2 | POST /logout | End owner application session |
| 3 | GET /integrations | Provider connection state; never secrets |
| 4 | POST /integrations/{id}/connect | Start approved provider authorization |
| 5 | GET /integrations/broker/callback | Validate broker auth result; store token securely |
| 6 | POST /integrations/{id}/disconnect | Disconnect safely; block entries if required |
| 7 | GET /readiness | Data, auth, models and risk readiness |
| 8 | GET /profiles | List saved search profiles |
| 9 | POST /profiles | Create validated search profile |
| 10 | POST /profiles/{id}/versions | Create a new profile version |
| 11 | GET /risk-config | Current limits and version |
| 12 | PUT /risk-config | Create reviewed replacement version; no silent override |
| 13 | POST /research-runs | Request idempotent research run |
| 14 | GET /research-runs | List historical research runs |
| 15 | GET /research-runs/{id} | Progress, cutoffs, errors and expiry |
| 16 | GET /research-runs/{id}/candidates | Initial and final top-five ranking |
| 17 | GET /stocks/{id}/research | Evidence, opposing findings and freshness |
| 18 | GET /stocks/{id}/forecast | Scenarios, horizon, costs and calibration |
| 19 | GET /market/outlook | Benchmark-specific outlook and horizon |
| 20 | GET /market/health | Price feed age, gaps and session |

**Contract rules.** All reads enforce owner access. Mutations validate input, use command/idempotency IDs and audit changes. Config updates create a version with concurrency checks. Long actions return an operation/run ID. /events is throttled for UI use; it is not an order command stream. Routes are a proposed implementation contract, not already working endpoints.

## 7. Internal API plan: 21–40

Forty proposed REST endpoints in total, plus one authenticated WebSocket /events for dashboard updates. These are APIs we build, not forty purchased services. Authentication-provider endpoints, broker endpoints and cloud SDK calls are not part of this internal count.

| ID | Method and route | Purpose |
| --- | --- | --- |
| 21 | GET /portfolio | Combined account and book summary |
| 22 | GET /positions | Owned quantities, marks and protection |
| 23 | GET /orders | Broker order list with actual statuses |
| 24 | GET /orders/{id} | Order attempts, fills and status history |
| 25 | GET /automation | Mode, approved strategy and entry permission |
| 26 | POST /live-activations | Explicit capped live activation after gates |
| 27 | POST /controls/halt | Persist entry halt; report in-flight requests |
| 28 | POST /controls/cancel-entries | Request cancellation of pending entries |
| 29 | POST /controls/liquidate | Request close-only action on selected owned exposure |
| 30 | GET /operations/{id} | Requested/applied/partial/failed operation state |
| 31 | GET /performance | Observed results, baselines and forecast quality |
| 32 | GET /activity | Research, config and trading activity |
| 33 | GET /decisions/{id}/audit | Full input-to-fill decision lineage |
| 34 | GET /system/health | Owner-visible service/backup/heartbeat health |
| 35 | GET /models | Approved bundles and evaluation summaries |
| 36 | POST /model-promotions | Review and promote compatible model bundle |
| 37 | GET /notifications | Alert history and delivery receipts |
| 38 | PUT /notification-settings | Version owner channel and severity settings |
| 39 | GET /instruments | Eligible instruments and symbol mappings |
| 40 | GET /data-quality | Completeness, corrections and coverage |

**Contract rules.** All reads enforce owner access. Mutations validate input, use command/idempotency IDs and audit changes. Config updates create a version with concurrency checks. Long actions return an operation/run ID. /events is throttled for UI use; it is not an order command stream. Routes are a proposed implementation contract, not already working endpoints.

## 8. One example: from range to trade

All values below are invented examples. They explain software behavior and are not a stock recommendation, an accuracy claim or your agreed trading limits.

**1 — Owner profile.** You choose intraday, eligible cash stocks, share price ₹100–₹500 and an illustrative ₹50,000 budget. The profile is saved with an ID/version. The system does not trade merely because money is available.

**2 — Data and shortlist.** Fresh prices/history generate features. The algorithm finds up to five candidates, then news research downgrades two. Three remain research-qualified; none is an order yet. Missing/contradictory evidence can leave zero candidates.

**3 — Forecast and entry.** A fictional stock has an actual/assumed entry of ₹248.60, target ₹254.40 and planned stop ₹245.10. A forecast specifies target-touch versus closing-return semantics and expiry. The controller waits for its approved entry condition.

**4 — Risk and quantity.** For illustration, the final quantity is 20 shares after all account/risk checks. Approximate entry notional is ₹4,972.00, excluding costs/reservation buffer. Live permitted quantity may be smaller or zero. Pending orders also consume capital/risk.

**5 — Potential outcome.** At the example target, gross P&L = 20 × (254.40 − 248.60) = ₹116.00. Assuming ₹16.00 round-trip charges/execution-cost allowance not already included in fills, estimated net profit is ₹100.00. Actual costs depend on provider/product and must be calculated, not fixed at ₹16.

**6 — Downside and execution.** At the planned stop price, gross loss is 20 × (248.60 − 245.10) = ₹70.00; with the same illustrative ₹16 allowance, loss is ₹86.00. Gaps and poor fills can make it larger. If the broker acknowledges but fills only 8 shares, protect 8, not the requested 20.

**7 — Review.** Store original forecast, cited research, risk decision, actual attempts/fills, costs and exit reason. Compare predicted with realized outcomes without rewriting the original prediction. No reliable daily maximum profit is claimed.

## 9. Build order and responsibilities

Roles below describe responsibilities, not a requirement to hire a large team. One developer can cover several roles; a quant/data reviewer and an independent review of financial controls remain valuable.

| Work | Deliverable and owner | Depends on |
| --- | --- | --- |
| W01 | Domain contracts and environments — Backend + platform | None |
| W02 | Owner login and provider capability spike — Integration + platform | W01 |
| W03 | Database, object storage and audit — Backend + data | W01 |
| W04 | Instruments, calendar and history — Data engineer | W02/W03 |
| W05 | Live feed and bar pipeline — Data engineer | W04 |
| W06 | Profiles and Finder UI — Frontend + backend | W01/W03/W04 |
| W07 | Features and baseline models — Quant/ML | W04/W05/W06 |
| W08 | News/disclosure evidence pipeline — Backend + research | W02/W03 |
| W09 | Outlook, ranking and scenarios — Quant/ML | W07 |
| W10 | Today and Research pages — Frontend + backend | W06/W08/W09 |
| W11 | Risk config, ledger and reservations — Backend | W03/W09 |
| W12 | Decision and paper broker engine — Backend + quant | W08/W09/W11 |
| W13 | Live broker adapter and reconciliation — Integration/backend | W02/W11/W12 |
| W14 | Protection, emergency and Orders UI — Backend + frontend | W12/W13 |
| W15 | Performance, alerts and health — Backend + frontend/platform | W10/W12 |
| W16 | HA, backups and security qualification — Platform + QA | W03/W13/W14/W15 |
| W17 | Paper qualification and capped pilot — Owner + quant + QA | W10–W16 |
| W18 | Long-term book and expansion — Data + quant + backend | W17 + E3 coverage |

**First reviewable milestone.** W01–W10 deliver the main prediction/research product. W11–W15 add controlled paper/broker workflows. W16–W17 establish readiness for a limited pilot; W18 adds the second horizon. Do not build the entire UI first and discover missing data later.

**Detailed handoff.** The matching work-breakdown CSV includes an explicit acceptance criterion for each work package. Estimates/dates follow the provider capability spike and chosen team; none are invented here.

## 10. Data records and failure flow

Keep operational truth in PostgreSQL, large historical datasets/artifacts in private object storage, and current quote caches rebuildable. A cache or generated narrative is never the account ledger.

| Record group | What must be stored |
| --- | --- |
| Configuration | Owner, provider references, profile/risk/model versions, environment and book. |
| Market and reference | Stable instrument IDs, calendars, bars, timestamps, corrections, corporate actions and coverage. |
| Research and prediction | Run IDs, feature/data manifest, original rankings, evidence URLs/spans, model versions, horizon, expiry and calibration status. |
| Trading | Intent/attempt IDs, risk decisions, reservations, broker order IDs, deduplicated fills, pending sells and protection status. |
| Accounting and operations | Balanced cash/cost journal, quantity subledger, reconciliations, audit events, alerts and delivery receipts. |

**If news or prices fail.** Mark the affected information stale/incomplete and block dependent entries. Do not invent a report. Existing positions retain broker-held protection and gateway management where available.

**If an order times out.** Mark UNKNOWN; preserve reserved funds and reconcile broker orders/trades. Never assume failure and send again. A late accepted order can create double exposure if retried blindly.

**If a stop is rejected.** Show uncovered exposure, block new entries, reconcile the actual quantity and apply the pre-agreed recovery action. Do not show protected merely because a stop request was sent.

**If the server/database fails.** Halt new dispatch. Use tested backup/reconciliation recovery. A standby can trade only after the old writer is positively fenced. Database recovery alone does not establish the current broker position.

**Same stock across horizons.** Initially one economic instrument belongs to one book at a time. Separate intraday/investment reporting does not mean the broker maintains independent holdings for both strategies.

## 11. Production gates and open decisions

Production-ready means the behavior has been demonstrated under realistic data, costs and failures. It is not established by having all pages or connecting an API key.

**Gate A — data and contracts.** Verify provider rights, instrument mappings, temporal data, calendars, historical coverage and callback authenticity. Confirm broker-approved account eligibility, static egress, order types/rate limits and holdings-sale authorization. Personal use is not a universal exemption [S4].

**Gate B — quantitative evidence.** Define label/horizon and acceptance criteria before the final test. Use chronological validation, costs, uncertainty, drawdown, calibration and simple baselines. No arbitrary promised accuracy or guaranteed return.

**Gate C — paper behavior.** Require both sufficient time and independent event/trade samples. Test partial fills, stale feeds, duplicate updates, unknown orders, conflicting strategies, gaps and exits. A realistic paper engine is not a guarantee of live fills.

**Gate D — operational readiness.** Test secret isolation, paper/live separation, security, backups, restore, emergency controls and fenced failover. Only one execution writer holds live authority. Document owner response availability.

**Gate E — owner activation.** Set actual capital/risk limits, approved model and broker capabilities. Explicitly enable a capped pilot only after the gates pass. Expanding capital or adding a new strategy requires evidence and a recorded decision.

**Decisions still needed.** Country/exchange; broker; first horizon; price/universe filters; account capital and risk limits; monthly/development budget; news/company data/AI providers; alert channels; retention and uptime needs. Useful research/paper work can begin while these are resolved.

**What is not built yet.** This guide defines work and interfaces. The forty routes, six integration categories, model results and production controls are proposed, not implemented or tested services. The visual direction also remains unselected. Detailed architecture documents provide the implementation constraints.

- S1: [Upstox developer overview](https://upstox.com/developer/api-documentation/)
- S2: [NewsAPI production/development restrictions](https://newsapi.org/pricing)
- S3: [Kite order APIs and executions](https://kite.trade/docs/connect/v3/orders/)
- S4: [NSE self-developed retail algo eligibility, November 2026](https://nsearchives.nseindia.com/content/circulars/INSP77559.pdf)