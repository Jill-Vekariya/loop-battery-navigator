# Startup upgrade release and readiness

The baseline and phase acceptance criteria are in the [startup upgrade plan](STARTUP_UPGRADE_PLAN.md). This release advances the working synthetic pilot and public demonstration.

| Area | Baseline | Upgrade |
| --- | --- | --- |
| Decision | One governed stationary application | Advisory comparison of eight illustrative profiles with selectable reserve and demand, separate power and integration checks and safety gating |
| Research | No trained study | Offline cell-level forecasting with disjoint splits, calibration, provenance, model card and transfer diagnostic |
| Operations | Battery review and lot approval stored separately | Scoped signed assessment references, live hold and revision rechecks, and measured mass and recovery accounting |
| Evidence | Internal JSON technical record | Retained JSON decisions, a printable internal summary and a read-only evidence brief |
| Architecture | Public static demo plus one private Node/SQLite service | Same deployment, paged default register, documented endpoints and release verification on Node 24 |

## Verification

All 66 automated checks passed on Node.js 24.22.3. The private suite includes linked hold precedence, source isolation, stale review handling, audit, backup restoration, independent approvals and measured mass accounting. The Navigator decision engine reached 96.90% line and 93.50% branch coverage in the private suites. The corresponding figures were 100% and 94.87% for the scenario comparison. All files measured in those suites together reached 89.02% line and 77.79% branch coverage. Separate existing public checks also run in the release command.

In-process register benchmark with SQLite, 600 basic synthetic packs, warm cache, 30 calls and 30 rows per page. Median decreased from 186.4 ms to 9.2 ms. p95 decreased from 221.7 ms to 15.5 ms. These measurements exclude network, document parsing load and concurrent writes. The recommendation/queue filters still evaluate matching records before counting. Run benchmarks/register.cjs with an optional baseline checkout path to repeat.

Read the [offline research results](../research/README.md) for model metrics and applicability, the [private API reference](startup-openapi.yaml) for scoped operations and the [commercial pilot offer](STARTUP_COMMERCIAL.md) for the customer evaluation package.

## Weighted scorecard

Scores are engineering judgments. A score near 5 indicates repeatable prototype evidence. A score near 7 requires a reproducible integrated rehearsal and useful documents. Higher scores require validated field evidence. Independent safety, security and deployment gates apply at every score.

| Category | Weight | Score / 10 | Evidence and limit |
| --- | ---: | ---: | --- |
| Battery engineering and scientific validity | 20% | 6 | Deterministic gates and independent power/duration checks. Narrow synthetic rule family. |
| Industrial customer value | 15% | 7 | Audited pack-to-lot bridge and mass/settlement examples. Site savings await baseline. |
| AI/ML reliability | 10% | 3 | Reproducible held-out assessment on sparse lab data. Models remain offline. |
| Architecture and scalability | 10% | 6 | Scoped SQLite transaction, private evidence and measured paging gain. Concurrent production performance unverified. |
| Security and safety | 15% | 6 | Existing controls plus linked hold regression and inherited recovery tests. Hosting, workforce identity, volume encryption and independent assessment pending. |
| User experience | 10% | 7 | Responsive case comparisons, private approval workflows and a five-minute walkthrough. |
| Commercial viability | 10% | 4 | Documented buyer, pilot offer and success measures. No confirmed demand or financial outcome. |
| Testing and documentation | 10% | 7 | Reproducible test suite, coverage, procedures, source record and model metrics. |
| **Weighted total** | **100%** | **5.85** | **Synthetic evaluation ready. Operational release and product-market fit remain unproven.** |

## Operational gates and next milestone

The public demo can be shared as a product walkthrough. The private release can rehearse an authorized pilot on fictional data. A real recycler trial requires a signed site SOP and evidence mapping, a written data agreement, scoped private HTTPS hosting, controlled backups and a qualified engineering reviewer. The next milestone is a one-site, one-family supervised shadow pilot with paired baseline measurements. Compare actual staff time, technical reviewer agreement and matured settlement outcomes.

Pending product capabilities include governed split/merge lineage and post-handoff corrections, cross-site inventory reporting, verified degradation and RUL for retired packs, validated integrations and identity federation, end-to-end encryption-at-rest verification, fault and load validation, native signed PDFs and a retrieval-grounded generative copilot. The evidence brief is deterministic. It uses the existing authorized asset and emits the current recommendation, rule, reason codes, missing information and evidence IDs.

Chromium exercised the scenario changes and active-hold block, the eight cases, JSON download and the private workflow through two signed decisions after evidence reconciliation. The public and private reviews were checked on desktop, tablet and 390 px mobile. The technical summary was checked in print media with operation controls hidden.

## Subsequent recycler acceptance release

The [recycler acceptance release](RECYCLER_ACCEPTANCE.md) adds controlled lot lineage, independently reviewed processing corrections and a paired-pilot evaluator. It records the current verification and weighted readiness score. The scorecard above records the startup-upgrade baseline.
