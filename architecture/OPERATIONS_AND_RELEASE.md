# Operations, Recovery and Release Plan

Companion to [architecture v1](README.md). Targets below are proposals to validate under load and failure tests. They are not achieved service guarantees.

## 1. Health and service objectives

Treat trade safety, trade availability and model quality as separate measures. A safe halt may reduce availability while protecting against duplicate risk. Infrastructure uptime must not be reported as strategy profitability or successful execution.

| Objective | Proposed target / measurement |
| --- | --- |
| Unrecorded/duplicate logical entry dispatch | Zero in qualification tests; alert and halt on any suspected occurrence |
| Acknowledged intent recovery | No loss of acknowledged database commits within the tested synchronous-HA failure envelope |
| Market-data freshness | For liquid intraday candidates, initially block entries when receive age exceeds five seconds; validate provider event timestamps, per-symbol liquidity and session state |
| Quote guard | Inspect live bid/ask/last as strategy requires; a fresh heartbeat with an old quote is insufficient |
| Broker-state freshness | Initial entry gate: reconciliation snapshot no older than 15 seconds; tune within broker query budgets and require a new snapshot after uncertainty |
| Critical halt propagation | Proposed under one second from durable halt commit to dispatch gate under test; already sent requests cannot be recalled |
| Protection gap | Alarm if a fill remains unprotected for two seconds; block further entries until protection is verified or exposure resolved |
| Periodic reconciliation | Event-driven updates plus periodic snapshots, initially every 10 seconds within rate budget and after any discrepancy |
| External heartbeat | Independent monitor alarms after 30 seconds without gateway heartbeat during required coverage |
| Control/read availability | Proposed 99.9% during scheduled trading coverage, measured independently of broker/feed outages |

Five-second quote and 15-second account ages are starting configurations for minute-bar liquid equities, not suitable for every strategy. Manual broker changes can occur between snapshots; use all-account updates where available, reserve exposure and prohibit concurrent manual trading during automation unless explicitly synchronized. Define provider freshness by both event age and receive age, not one clock.

Protection telemetry includes REQUIRED age, REQUESTED acknowledgement delay, VERIFIED order status and remaining uncovered quantity. Local software cannot guarantee an executable stop exists throughout network failure. Stop-limit protection can fail to fill during gaps; this risk remains visible.

## 2. Failure matrix

| Failure | Automatic action | Recovery condition |
| --- | --- | --- |
| Prices stale, gaps or out-of-order beyond tolerance | Reject affected snapshots and block dependent entries; preserve broker-held protection | Reconnect, backfill and create new validated snapshots |
| One news/AI provider fails or quota exhausted | Retry bounded idempotent jobs; WAIT for news-required entries; no fabricated evidence | Fresh permitted report or an explicitly validated alternative strategy |
| Adverse event for open holding | Apply predefined event-risk policy; alert; no unrestricted LLM liquidation | Deterministic policy/owner action, fresh holdings and valid exit capability |
| Order submission times out | Mark UNKNOWN, retain reservation and block new account exposure | Authoritative order/trade reconciliation or remain halted |
| Partial fill or stop rejected | Protect actual remaining quantity, alert and block new entries | Verified protection or resolved exposure |
| Stop/target cancellation unknown | Do not send competing sell; reconcile late executions | Definite remaining position and outstanding-order state |
| Feed update duplicates/reorders | Idempotent ingestion; reconcile conflicting cumulative execution updates | Stable per-order execution history |
| Broker auth expires | Block new dispatch; alert owner using official reauthentication flow | New authorized session and full reconciliation |
| Broker rejects all API requests | Stop new entries; retain server-held protection; notify owner | Broker recovery and account reconciliation |
| Database unavailable | Stop all new dispatch; do not issue unaudited actions from cached state | Database restored, ownership reacquired and broker reconciliation complete |
| Gateway crashes | Independent alert; fence crashed/uncertain writer before standby | Confirmed old-writer termination, approved egress and reconciled standby |
| Gateway loses DB but still reaches broker | Fail-closed locally; never promote on heartbeat alone | Infrastructure fencing and broker snapshot |
| Daily loss/capital breach | Durable entry halt; cancel pending entries; follow pre-agreed close policy | Owner-reviewed reset; never automatic capital increase |
| Unknown/manual position or balance mismatch | Block entries; classify external activity; avoid unowned liquidation | Owner/import resolution and matching ledgers |
| Clock skew or calendar error | Stop forecast generation/entries using invalid time | Trusted clock/calendar recovered and labels revalidated |
| Monitoring channel fails | Keep local risk controls running; flag notification impairment via second channel | Alert receipt restored; evaluate whether readiness policy permits entries |
| Region lost | Stop trading; owner uses broker recovery; restore in approved region only | DR restore, eligible IP/session, old-writer fencing and reconciliation |

On database failure, server-held orders may still execute and manual broker access remains the recovery route. This design intentionally does not promise autonomous software-managed exits with no durable journal. After recovery, broker executions must be imported before resuming.

## 3. Recovery objectives and limits

| Scenario | Proposed objective | Qualification |
| --- | --- | --- |
| Managed database zone failure | Recover connectivity within five minutes | Verify with actual instance class/load; not vendor-guaranteed failover duration |
| Gateway host failure | Detect within 30 seconds; safe restoration within 15 minutes | Requires fencing, registered egress, broker connectivity and account reconciliation |
| Application/data corruption | Restore verified state within four hours; backup RPO target at most 15 minutes | Measure latest restorable time; rebuild trading truth from broker records |
| Full regional outage | No guaranteed automatic trade continuation; target supervised service restoration within 24 hours | Broker/data rights, approved secondary region and egress remain prerequisites |

RPO zero applies only to acknowledged commits surviving the specified synchronous database failure scenario, not to regional loss, asynchronous backups, application corruption or broker fills not yet received. Broker history can repair external executions, but expired broker records may be unrecoverable without our own capture. Define history retention in the adapter qualification.

Use daily snapshots, automated database log backups/PITR, object versioning and restricted backup roles. Restore into an isolated environment at least monthly and after material schema/storage changes. Restore tests must verify row counts, financial invariants, object/model hashes, permissions and the ability to reconcile—not merely whether the database starts.

## 4. Operator runbooks

### Before market coverage

1. Verify calendar, exchange sessions, broker token and live activation cap.
2. Check data entitlements, provider health, database backups and time synchronization.
3. Acquire writer ownership and reconcile orders, fills, positions, holdings, funds and existing protective orders.
4. Resolve overnight corporate actions, settled/sellable quantities and any manual activity.
5. Verify approved model bundle, profile, cost schedule, research budgets and risk thresholds.
6. Permit new entries only after readiness checks pass. Surface unresolved dependencies prominently.

### Unknown submission

1. Retain the intent/attempt and reservation; stop exposure-increasing dispatch.
2. Query broker order history/tradebook using the strongest available identifier; use tags plus other fields only under an approved matching policy.
3. If identified, import all executions and manage verified exposure/protection.
4. If acceptance cannot be definitively excluded, do not resubmit. Alert the owner for broker-side resolution.
5. Record evidence and final disposition; only then release/recompute reservations and consider new intents.

### Gateway failover

1. Disarm new entries in durable control state if accessible and alert the owner.
2. Use cloud control-plane termination/fencing of the old host; confirm state. Do not equate a failed health check with termination.
3. Remove the old approved trading path/session; ensure the standby has no alternate simultaneous access.
4. Transfer the approved static egress identity and provision authorized credentials to the standby.
5. Acquire the database ownership lock, increment epoch and import/reconcile all broker state, including in-flight/unknown attempts.
6. Verify protection and reservations. Resume within existing activation policy only when safe; unresolved order/writer incidents need owner-reviewed reset.

### Emergency controls

The three actions are distinct: HALT_ENTRIES, CANCEL_ENTRY_ORDERS and LIQUIDATE_SELECTED_OWNED_POSITIONS. A halt cannot reverse a request already in flight. Cancel requests require terminal acknowledgement/fill reconciliation. Liquidation obeys holdings, authorization, existing sell orders, price bands and available liquidity. Dashboard statuses are REQUESTED, APPLIED, PARTIAL, FAILED or UNRESOLVED; a green success banner requires actual completion evidence.

Provide a separate authenticated emergency path to the gateway that can persist a halt if the main UI/API is down, plus documented broker-app access if the database/gateway is unavailable. It does not grant research workers trading authority. Emergency liquidation remains an explicit command or a previously configured deterministic policy, not an AI improvisation.

### Session close and overnight

Use broker-specific square-off deadlines and a configurable buffer from verified metadata; do not hardcode one universal close time. Stop new intraday entries early enough to allow exits. Reconcile and cancel obsolete entries, attempt valid exits and notify for unclosed positions. Never relabel an intraday loss as INVESTMENT. Investment holdings retain their own overnight/stop policy and required news monitoring. Verify whether server-held orders survive session close; otherwise re-establish at the next eligible session and disclose the overnight gap.

## 5. Observability and alert routing

Trace a decision across source manifest → features → model/research → intent → risk result → order attempts → fills → ledger. Store structured logs with IDs, not tokens. High-cardinality IDs belong in logs/traces rather than unbounded metric labels.

Critical metrics include feed event/arrival age, dropped/gapped records, bar completeness, research queue age/deadline failures, evidence freshness, model expiry/drift, probability calibration, risk rejects, total reservations, loss limits, submission UNKNOWN count, reconciliation age/mismatches, unprotected quantity/duration, fill/slippage distribution and writer epoch/heartbeat.

P0: unexpected second writer, duplicate dispatch suspicion, unknown order, uncovered filled position, security incident or failed close during a deadline. P1: stale feeds, auth expiry, reconciliation mismatch or database degradation. P2: model/research degradation, backup age and budget warnings. P0 alerts use two configured owner channels and receipt/escalation tracking; channel selection is pending. This is a single-owner service, not an assumed staffed 24/7 operations team. Capital and overnight policies must reflect owner availability.

## 6. Delivery and deployment controls

Separate development, replay/paper, staging and production with different secrets, accounts or equivalent enforceable resource boundaries. Paper adapter images must not receive live credentials or live gateway routes. A browser mode switch cannot change a paper process into a live process.

CI must check domain/risk tests, schema compatibility, broker contract fixtures, deterministic replay, dependency/secret scanning, image signing or equivalent provenance and infrastructure policy. Use expand/contract migrations, backups and rehearsed rollback. Financial migrations require invariant checks and maintenance windows.

Stateless API/research updates can use gradual deployment. Execution deploys require: halt entries, drain/resolve dispatched requests, verify protection, terminate/fence the old gateway, deploy one instance, reconcile and resume. Never rolling-deploy two credentialed gateways. Pin a model bundle to a trading session/config; perform shadow comparison separately. Rolling back a model must not roll back fills, reservations or account history.

## 7. Validation and release

| Gate | Required evidence | Blocks |
| --- | --- | --- |
| G0: decisions | Broker/market/horizon confirmed; risk values, providers, licences and validation thresholds recorded | Live configuration and procurement commitments |
| G1: data/contracts | Time-travel leakage checks, corporate actions, symbol changes, history completeness, contracts and reconciliation fixtures | Model evaluation and automated execution |
| G2: quantitative | Preregistered objectives; chronological/untouched tests; calibration/interval coverage; costs, drawdown and concentration; baseline comparisons | Trading recommendation promotion |
| G3: paper operations | Adequate preregistered duration AND independent trade/event count; realistic fills; tested outages and restarts | Live activation |
| G4: production readiness | Security/IAM review, broker capability sign-off, restore and failover evidence, order/protection tests, alert drill and no critical unresolved defects | Capped live pilot |
| G5: pilot | Explicit small-capital activation; measured broker slippage, protected exposure, reconciliation and forecast quality | Larger capital or additional strategies |

No threshold is filled with an arbitrary attractive return/accuracy. The owner and implementation team agree quantitative acceptance before examining the final test, including what happens if no model beats a simple baseline. Release may yield a research-only product if trading evidence fails.

Minimum failure/invariant tests:

- Two simultaneous intents cannot spend the same cash or exceed combined risk.
- Broker accepts an order, gateway crashes before saving the response: recovery does not submit it again.
- A process keeps broker connectivity after losing its DB lock: standby cannot dispatch until old process is fenced.
- Duplicate/out-of-order execution updates do not duplicate positions or reduce cumulative fills incorrectly.
- Stop fills while target cancellation is pending: no extra sell/short position is created.
- Partial fills, rejected stop amendment, limit gaps and missed/late square-off remain visible and bounded by the policy.
- Database failover after approval does not lose reservations or replay side effects.
- An article containing prompt injection/SSRF links cannot access internal metadata or submit orders.
- Paper tests cannot reach live credentials or order endpoints under any client-provided mode value.
- Corporate-action adjustments, incomplete bars, historical revisions and delayed publication do not leak future information.
- An expired forecast/research/profile version cannot create a fresh trade without re-evaluation.
- Backup restore does not silently restore an old READY state and start trading before reconciliation.

## 8. Implementation milestones

1. **Foundation:** domain contracts, environment boundaries, database migrations, instrument/calendar data and replay manifests. Deliver API scaffolding and invariant tests; no live credentials.
2. **Prediction product:** owner filters, baselines, market outlook, top-five ranking, research evidence and calibrated scenario reports. Deliver dashboard and reproducible evaluation.
3. **Execution simulation:** risk/reservation ledger, intent/order state machine, paper broker, unknown-order/recovery fixtures and emergency controls.
4. **Broker integration:** selected broker adapter, auth/IP/capability checks, all-account reconciliation, tested protection and fenced standby. Use broker-supported testing facilities and carefully controlled integration evidence; a sandbox alone does not prove live behavior.
5. **Production qualification:** managed deployment, secrets/permissions, backup/restore drills, load/fault tests and operating runbooks.
6. **Capped pilot:** owner activates after gates pass; observe real execution and reconcile daily before considering scale.

Calendar estimates and spend follow a broker/data capability spike; they are not invented in this design. Each milestone has an independently reviewable result.
