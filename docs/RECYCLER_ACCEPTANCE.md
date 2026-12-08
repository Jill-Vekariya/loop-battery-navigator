# Recycler workflow and pilot acceptance

The private pilot covers audited lot allocation, processing corrections, settlement review and paired shadow-trial evaluation. It uses the existing named roles and one-site model.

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

Sign in as Finance, a disposition reviewer or Audit. Select **Settlement review**, open **Evaluate a paired trial**, and choose the [fictional study JSON](pilot/paired-evaluation.example.json). You can download the results with the evaluation time, authenticated site and SHA-256 digest of the submitted JSON as serialized by the service. The evaluator returns a summary and leaves the uploaded observations out of the database. Retain the approved input separately to reproduce the calculation. The digest identifies the submitted data and does not verify its sources.

For a company-approved dataset, set the authenticated site ID, a single stream, an agreed sample and paired measurement references. Keep customer data outside Git and public Pages. Agree targets before the study period. Time and direct cash costs use matched measurements. Cash net includes separately recorded implementation and operating costs for the trial. Time remains separate from cash. Specify the agreed minimum net cash benefit in INR. If omitted, the evaluator uses break-even.

~~~sh
node pilot/evaluation.cjs docs/pilot/paired-evaluation.example.json
~~~

The fictional example reports three paired lots, median active time changing from 65 to 45 minutes, and ₹850 after ₹500 in program cost. It records one blocked hold and full agreement for the three cases. Missing measurements are shown as incomplete, with metric denominators reported. No observed hold traffic calls for more evidence. An observed bypass triggers a stop for safety review. An observed disagreement pauses for engineering review. A study with net cash below the agreed threshold cannot meet the sponsor targets. The sponsor reviews the overall result and Finance reviews the cash outcome.

## Review the receiving cohort with Finance

1. Sign in as Finance, a disposition reviewer or Audit and select **Settlement review**. Apply the inclusive UTC receiving dates to see the selected cohort's current position.
2. Review the open queue, which includes lots that reached settlement. The oldest open accepted weights appear first. A proposed processing correction is flagged while the previously recorded weight remains visible. Open age measures completed days since the current accepted-weight timestamp.
3. Review final net amounts by currency and tax basis. Quote variance uses comparable finalized lots only. Contribution is calculated for finalized lots with both cost fields recorded. The summary reports coverage for both measures and leaves unavailable values blank. The final net is a recorded settlement amount and does not establish that a payment cleared.
4. Open a lot from the review to inspect its approved references and history. Download the complete filtered CSV with revisions, quote and final settlement references, and review time. Pick narrower dates if more than 10,000 lots qualify. An open lot whose approved quote and current commercial basis differ requires the site's reconciliation exception process.

## Verification and readiness

The settlement release passed 72 automated checks on Node.js 24. Tests cover open and final positions, separate tax bases, missing costs, quote mismatch, CSV output, organization and site isolation, net-cash thresholds and safety priority. Earlier checks verify exact net-weight conservation, fresh approval on a resulting lot, stale revision rejection, retry safety, evidence retention, settlement invalidation and active holds without a link. The research model and application comparisons retain the validation boundaries in [the startup release report](STARTUP_RELEASE.md).

Chromium exercised the Finance review, lot drill-down, CSV and trial-result downloads, safety stop, and role visibility at 1440, 768 and 390 px. In a single-process benchmark over 10,000 synthetic settled lots, an unfiltered report returned 25 rows and cohort totals in 103 ms median and 137 ms p95 over 30 calls. The full cohort exported, and the 10,001-row cohort required a narrower filter. This measurement covers the report calculation in SQLite and Node on the test machine.

| Dimension | Weight | Evidence score | Evidence needed for 10/10 |
| --- | ---: | ---: | --- |
| Battery engineering | 20% | 6/10 | Retired-pack performance and decision agreement across approved site procedures, families and accepted instruments |
| Industrial customer value | 15% | 7.5/10 | Finance can work the exception queue and reproduce the settlement cohort. Paired one-site and multi-site costs remain to be measured |
| AI/ML reliability | 10% | 3/10 | Independent field holdouts, calibration, abstention and approved deployment scope |
| Architecture and scalability | 10% | 7.5/10 | Transactional multi-lot allocation and bounded settlement review rehearsed. Measure production concurrency, restores and recovery in the chosen deployment |
| Security and safety | 15% | 7/10 | Independent assessment on a private deployment, workforce identity, encrypted storage and signed site safety controls |
| User experience | 10% | 7.5/10 | Finance can review settlements and evaluate a study in the browser. Observe site staff using approved records |
| Commercial viability | 10% | 5/10 | Measurable real trial economics and documented purchasing intent. The paired evaluator is ready for approved data |
| Testing and documentation | 10% | 7.5/10 | Synthetic isolation, calculation and export verified. Production-adapter, deployment and authorized field replay remain open |
| **Weighted readiness** | **100%** | **6.43/10** | **Engineering estimate, up from 6.20/10. Synthetic rehearsal verified.** |

The next milestone is a signed one-site data agreement and a six-week shadow trial against the plant's current handling and review procedure. The [trial charter](INDUSTRIAL-PILOT-TRIAL.md) defines the operational work and sponsor review. The [commercial offer](STARTUP_COMMERCIAL.md) describes the proposed engagement.
