# Recycler workflow and pilot acceptance

This release adds audited lot allocation, processing corrections and a paired shadow-trial evaluator. It uses the existing private pilot roles and one-site model.

## Reconfigure a lot before custody

1. The disposition reviewer opens a lot before custody and chooses **Split lot** or **Merge with another lot**. Record the approved allocation reference and reason.
2. For a split, enter two new lot IDs, measured net weights and the existing pack IDs going to each child. In a merge, enter the second source lot ID and its revision, then a new result ID. Whole-lot merges preserve the sum of source net weights. The API supports up to ten splits or sources.
3. The source pack set must be complete and each pack must have one resulting lot. Each source must match the supplier, contract, chemistry and weight basis. An active hold blocks reconfiguration. The server checks the source revisions and commits the entire allocation in one transaction.
4. Open a resulting lot through **Lot lineage** to verify the inherited evidence and source IDs. Historical source lots are read-only. The operating register CSV omits them so the same net mass cannot be totaled twice. The detailed audit still shows the original receipts, quotes and approvals.
5. Receiving records a new lot-wide review reference. The resulting lot needs fresh EHS review, a quote and disposition approval before custody. Existing pack measurements and active Navigator links stay attached to their packs. Allocated mass and provenance stay fixed through ordinary receiving corrections.

An active Navigator hold for an exact pack identifier at the same site, including a component hold, blocks the lot even when a Navigator link is absent. A held lot cannot release an identifier through intake correction. Qualified personnel administer real pack IDs and site controls.

## Correct a processing record before final settlement

The Processing role proposes corrected readings, the measurement reference and a reason. The disposition reviewer sees the old and proposed weights, verifies the source and records an independent approve or reject decision. While a correction is pending, Finance cannot record settlement. Approval keeps the custody record and original reading in history, applies the corrected processing record and resets any partial or disputed reconciliation for Finance to review. Rejection retains the current processing and finance records. Use the site's own controlled exception process for amendments to finalized settlements.

## Evaluate the shadow trial

Copy the [fictional paired example](pilot/paired-evaluation.example.json) into private storage for rehearsal. To evaluate a company-approved dataset, populate one site, one stream, an agreed sample and paired measurement references. Keep customer data outside Git and public Pages. Agree targets before the study period. Time and direct cash costs use matched measurements. Cash net includes separately recorded implementation and operating costs for the trial. Time remains separate from cash.

~~~sh
node pilot/evaluation.cjs docs/pilot/paired-evaluation.example.json
~~~

The fictional example reports three paired lots, median active time changing from 65 to 45 minutes, and ₹850 after ₹500 in program cost. It records one blocked hold and full agreement for the three cases. Missing measurements are shown as incomplete, with metric denominators reported. No observed hold traffic calls for more evidence. One observed bypass triggers a stop for safety review even if the commercial metrics are favorable. A result that meets targets goes to the sponsor for review. Finance reviews the cost result separately. This calculation does not verify the submitted evidence or grant operational authorization.

## Verification and readiness

The release passed 70 automated checks on Node.js 24. Browser rehearsal exercised the split, source history, merge and independent correction review at desktop, tablet and 390 px mobile widths. Tests verified exact net-weight conservation, fresh approval on a resulting lot, stale revision rejection, retry safety, evidence retention, tenant isolation, settlement invalidation and active holds without a link. The research model and application comparisons retain the validation boundaries in [the startup release report](STARTUP_RELEASE.md).

| Dimension | Weight | Evidence score | Evidence needed for 10/10 |
| --- | ---: | ---: | --- |
| Battery engineering | 20% | 6/10 | Retired-pack performance and decision agreement across approved site procedures, families and accepted instruments |
| Industrial customer value | 15% | 7/10 | Paired one-site and multi-site evidence of operational and verified cost improvements |
| AI/ML reliability | 10% | 3/10 | Independent field holdouts, calibration, abstention and approved deployment scope |
| Architecture and scalability | 10% | 7/10 | Transactional multi-lot allocation tested. Measure production workload, concurrency, restores and recovery targets in the chosen deployment |
| Security and safety | 15% | 7/10 | Independent assessment on a private deployment, workforce identity, encrypted storage and signed site safety controls |
| User experience | 10% | 7/10 | Usability evidence with receiving, engineering and Finance staff using their approved records |
| Commercial viability | 10% | 5/10 | Measurable real trial economics and documented purchasing intent. The paired evaluator is ready for approved data |
| Testing and documentation | 10% | 7/10 | Production-adapter, deployment and real-data replay evidence |
| **Weighted readiness** | **100%** | **6.20/10** | **Synthetic workflow and measurement rehearsal verified.** |

The next milestone is a signed one-site data agreement and a six-week shadow trial against the plant's current handling and review procedure. The [trial charter](INDUSTRIAL-PILOT-TRIAL.md) defines the operational work and sponsor review. The [commercial offer](STARTUP_COMMERCIAL.md) describes the proposed engagement.
