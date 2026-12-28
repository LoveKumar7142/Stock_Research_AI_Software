# Personal Stock Intelligence — Production Architecture

Version 1.0, 8 December 2026. Status: proposed architecture for implementation, not a deployed or certified production system.

This proposal describes a future architecture. For the current Node.js and React code, see the [Research Desk backend layout](../backend/README.md#backend-layout) and [Delta Desk code layout](../trading-terminal/README.md#code-layout).

Business baseline: [BRD v1](../brd/deliverables/Personal_Stock_Intelligence_BRD_v1.md). The intended operator is one person trading their own account. India/NSE/BSE, cash equities and long-only execution are provisional assumptions. Broker, capital, hosting budget and first trading horizon remain unconfirmed.

## 1. Architecture decision

Build a modular Python backend with separately deployed market-data, research, decision and execution processes. Use PostgreSQL for durable operational state, object storage for historical datasets and model artifacts, and a private web dashboard. Run one active execution gateway per broker account, with a fenced warm standby. Deploy the production data tier across availability zones; tolerate a pause in trading rather than allow ambiguous ownership of the account.

The main product is the stock prediction and research engine. The design therefore gives as much attention to point-in-time data, probability validation and traceable explanations as to order placement. Production engineering can make the system reliable; it cannot establish a profitable strategy without evidence.

| Architectural rule | Consequence |
| --- | --- |
| Only the execution gateway holds live trading credentials | AI, notebooks, browser and research workers cannot submit broker orders |
| Risk, reservations and execution decisions are deterministic | An LLM cannot override capital, loss or order-type controls |
| Every recommendation refers to immutable input versions | A prediction can be reproduced and evaluated without later data leaking in |
| Database state precedes external order submission | Every intended side effect has a durable identifier and recovery path |
| Broker acknowledgements are distinct from fills | Positions change from reconciled executions, not HTTP success |
| No automatic retry of an ambiguous submission | A timeout freezes affected exposure until reconciliation resolves it |
| Paper and live are separate environments | A mode flag alone is insufficient to prevent accidental live trading |
| Failure blocks new risk but preserves existing protection | Missing research does not disable protective exits |

Kite documents separate order and trade APIs; its acknowledgement must be followed by order/fill tracking. Its personal-app order updates can use WebSocket rather than assuming platform-only webhooks are available. These are examples of why the final adapter requires broker-specific certification. [Order APIs](https://kite.trade/docs/connect/v3/orders/), [order updates](https://www.kite.trade/docs/connect/v3/postbacks/).

## 2. System context and trust boundaries

```mermaid
flowchart LR
    Owner[Owner] --> UI[Private web dashboard]
    UI --> API[Control API]
    Feed[Licensed prices and instruments] --> Ingest[Market-data process]
    Sources[News and company disclosures] --> Research[Research worker]
    Ingest --> Data[(PostgreSQL and object storage)]
    Research --> AI[Restricted AI provider]
    Research --> Data
    Data --> Predict[Features and prediction worker]
    Predict --> Data
    Data --> Decision[Portfolio decision process]
    API --> Data
    Decision --> Data
    Data --> Gateway[Execution gateway: risk and broker adapter]
    Gateway --> Broker[Official broker API]
    Broker --> Gateway
    Gateway --> Data
    Gateway --> Monitor[Metrics and independent alerts]
    Data --> API
```

The broker remains outside our reliability boundary. Broker downtime, price gaps and an inability to execute during circuit limits cannot be solved by adding infrastructure. The dashboard must communicate these situations as unresolved exposure, never as successfully closed positions.

Research has outbound access to approved news and model services, but no access to live broker secrets. Training has no network route to the execution host. UI commands enter the control API; neither the UI nor API has a trading token. The gateway accepts durable, typed commands, not arbitrary Python, prompts or broker URLs.

The gateway obtains quotes from a private authenticated stream exposed by the data process, with a snapshot request on connection/reconnection. Each message carries feed generation, sequence, instrument ID and event/arrival times. Gaps invalidate that cache generation until resynchronized. Pre-trade checks use the gateway's validated quote cache; missing/old data blocks new entries. This stream is replaceable market state, not a durable order queue. Completed bars and feature manifests are published through durable database events. A failed data process can pause entries without stopping the gateway or broker-held protection.

## 3. Logical components and deployment units

One repository contains shared, typed domain packages. Processes can be independently restarted and given different credentials. This is a modular application with a few operational boundaries, not a large microservice estate.

| Deployment unit | Responsibilities | Authority and state |
| --- | --- | --- |
| Web UI | Filters, top-five reports, forecasts, positions, data freshness, mode and emergency controls | Authenticated control API only; no broker secret |
| Control API | Owner login, versioned configuration, research requests, live activation and emergency command intake | Writes configuration/commands and reads projections; cannot place orders |
| Market-data process | Instrument master, calendars, live feed, gaps, raw capture, bars and fresh quote cache | Market-data credentials only; writes provenance and feed health |
| Research worker pool | Retrieval, deduplication, entity mapping, structured news extraction, evidence and counterarguments | Read-only news/model credentials; bounded jobs and budget |
| Prediction worker | Features, benchmark outlook, quantitative shortlist, calibrated scenarios and re-ranking | Approved model artifacts only; writes immutable predictions |
| Decision process | Select active strategy, portfolio conflicts, entry conditions, intent proposals | Creates proposals; not an execution permission |
| Execution gateway | Final risk checks, reservations, order submission, order updates, protective exits and reconciliation | Sole live trading credential holder and account writer |
| Training/replay jobs | Point-in-time datasets, baselines, walk-forward experiments, backtests and model evaluation | Separate compute; no production write/trade privileges |
| Telemetry/alerting | Service health, external heartbeat, notifications, durable alert receipts | Separate notification credential; no order authority |

Reconciliation, risk and protection are modules inside the gateway in v1. They share one account state machine and reserved capacity; separating them into competing account writers would weaken correctness. Research/model computation never runs on gateway CPU.

## 4. Technology baseline

These are design choices, not dependency versions or claims of guaranteed throughput. Lock supported versions and image digests after compatibility and vulnerability checks.

| Concern | Proposed choice | Rationale |
| --- | --- | --- |
| Domain/API | Python, FastAPI, Pydantic, SQLAlchemy and Alembic | Shared research ecosystem, validated contracts and reviewed migrations |
| UI | React and TypeScript | Clear forecast, audit and operations views; backend retains authority |
| Operational database | Managed PostgreSQL | Atomic risk reservations, orders, jobs and configuration |
| Historical storage | S3-compatible objects, compressed Parquet and manifests | Reproducible batch reads and economical retention |
| Historical analytics | DuckDB/Polars; NumPy and scikit-learn | Batch feature work without querying live order tables |
| Initial predictive models | Linear/logistic baselines; tree models if justified | Compare simple versus nonlinear approaches; no mandatory deep learning |
| Jobs/events | PostgreSQL jobs and transactional outbox | Durable work at single-user scale without a separate broker dependency |
| Latest quotes | Bounded in-process cache with generation/age checks | Quote loss causes rebuild, not loss of order state |
| Model registry | PostgreSQL metadata plus immutable object artifacts | Full version lineage without needing a public model registry service |
| Security/hosting | Containers, cloud secret store/KMS and infrastructure as code | Repeatable environments and least privilege |
| Telemetry | OpenTelemetry-compatible traces, metrics, centralized logs | Correlate data → prediction → intent → broker fill |

Kafka, Kubernetes, a vector database, a dedicated feature-store service, Redis and GPUs are not initial requirements. Add them only after measurement identifies a need. Full-text news search plus immutable article references is sufficient for five-candidate research initially. An embedding index may improve retrieval later; it cannot establish factual truth.

## 5. Data and research workflow

1. **Prepare the universe.** Load supported instruments, ISIN mappings, price bands, lot/tick sizes, trading calendar, eligibility and effective-dated corporate actions. Resolve symbols to stable internal IDs. Reject ambiguous mappings.
2. **Ingest continuously.** Capture event time, arrival time, provider and sequence where available. Detect disconnects, missing intervals, duplicates, anomalous prices and clock skew. A connected socket is not proof of fresh data.
3. **Create decision snapshots.** Build completed bars and versioned features from data available by the decision cutoff. Store dataset manifest/hash, cutoff and feature/model versions. A separate live quote guard checks freshness immediately before an order.
4. **Estimate market context.** Predict a named benchmark's direction over defined horizons, separately from measuring current breadth/pressure. Volatility is an input to uncertainty, not a directional label.
5. **Rank the eligible universe.** Apply the saved owner profile, approved quantitative rules and liquidity thresholds. Select up to five candidates; preserve the initial ranking and exclusion reasons.
6. **Research those candidates.** Retrieve fresh announcements and news, plus continuing feeds for owned positions. Group copies of the same story, resolve publication versus first-seen times and collect adverse evidence. Use bounded source/time budgets.
7. **Revise decisions.** A validated numerical model may use versioned news features. Otherwise deterministic research rules can veto or flag a candidate; an LLM narrative cannot arbitrarily add points to a probability. Replacement candidates undergo the same research.
8. **Publish a report.** Explain why the stock qualifies, why it might fail, forecast scenarios and costs. Include evidence links, freshness, horizon and an expiry. Mark insufficient evidence as WAIT or REJECT.
9. **Watch approved opportunities.** Evaluate price/volume entry conditions using fresh data. Research completion alone does not trigger a purchase.
10. **Propose and execute.** Create an intent proposal, then run the gateway's complete pre-trade gate. Maintain protective exits and audit actual executions.

Deep research is asynchronous, with proposed 30–120 second deadlines; that is a design starting point, not measured latency. The entry signal expires if research finishes too late. Continuous background news collection reduces this delay but does not make the product suitable for sub-second news arbitrage. Research outages prohibit news-dependent entries while existing positions remain managed.

## 6. Prediction architecture and mathematical boundaries

| Prediction task | Label/output | Validation |
| --- | --- | --- |
| Market outlook | Benchmark return at a stated horizon; bullish/neutral/bearish thresholds include a no-trade band | Calibrated probabilities, chronological tests and regime breakdown |
| Stock ranking | Future executable net-return or risk-adjusted utility within a defined universe | Ranking metrics plus realized net portfolio performance |
| Intraday close | Quantiles of return from the specified decision/entry reference to session close | Quantile loss and empirical interval coverage |
| Target touch | Probability of target before stop/time exit, conditional on a defined execution policy | Path-aware, out-of-sample calibration; ambiguous bars handled conservatively |
| Long-term selection | Months-based total-return/risk estimates and quality/value/momentum ranks | Point-in-time fundamentals, dividends, survivorship controls and turnover |

Define an instrument, decision timestamp, entry model and exit policy before constructing any label. Closing-return quantiles cannot be presented as a target-touch probability. A high quantile is not the day's maximum attainable profit. Do not invent calibrated probabilities for deterministic scores or untested long-term models.

The ranking objective is proposed as expected net P&L minus an agreed downside penalty and concentration cost. Return forecasts use consistent scenario definitions; correlated stocks are evaluated as a portfolio. Probability estimates require a held-out calibration procedure; report when an input is out of distribution and abstain if approved thresholds fail. No fixed accuracy percentage is promised.

The model bundle includes feature schema, training manifest, preprocessing, forecast horizon, calibration artifact, supported universe, missing-data rules, code/image hashes, evaluation report and expiry/review policy. Load only reviewed, trusted artifacts; model loading must not execute an arbitrary uploaded pickle. Promote an entire compatible bundle, not individual files.

Preprocessing is fitted on training data only. Use chronological folds and purging/embargo for overlapping labels, cost-sensitive backtests, baseline comparisons and an untouched final test. Present all variants tried; do not repeatedly tune against the final test. Broker simulations and live inference use the same feature and policy code where possible, with different adapters. [Detailed validation gates](OPERATIONS_AND_RELEASE.md#7-validation-and-release).

## 7. Live order path

```mermaid
sequenceDiagram
    participant D as Decision process
    participant DB as PostgreSQL
    participant G as Active execution gateway
    participant B as Broker
    D->>DB: Commit immutable intent proposal
    G->>DB: Lock account, check risk and reserve funds
    DB-->>G: Commit approved intent and order attempt
    G->>DB: Recheck halt, expiry and mark DISPATCHING
    G->>B: Submit once with correlation tag
    alt Definite acknowledgement
        B-->>G: Broker order ID
        G->>DB: Persist acknowledgement
    else Timeout or gateway crash
        G->>DB: UNKNOWN or stale DISPATCHING
        G->>B: Query orders and executions; no blind resubmit
        G->>DB: Resolve or retain quarantine
    end
    B-->>G: Execution update or later reconciliation
    G->>DB: Deduplicate fill, update ledger and reservation
    G->>B: Submit or adjust verified protective exit
```

In one database transaction, lock the account risk row and relevant instrument/book rows; check live activation, current halt state, intent expiry, model/research approval, fresh quote and broker-state freshness, permitted product/type, instrument eligibility, funds, aggregate exposure and loss limits. Reserve the worst permitted entry notional plus charges. The lock and transaction must be short; never hold them open during broker or LLM calls.

The gateway revalidates immediately before submission, including changed configuration and bounds on quantity, limit price and aggregate reservations. Changes require a new approved attempt. Funds remain reserved while acceptance is unknown. The system uses decimal/integer money and integer quantities, not binary floating-point for account control.

For a long-only position:

`quantity = min(floor(risk_budget / (entry_bound - stop_price + per_share_cost_allowance)), affordable_quantity, liquidity_cap, remaining_exposure_quantity)`

Reject zero/negative stop distance, invalid tick/lot rounding and a quantity that rounds to zero. Costs are modeled consistently with fills. This calculation expresses planned stop risk, not a guarantee against gaps. Daily P&L includes accrued charges and fresh mark-to-market, separating deposits/withdrawals and books.

Exposure-increasing operations are blocked whenever account state is unresolved. Protective actions use a separate close-only gate based on reconciled holdings and pending sell reservations. They do not depend on AI or a current bullish/bearish forecast. Auth failures, unknown orders or unavailable durable state may still prevent action; then use verified broker-held protection and alert the owner.

The gateway maintains an explicit budget for placements, modifications, cancellations and reconciliation calls, reserving capacity for exits. Broker limits and exchange controls are data/configuration, not hardcoded universal assumptions. Do not assume that all API order types shown in a generic SDK are permitted for this account's automated flow.

The gateway schedules protection/reconciliation ahead of new entries, with bounded work per loop so a burst of candidate proposals cannot starve account maintenance. Research jobs similarly reserve capacity for material events on owned positions. Drop/expire obsolete proposals rather than allowing a queue of yesterday's signals to trade after recovery.

## 8. Execution ownership and high availability

There is exactly one authorized writer process for the broker account. The primary uses a dedicated session-level PostgreSQL advisory lock, a persisted writer epoch and a heartbeat. Losing database connectivity or ownership stops dispatch. PostgreSQL provides advisory locking, but this alone cannot fence a process that already has a live broker connection. [Lock semantics](https://www.postgresql.org/docs/18/explicit-locking.html).

The warm standby has no active trading token or permitted trading egress. Do not promote it merely because a heartbeat times out. Promotion requires positive infrastructure fencing: terminate the old execution instance and confirm termination, detach its approved egress identity, revoke/rotate sessions where supported, and ensure no other broker-approved source remains live. Then transfer the registered egress IP, grant the token, acquire the lock, advance the epoch and reconcile the broker account before dispatch.

If old-writer fencing or unknown-order resolution cannot be established, remain halted and use broker-side recovery. This chooses a controlled interruption over a split-brain double trade. Cloud static-IP remapping is useful for this deployment design but is not by itself proof that old sessions have stopped. [AWS Elastic IP behavior](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html).

No active-active account execution, Kubernetes rolling update, autoscaling policy or background research job can create a second live gateway. API/research processes can scale independently because they do not own broker side effects.

## 9. Reference deployment

Proposed reference: AWS in the Mumbai region, subject to broker eligibility, data-provider rights and budget confirmation. Equivalent managed infrastructure is acceptable if it preserves fencing, secrets isolation, backups and fixed trading egress.

```mermaid
flowchart TB
    Owner[Owner with MFA] --> Entry[Authenticated HTTPS entry]
    subgraph Cloud[Single region - two availability zones]
        Entry --> Apps[Stateless UI and control API]
        Apps --> PG[(Managed PostgreSQL primary and synchronous standby)]
        Data[Data and inference workers] --> PG
        Research[Research and batch workers] --> Store[(Private object storage)]
        Research --> PG
        Data --> Store
        Primary[Active execution VM] --> PG
        Standby[Warm standby - no trading egress] -. after fencing .-> PG
        Primary --> EIP[Dedicated registered static egress IP]
        Secrets[Secret store and KMS] --> Primary
        PG --> Backup[Backups and restore environment]
    end
    EIP --> Broker[Broker API]
    Primary --> Telemetry[Logs metrics and external heartbeat]
```

- API/UI instances sit behind authenticated TLS ingress. Database, worker and object-store access are private/least-privileged. Execution VM has no public inbound application ports; use managed administration rather than internet SSH.
- Give the active execution VM an explicitly controlled public static source IP with inbound denied, or an equivalent dedicated egress route. Do not silently send trading traffic through a changing shared NAT IP. Standby must have no alternative approved trading egress.
- Put the PostgreSQL primary and synchronous standby in different zones, with backups and tested point-in-time restore. Managed failover still interrupts connections; the gateway must halt/reconnect/reconcile rather than continue from cached state. [RDS Multi-AZ](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/Concepts.MultiAZSingleStandby.html).
- Multi-AZ is not region disaster recovery or protection against application corruption. Recovery from backup creates/restores a database and requires a full broker reconciliation before any trade. [RDS restore](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIT.html).
- Use private, encrypted object buckets with versioning and role-scoped prefixes. License-approved audit records may use retention controls; articles with limited rights must not be retained indefinitely.
- Production deployment is infrastructure as code with pinned images and reproducible migrations. Local Docker Compose is for development/paper integration, not a substitute for the production topology.

## 10. Capacity and service targets

The following are proposed engineering test envelopes, not measured capacity or agreed SLAs. Trading strategies must tolerate bar-based decisions and second-scale external interactions. Provider subscription/feed limits override these numbers.

| Item | Initial design/test envelope |
| --- | --- |
| Owner/accounts | One owner, one broker account, two separately accounted books |
| Eligible universe | Up to 500 cash-equity instruments, reduced to provider entitlement |
| Feed ingestion | Test 2,000 normalized messages/second burst for five minutes with controlled backpressure |
| Screening | One-minute completed-bar refresh; long-term batch after verified daily data |
| Research | Up to five initial candidates; bounded replacement and open-position news jobs |
| Research concurrency | Start at two workers, enforce source/model rate and cost budgets |
| Quantitative shortlist | Proposed p95 under five seconds after feature-ready, excluding research |
| Risk preparation | Proposed p95 under 200 ms under test load, excluding broker latency |
| Live dispatch | Owner-configured broker-compliant cap, with dedicated exit/reconciliation headroom |

A 500-instrument, one-update/second illustration over a 6.25-hour session is 11.25 million records/day. At an assumed 200 bytes of normalized payload, that is 2.25 GB/day before compression, indexes and replication. Real feed traffic and payload sizes must be measured. Do not store every tick as a transactional database row. Stream raw batches to objects, build minute bars, and use lifecycle/compaction rules.

Starting sizing for load tests: gateway 2 vCPU/4 GB RAM; API/data/inference 4 vCPU/8 GB, separated as measurements require; research/training 4–8 vCPU/8–16 GB on scheduled compute; managed database initially 2 vCPU/8 GB plus measured IOPS/storage. No GPU initially. These are independent roles; heavy training cannot share gateway resources.

Monthly procurement must separately price compute, Multi-AZ database, storage/IOPS, backups, ingress/egress, IPv4, secrets, observability, news, market data and AI. No reliable final cost exists until broker/providers and retention are chosen. A low-cost single-host pilot is a different availability tier and must be labeled as such.

## 11. Security and regulatory constraints

Use MFA, short owner sessions, secure/HTTP-only cookies, CSRF protection on commands and an immutable audit of live activation, config changes and emergency actions. OIDC identities/roles must be checked server-side. Execution roles alone can decrypt live tokens; build/research roles cannot. Restrict article fetching against SSRF, private-network targets and unbounded redirects. Strip active content and treat articles as data, never instructions. Minimize account data sent to AI services.

Live mode requires broker-approved API access, eligible account classification, registered static egress and current product/type/tagging controls. The November 2026 NSE circular specifically addresses eligibility for self-developed retail algorithms; personal use is not a universal exemption. Cloud self-hosting here is conditional on the owner's eligibility and broker confirmation, not a legal determination. [NSE circular](https://nsearchives.nseindia.com/content/circulars/INSP77559.pdf). Upstox provides a concrete example of registered-IP and algo-name requirements. [Broker announcement](https://upstox.com/developer/api-documentation/announcements/algo-trading-circular/).

## 12. Implementation package and unresolved decisions

- [Data contracts and state machines](DATA_CONTRACTS.md): temporal data, ledger, jobs, API contracts, idempotency and account allocation.
- [Operations and release](OPERATIONS_AND_RELEASE.md): failure matrix, recovery objectives, monitoring, runbooks and production gates.
- [Architecture decisions and BRD traceability](DECISIONS_AND_TRACEABILITY.md): trade-offs, requirement coverage and decisions needed before implementation/live use.

This package specifies the design. It does not create working services, provision resources, certify broker compatibility, establish model profitability or enable live orders. The next implementation step is the data/contract foundation plus a broker capability spike in paper mode, followed by the prediction and evidence pipeline.
