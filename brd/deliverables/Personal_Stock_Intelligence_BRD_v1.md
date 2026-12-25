# Personal Stock Intelligence BRD
Business Requirements Document
1.0 — Draft for owner review
8 December 2026

## 1. Purpose and business objectives

Build a private, single-user stock research and trading system for a part-time trader. Its primary purpose is to identify and explain attractive stock opportunities within user-defined filters. Automated execution is a downstream capability, governed by tested rules and explicit risk limits.


**Business need.** The owner currently trades intraday and holds stocks for the long term. Manual screening, market monitoring and news research take time and may produce inconsistent decisions. The system should bring these activities into one repeatable workflow.


**Agreed end-state.** User filters → market outlook → algorithmic ranking → up to five research candidates → deep news and company research → revised final ranking → profit and risk estimates → risk checks → automated orders → monitoring and review.


**Objectives.** Reduce daily research effort; produce traceable stock rankings; estimate opportunities and downside over clearly defined horizons; enforce consistent capital and loss controls; automate validated decisions and maintain a complete audit trail.


**Meaning of best stock.** Best means the strongest eligible opportunity under the chosen objective, horizon, uncertainty and trading costs. It does not mean the largest possible price rise. An empty shortlist or no-trade decision is a valid result.


**Document status.** This BRD captures agreed capabilities and proposed implementation controls. India/NSE/BSE is a planning assumption, not yet confirmed. Broker, capital, budget, exact strategies and numerical risk limits remain open. No live trading is authorized by this document.


**Ownership.** The user is the business owner and sole account operator. Development is responsible for implementation, testing and evidence. The selected broker controls API access, eligible order types and account-level restrictions. Data providers control permitted data use.

## 2. Scope, priorities and operating modes

Both intraday trading and long-term stock selection are in the end-state scope. Each must use separate horizons, models, evaluation and capital allocation. The first implementation should focus on one horizon, selected by the owner.

- **BR-01 — Must.** Support one owner and the owner's own broker account; provide no public tips, client-account management or strategy marketplace.
- **BR-02 — Must.** Offer research-only, paper-trading and live modes. Clearly label mode everywhere and prevent paper activity from reaching the live broker.
- **BR-03 — Must.** Support configurable screening, algorithmic ranking, top-five research, market outlook, scenario estimates and explanations.
- **BR-04 — Must.** Support automated entries and exits after validation and owner activation, within approved broker capabilities and configured risk limits.
- **BR-05 — Must.** Maintain separate intraday and long-term portfolios, accounting and exit policies. Do not silently convert an unsuccessful intraday position into an investment.
- **BR-06 — Should.** Allow dashboard and mobile-accessible alerts, saved filter profiles and downloadable research/trade history.

**Initial proposed boundary.** Start with liquid listed cash equities and long positions. Overnight shorts, derivatives, leverage and multi-broker routing require separate scope decisions. Intraday short selling may be added only where the broker supports it and its risks have been tested.


**Excluded promises.** Guaranteed returns, exact daily maximum profit, perfect market direction, unrestricted use of all strategies and permanent unattended operation are outside scope. Ultra-low-latency/high-frequency trading is not an initial objective.


**Critical dependencies.** Official broker API, licensed market data, adequate historical coverage, timely news/announcements, hosting and network reliability, and applicable exchange/broker onboarding. Account authentication may still require owner action.

## 3. Filters and stock selection

The owner defines the search universe. Filters determine eligibility; algorithms rank eligible stocks. Deep research then challenges the shortlist rather than merely producing reasons to buy it.

- **FR-01 — Must.** Let the owner set exchange, stock-price range, investment/trade budget, holding period, sectors and exclusions. Include optional market-cap, liquidity, volatility and financial filters where data permits.
- **FR-02 — Must.** Validate minimum/maximum ranges, available budget and incompatible settings. Save named profiles and record the profile version used for each run.
- **FR-03 — Must.** Exclude stale, suspended, unsupported or insufficiently liquid instruments using documented eligibility rules. Show the reason for each exclusion.
- **FR-04 — Must.** Rank eligible stocks using a versioned, tested strategy set. Return up to five initial candidates with component scores and timestamps; never pad the list with weak candidates.
- **FR-05 — Must.** After research, retain, downgrade or reject candidates. Replacements must pass the same research and risk checks. Preserve the before/after ranking and reasons.
- **FR-06 — Must.** Resolve conflicting strategy signals through one portfolio controller. Record active strategies and avoid duplicate or contradictory orders.
- **FR-07 — Should.** Offer optional sector-diversification and correlation limits so five similar stocks do not create an unintended concentrated bet.

**Research candidates, not selected winners.** Intraday candidates include unusual-volume opening-range breakouts, relative strength and trend continuation. Long-term candidates include momentum, profitability/quality and valuation. These are hypotheses for comparison, not established profitable rules for this account.


**Acceptance examples.** A profile limited to a specified price range produces no out-of-range candidates at the eligibility timestamp. If only two candidates pass, the result contains two. Identical inputs and model versions reproduce the same ranking. A rejected stock cannot be ordered by a stale earlier shortlist.

## 4. Market outlook and profit estimates

Predictions must specify what is being forecast, for which instrument and over which period. Observed market pressure, future direction, target touch and closing return are different outputs.

- **FR-08 — Must.** Estimate bullish, bearish or sideways conditions for a named benchmark and horizon. Use permitted breadth, sector, price/volume, volatility and news inputs; use order flow only when suitable data is available.
- **FR-09 — Must.** Show outlook timestamp, expiry, supporting signals and uncertainty. Distinguish measured current pressure from a forecast. Abstain when evidence is weak or data unavailable.
- **FR-10 — Must.** For each stock, show proposed entry range, downside/base/upside scenarios, forecast horizon and estimated probability where validation supports it. Separate target-touch probability from closing-price forecasts.
- **FR-11 — Must.** Estimate gross and net profit/loss for the permitted quantity, including the applicable charge schedule and assumed execution costs. Label estimates and show cost assumptions.
- **FR-12 — Must.** Treat potential daily upside as a scenario or forecast quantile, never as a guaranteed or mathematically established maximum. Model gaps and downside as well as favourable outcomes.
- **FR-13 — Must.** Expire forecasts at their defined horizon or invalidation condition. New forecasts must not silently rewrite the original forecast used for performance evaluation.

**Mathematical definitions.** For a long position, gross scenario P&L = quantity × (scenario exit price − actual/assumed entry price). Net P&L subtracts estimated fees, taxes and execution costs without double-counting slippage already included in fills. Expected net P&L weights possible net outcomes by validated probabilities; a large upside target alone is insufficient.


**Probability and market interpretation.** A model score is not automatically a probability. Report probability calibration on unseen data. Every completed trade has both a buyer and a seller; buying/selling pressure describes price-setting activity. India VIX measures expected volatility rather than directional certainty [S1].


**Acceptance examples.** Every forecast includes an as-of time, horizon and model version. Quantity changes recalculate monetary estimates. Missing probability validation displays 'unvalidated' rather than an invented percentage. No outlook directly bypasses risk checks.

## 5. News research and decision evidence

The research stage should actively search for evidence against a candidate, including information that contradicts its technical signal. It must preserve when information became available so later knowledge cannot leak into historical evaluation.

- **FR-14 — Must.** Collect legally accessible company announcements, results and licensed news. Record publisher, source URL, publication time, first-seen time and affected company identifiers.
- **FR-15 — Must.** Deduplicate syndicated stories and distinguish new events from old reports. Identify event type, relevance, positive/negative implications and uncertainty.
- **FR-16 — Must.** Research each candidate's catalyst, counterarguments, sector context, scheduled events and material risks. Show what evidence supports or weakens the trade and whether the catalyst may already be reflected in price.
- **FR-17 — Must.** Separate sourced facts, model interpretations and unresolved claims. An unsupported claim cannot be presented as confirmed. Missing news must not be interpreted as positive news.
- **FR-18 — Must.** Keep AI analysis separate from order authority. Retrieved news is untrusted content and cannot change system instructions, reveal credentials or issue orders.
- **FR-19 — Must.** Apply research freshness and material-event rules before entry. Material adverse evidence must trigger the configured review, rejection or risk action with a recorded reason.

**Candidate report.** Display symbol/company, current rank, filter profile, active signal, market context, supporting and opposing evidence with links, entry conditions, forecast scenarios, quantity, costs, risk limits, invalidation conditions and buy-candidate/wait/reject status.


**News service dependency.** Provider selection must check timeliness, exchange/company coverage, permitted storage and automated-analysis rights. Free development feeds may be delayed or prohibit internal production use; NewsAPI is one example [S2]. No production feed has been selected.


**Acceptance examples.** Each material factual claim links to retrieved evidence. Duplicate articles do not count as independent confirmation. A news item published after a historical decision cannot influence it. A malicious instruction embedded in an article cannot cause an order or expose a secret.

## 6. Risk controls and automated trading

The end-state is automated execution of validated decisions. A deterministic risk layer must approve every order. Risk limits reduce exposure but cannot guarantee a maximum realized loss during gaps, illiquidity or operational failure.

- **FR-20 — Must.** Require an explicit live-mode activation and a complete risk profile. Enforce maximum capital, per-position risk, daily realized-plus-unrealized loss, open positions, exposure and order-rate limits.
- **FR-21 — Must.** Calculate quantity from available funds and risk constraints. For a long position, stop-distance sizing is capped by affordable quantity, liquidity and portfolio limits; include a cost allowance and reject invalid stop distances.
- **FR-22 — Must.** Support configured stop-loss, profit-taking, optional trailing exit, time exit and intraday square-off. Long-term holdings must use their own exit policy. Use only permitted broker order types.
- **FR-23 — Must.** Track order intent, submission, acknowledgement, rejection, partial/full fill, cancellation and unknown status. Use unique intent identifiers and reconcile broker state before retrying uncertain submissions.
- **FR-24 — Must.** Match protective exits to actual filled quantity. Detect missing/rejected protection and follow a predefined recovery policy. Prefer broker/exchange-held protection where supported; disclose dependence on local software otherwise.
- **FR-25 — Must.** Provide separate emergency actions: stop new entries, cancel pending entries, and request liquidation of eligible positions. Show completion/failure; never imply a halt guarantees all positions are closed.
- **FR-26 — Must.** On stale data, lost connectivity, breached limits or inconsistent positions, block new entries, preserve monitoring where possible, reconcile and alert the owner. Never blindly resubmit orders.

**Acceptance examples.** A breached daily limit prevents further entries. A partial fill never creates an exit larger than the position. Restart after an uncertain submission does not create a second order. Disconnect and gap scenarios are tested. Stop triggers do not promise exact execution prices [S3].


**Broker authentication.** Use the official authorization flow. Alert before/when reauthentication is required; do not bypass two-factor authentication or session rules. No API key or account password belongs in logs or research prompts.

## 7. Quantitative validation and release gates

Complex mathematics is justified only when it produces repeatable improvement over simpler baselines. No accuracy, return, Sharpe ratio or drawdown target has yet been agreed. Thresholds must be documented before the final evaluation period is examined.

- **QR-01 — Must.** Define prediction labels, execution timing, universe and costs before training. Keep intraday and long-term labels separate. Record all tested variants to expose selection bias.
- **QR-02 — Must.** Use chronological training, validation and untouched test periods; walk-forward evaluation; and purging/embargo where overlapping labels could leak information. Fit preprocessing on training data only.
- **QR-03 — Must.** Use point-in-time fundamentals, historical constituents, delisted instruments where available and corporate-action handling. Do not combine adjusted prices with raw execution prices without reconciliation.
- **QR-04 — Must.** Model fees, spread, slippage, turnover, gaps, participation limits and partial/unfilled orders. Resolve same-bar entry/target/stop ambiguity conservatively or with finer data.
- **QR-05 — Must.** Report net returns, drawdown, downside, turnover, exposure and trade counts. Assess probability calibration, benchmark-relative ranking and interval coverage. Accuracy alone is not the business success metric.
- **QR-06 — Must.** Compare against simple ranking rules and appropriate total-return investment benchmarks. Analyse market regimes, sector concentration, parameter sensitivity, cost stress and uncertainty.
- **QR-07 — Must.** Track paper/live forecast outcomes and execution drift. Version models, data, prompts and configuration. No automatic retraining may replace a live model without a new validation gate.

**Release gates.** G1: data integrity and reproducible research pass. G2: untouched-data results meet preregistered criteria after costs. G3: paper trading meets agreed duration, sample size and operational criteria. G4: broker requirements and failure tests pass; owner activates a capped live pilot. G5: pilot is reviewed before capital or scope expands.


**Business success measures.** Measure research time saved, candidate traceability, net performance versus the selected baseline, calibration, drawdown compliance and operational failures. Targets are to be agreed. Zero duplicate order intents and complete audit records are proposed functional acceptance requirements.


**Evidence standard.** Published momentum and machine-learning studies inform hypotheses, not claims that this system will be profitable. Searching many variants can create false success through backtest overfitting [S4–S6].

## 8. Operations, data and compliance

Research and trading should share one auditable data foundation. Store timestamps in UTC and display exchange-local time; India/Asia-Kolkata is provisional. Respect market sessions, holidays and the difference between intraday and overnight positions.

- **NFR-01 — Must.** Maintain data freshness checks, exchange calendars, clock synchronization and health monitoring. Freshness and latency thresholds must be agreed for each strategy before deployment.
- **NFR-02 — Must.** Keep credentials in a secure secret store, encrypt sensitive traffic, restrict dashboard access and redact logs. Separate development/paper/live credentials and configuration.
- **NFR-03 — Must.** Persist filters, raw data references, feature snapshots, predictions, research evidence, decisions, risk checks, orders, fills, charges and portfolio reconciliation. Define retention around provider licences.
- **NFR-04 — Must.** Back up critical state and test recovery. On restart, fetch broker positions and open orders before trading. Broker state is authoritative for actual orders/fills, with differences explicitly flagged.
- **NFR-05 — Should.** Show service health, stale feeds, active mode, positions, P&L and alerts on a single dashboard. Alert-channel failure must be visible and must not disable risk enforcement.
- **NFR-06 — Must.** Apply service rate limits, retries with backoff and monthly usage caps. If an AI/news budget is exhausted, show reduced capability and follow the configured entry-block policy.

**Regulatory boundary.** Personal use does not remove applicable broker, exchange or regulatory requirements. SEBI's retail algo framework applied to all brokers from 1 April 2026 [S7]. NSE materials describe static-IP access, tagging and threshold-based registration for client-developed algos [S8]. A November 2026 circular further addresses eligibility for self-developed algo access [S9]. Confirm the exact account, hosting, order-type and registration requirements with the chosen broker before live release.


**Service procurement.** Required categories are broker/API, market and historical data, timely news/announcements, optional hosted AI, and a reliable host with the required fixed outgoing IP. Open-source software may cover databases and analysis. Provider selection and quotes are pending; software costs, development effort and trading capital must be budgeted separately.


**Availability.** No uptime or recovery-time guarantee is agreed. Define measurable service hours, response targets and recovery objectives after broker/feed selection. The owner must remain reachable for authentication and exceptional failures.

## 9. Delivery plan and open decisions

Delivery is staged so the prediction feature can be reviewed before money is exposed. The full agreed end-state remains research plus controlled automatic execution. Dates and costs require a technical estimate after the open decisions are settled.

- **D-01 — Open.** Confirm country/exchange and broker; confirm cash equities, long-only and whether intraday shorting is required.
- **D-02 — Open.** Choose intraday or long-term first; define intraday forecast horizons and long-term holding range.
- **D-03 — Open.** Specify price/filter ranges, total capital, per-trade allocation and whether 'top five' means daily or continuously refreshed candidates.
- **D-04 — Open.** Set per-trade risk, daily loss cap, exposure, maximum positions, profit-taking and emergency liquidation policies.
- **D-05 — Open.** Agree monthly service budget, development budget, historical coverage, news sources and alert channel.
- **D-06 — Open.** Agree validation targets, paper-trading duration/sample, pilot cap, service targets and retention period.

**Phase 1 — Research foundation.** Confirm market, broker, first horizon, data rights and risk objective. Deliver historical data checks, saved filters, simple baselines and reproducible evaluation. Exit: data and evaluation requirements accepted.


**Phase 2 — Prediction and research.** Deliver market outlook, top-five algorithmic shortlist, deep news research, revised rankings and profit/downside scenarios. Exit: traceable reports and untouched-data evaluation pass the agreed criteria.


**Phase 3 — Paper automation.** Connect live data and simulated execution; exercise partial fills, gaps, session expiry, order uncertainty, restarts and emergency actions. Exit: agreed sample, duration and operational acceptance pass.


**Phase 4 — Capped live pilot.** Complete broker onboarding, verify eligible order types, set all limits and obtain owner activation. Monitor forecasts, fills and reconciliation. Exit: pilot review supports continuation, rollback or revision.


**Phase 5 — Expansion.** Add the second holding horizon and further validated strategies. Increase capital only through an explicit owner decision supported by results.

## 10. Reference register and approval

References support constraints and research context; they are not endorsements of a strategy or provider. Regulatory and service requirements must be rechecked before procurement and live deployment.

- **S1:** [NSE — India VIX](https://www.nseindia.com/static/products-services/indices-indiavix-index) — Expected-volatility definition.
- **S2:** [NewsAPI — Pricing](https://newsapi.org/pricing) — Development-versus-production restrictions and delay.
- **S3:** [SEC Investor Bulletin — Stop orders](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-15) — Stop triggers, execution uncertainty and stop-limit trade-offs.
- **S4:** [Jegadeesh and Titman — Momentum](https://www.nber.org/papers/w7159) — Historical stock-momentum research.
- **S5:** [Gu, Kelly and Xiu — Machine learning](https://www.nber.org/papers/w25398) — Empirical asset-pricing research; not validation of this bot.
- **S6:** [Bailey et al. — Backtest overfitting](https://ssrn.com/abstract=2308659) — Risk from selecting the best of many tested configurations.
- **S7:** [SEBI — September 2025 implementation circular](https://www.sebi.gov.in/sebi_data/attachdocs/sep-2025/1759232056254.pdf) — Framework applicability from 1 April 2026.
- **S8:** [NSE — October 2026 audit circular](https://nsearchives.nseindia.in/content/circulars/INSP76769.pdf) — API controls and client-algo registration/tagging requirements.
- **S9:** [NSE — 20 November 2026 circular](https://nsearchives.nseindia.com/content/circulars/INSP77559.pdf) — Self-developed algo access and static-IP eligibility.

**BRD review criteria.** The owner confirms that the intended workflow and scope reflect the business need. Open decisions remain visibly unresolved until answered. Changes to markets, account access, leverage, horizons or capital limits require a recorded scope revision.


**Approval boundary.** Approval of this BRD authorizes the agreed planning/development scope only. It does not activate live trading, approve a particular strategy's profitability or establish that regulatory onboarding is complete.


**Review record.** Business owner: to be confirmed. BRD disposition: pending review. First implementation horizon: to be confirmed. Live-trading activation: not enabled. Next artifact: technical architecture and implementation estimate after critical open decisions are resolved.
