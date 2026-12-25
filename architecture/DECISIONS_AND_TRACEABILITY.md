# Architecture Decisions and BRD Traceability

Status: proposed, 8 December 2026. Owner decisions are pending. Read alongside the [architecture](README.md).

## 1. Decision records

| ID | Decision | Rationale and consequence |
| --- | --- | --- |
| ADR-001 | Modular codebase with isolated deployment processes | Single-user scope does not justify many network services. Execution, data and research still need resource/credential isolation. Split further only on measured load or ownership needs. |
| ADR-002 | PostgreSQL operational truth and durable work | Risk reservations, intents and audit transitions need atomicity. Queue-like job leasing is separate from broker side-effect retry. PostgreSQL is a shared dependency: DB failure halts dispatch. |
| ADR-003 | Object storage for immutable history/artifacts | Avoid tick-volume pressure on trading tables; publish datasets through verified manifests. Requires compaction, retention and cross-store orphan handling. |
| ADR-004 | Single active account gateway, fenced warm standby | Prevent conflicting account writers. Advisory locks/leases alone do not fence a broker request; controlled failover may trade less during an outage. |
| ADR-005 | Deterministic risk gate owns execution authority | AI produces structured evidence and tested features, not broker commands. Quant models cannot override limits. |
| ADR-006 | UNKNOWN is a first-class state | External submission cannot be made atomic with our DB. No exactly-once claim, no blind replay, retain reservation and reconcile. |
| ADR-007 | Separate deployed paper/live environments | A UI flag is too weak for financial side effects. Adds environment cost but creates a testable credential boundary. |
| ADR-008 | One economic instrument per book initially | Broker netting conflicts with strategy-specific holdings. Avoid overlapping allocations until a dedicated lot-allocation policy is implemented. |
| ADR-009 | Broker-held protection where verified; conservative synthetic target | Avoid two uncoordinated sell orders without OCO/reduce-only guarantees. Cancellation gaps remain visible risks. |
| ADR-010 | Point-in-time datasets and versioned feature/model bundles | Reproducible evidence and leakage controls matter more than model novelty. Requires provenance and storage discipline. |
| ADR-011 | AWS Mumbai managed reference, conditional on eligibility | Concrete deployment for planning; cloud choice is replaceable. Managed DB HA/backups increase cost. No hosting assumption supersedes broker/exchange eligibility. |
| ADR-012 | No automatic promotion/retraining in live path | Shadow evaluation and owner-controlled promotion prevent unreviewed drift. New models require quantitative and operational gates. |

Revisit Redis/Kafka when measured ingestion/job throughput exceeds the database/cache design; revisit Kubernetes only when deployment count, team capacity and operational benefit justify it. Revisit active-active trading only if the broker provides enforceable external fencing/idempotency and a formal account-concurrency design exists.

## 2. Complete BRD coverage map

| BRD requirements | Architecture owner / document section | Acceptance evidence |
| --- | --- | --- |
| BR-01 | One-owner context; private API and gateway | No multi-account/client routing; owner authorization tests |
| BR-02 | Environment separation; Operations §6 | Paper/live credential and egress tests |
| BR-03; FR-01–FR-03 | Data/prediction modules; Architecture §5 | Saved filter versions, eligibility and stale-data tests |
| BR-04; FR-20–FR-21 | Gateway; Architecture §7; Contracts §4 | Atomic reservations, sizing and account-gate tests |
| BR-05 | Book allocation; Contracts §6 | No silent horizon conversion or overlapping economic instrument |
| BR-06; NFR-05 | Control API/UI; Contracts §8; Operations §5 | Report/export access, health views and alert receipts |
| FR-04–FR-07 | Quantitative shortlist and portfolio controller | Up to five; preserved pre/post-research ranking; conflict/concentration tests |
| FR-08–FR-09 | Benchmark outlook; Architecture §6 | Horizon, expiry, evidence and abstention outputs |
| FR-10–FR-13 | Forecast contract; Contracts §3 | Distinct path/close labels; costs, calibrated probability and immutable expiry |
| FR-14–FR-17 | Research module; Architecture §5; Contracts §1–§3 | Provenance, dedupe, delayed-news and counterevidence fixtures |
| FR-18–FR-19 | Trust boundaries and research freshness | No LLM broker authority; prompt injection, stale report and adverse-event tests |
| FR-22–FR-24 | Gateway protection; Contracts §5–§6 | Partial fills, cancellation races, invalid exits and broker-held order behavior |
| FR-25–FR-26 | Durable controls; Operations §2–§4 | Emergency commands, outages and reconciled recovery drills |
| QR-01–QR-04 | Model/dataset lineage; Architecture §6 | Temporal splits, leakage checks, costs and path ambiguity fixtures |
| QR-05–QR-07 | Evaluation/promotion; Operations §7 | Baselines, calibration, drawdown, drift and no automatic promotion |
| NFR-01 | Feed health/calendar; Operations §1 | Freshness, clock/session, load and latency evidence |
| NFR-02 | Isolation/IAM; Architecture §11 | Role/secret denial tests, MFA and redacted logs |
| NFR-03 | Stores and audit; Contracts §2 and §9 | Full decision-to-fill lineage and retention/deletion controls |
| NFR-04 | HA/recovery; Architecture §8–§9; Operations §3–§4 | Fencing, DB failover and isolated restore/reconciliation evidence |
| NFR-06 | Work queues/budgets; Contracts §7 | Rate-limit, backoff, expired-job and quota-degradation tests |
| D-01–D-06 | Open decisions below | Recorded configuration and owner decisions before applicable release gate |

## 3. Decisions needed without blocking useful design work

| Decision | Current planning assumption | Latest point needed |
| --- | --- | --- |
| Country/exchange | India, NSE/BSE cash equities | Broker/data capability spike |
| Broker/API and eligibility | No broker selected; self-developed API route conditional | Hosting and adapter finalization, before live resources |
| First horizon | Minute-bar intraday pipeline first; investment book later | Label construction and model acceptance definition |
| Trading universe/price range | Liquid eligible equities, up to 500 by entitlement | Data subscriptions and screening implementation |
| Intraday shorts/derivatives/leverage | Disabled initially | Any expansion beyond long-only cash |
| Price/capital/loss limits | No invented monetary defaults; live disabled while unset | Risk simulation, then explicit live activation |
| Forecast horizons/target policy | Separate close and target-before-stop tasks | Dataset label generation |
| Top-five cadence | Minute refresh of quantitative eligibility, bounded research reuse | Cost/freshness configuration |
| News/provider/AI rights | Licensed timely sources; model provider abstracted | Data procurement and production research |
| Cloud and availability budget | Two-zone managed reference; no quoted spend | Infrastructure procurement |
| Acceptance criteria/paper sample | To be preregistered, not an arbitrary accuracy promise | Before final test evaluation |
| Alert channels/owner availability | Two critical channels proposed | Operational paper qualification |
| Record retention/DR | Licence/jurisdiction review and measurable restore policy | Production readiness |

These assumptions let the team design and implement research/paper foundations now. They do not authorize purchases, broker access or live orders. If the selected broker cannot support reliable query reconciliation or acceptable protective exits, revise the architecture/broker choice rather than conceal the gap.

## 4. Design review conclusion

The design is suitable as a production-oriented starting specification for a single-owner, minute-bar stock research and trading application. Readiness depends on implementation evidence: broker capability verification, leakage-free quantitative evaluation, correct account state transitions, security tests and recovery drills. No infrastructure design can certify future returns or guarantee exit execution.
