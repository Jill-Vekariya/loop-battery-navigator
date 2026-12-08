# Battery Decision Navigator

The Navigator evaluates one fictional LFP battery family for one modeled stationary application. The public case browser and the private assessment workspace share deterministic calculation code. The recycler lot workflow is available separately at the pilot server's root.

## Run the release

Use Node.js 24 for the SQLite workspace. To create a fresh synthetic evaluation environment from the repository root, run:

~~~sh
npm ci --ignore-scripts --no-audit --no-fund
npm run pilot:seed
npm run navigator:seed
npm run pilot:start
~~~

Open [the local assessment workspace](http://127.0.0.1:3030/navigator). Use the generated credentials in .pilot-data/synthetic-accounts.json. The four roles for the seeded site are fleet-intake, fleet-engineer, fleet-reviewer and fleet-admin. Keep the credential file private. If pilot accounts already exist in the synthetic workspace, skip the first seed command. Back up an existing database before upgrading it.

For the static training site, run npm run dev in a separate terminal and open [the fictional assessment cases](http://127.0.0.1:3000/navigator/index.html). No keys or sign-in are required. The eight case cards run the same decision functions against fictional inputs. The static site records no server decisions and the case downloads contain simulated data.

For local OCR, install Tesseract with English language data. Set LOOP_NAV_OCR=1 before running npm run pilot:start. Open a stored label photo and choose **Read label with local OCR**. The reader proposes fields from printed label text, retaining source position and the image. Save the proposal after checking it against the label. The test engineer confirms identity separately. QR and barcode intake accepts text from a scanner, or an image in a browser that supports BarcodeDetector. No OCR result supplies hidden measurements.

Use .env.example for optional settings. To load a copied .env file explicitly, start with node --env-file=.env pilot/server.cjs and use node --env-file=.env with the corresponding seed scripts.

## Rehearse one decision

| Role | What to do |
| --- | --- |
| Intake operator | Register a named battery, retain authorization and provenance, and record observations with unknowns intact. Add a photo or document and capture label proposals as needed. Import multiple assets with the downloadable CSV header. |
| Test engineer | Compare the original label, observed alternatives and intake fields. Confirm identity and retain the site review reference. Add safety, discharge and power evidence. Compare competing sources, record which one to retain and why, then submit a new assessment snapshot. |
| Approver | Open the review queue. Record one compatible decision, its scope, conditions and reasons. An active hold requires a separate newer clearance review and documented release. |
| Administrator | Manage Navigator accounts and draft procedure revisions. Activate a version after engineering review. To roll back, activate a previously reviewed version with the decision recorded. |

CASE-102 has model-specific retention of 78%, measured discharge energy of 7.644 kWh DC, and approximately 6.329 kWh usable AC for the synthetic assumptions. The illustrative maximum acquisition price is ₹29,000 on the recorded tax-exclusive basis. An engineering submission is required before an approver can record that it may proceed to an evaluation. Use CASE-103 and CASE-106 to show a recorded hold and a failed surge-duration check.

Download the technical passport from any scoped asset. It includes the immutable snapshots, disposition decisions, source checksums, actual outcome notes, partner-registration references and chain of custody. Original uploads are downloaded from the evidence viewer. The passport is an internal technical record.

## Data and interfaces

| Area | Contract |
| --- | --- |
| Authentication | Use /api/login to establish the signed-in session. GET /api/navigator/session returns role and CSRF. The server checks organization, site and resource on every Navigator request. |
| Register | GET /api/navigator/assets supports q, level, recommendation, queue and offset. POST to the same path for manual intake. GET /api/navigator/assets/{id} returns asset, evidence, result, revision and fingerprint. |
| Intake CSV | Download /api/navigator/templates/intake. POST the exact UTF-8 CSV as base64 in file to /api/navigator/imports. Use one asset per data row. Enter a pack before its modules and use the parent_id column. Duplicates produce row results. |
| Discharge adapter | Download /api/navigator/templates/discharge. Every row uses loop-discharge-1, asset_id, measurement_level, instrument_id, method, performed_at with a zone, temperature_c, c_rate, min_voltage_v, max_voltage_v, elapsed_s, voltage, voltage_unit, current, current_unit and current_sign. Metadata must match across rows. Use V or mV, A or mA, and discharge-positive. The test engineer's account is the import reviewer. |
| BMS adapter | Download /api/navigator/templates/bms. Use loop-bms-1, matching asset and measurement level, explicit observed_at, device_id and source_ref. Percent and Ah fields are reported estimates. They never satisfy measured evidence requirements. |
| Evidence | POST /api/navigator/assets/{id}/evidence with kind, revision, document, observed_at, and file for an encoded source where required. Use supersedes with the current same-kind document ID for a correction. GET the evidence ID path for exact bytes and append /normalized for normalized JSON. |
| Evidence reconciliation | POST /api/navigator/assets/{id}/resolve-evidence with revision, kind, retained_id and reason. This records the engineer's reconciliation and keeps the excluded originals, checksums and decision history available. Any active hold remains in force until the approver records a separate release. |
| Assessment | POST /api/navigator/assets/{id}/assessment with revision, fingerprint and review_ref. POST /decision with revision, assessment_id, decision, scope, conditions and basis. Attach /hold-release with a current clearance evidence_id and reason to record a release. |
| Procedure and users | GET /api/navigator/configuration. POST a versioned draft to /api/navigator/procedures, then use the version's /review or /activate action and record a basis. POST /api/navigator/users for scoped account provisioning and status changes. |

Write requests use the same-origin session, X-Loop-CSRF and Idempotency-Key. The same key and body replay the original response. A changed body or stale revision requires refresh. The TypeScript declarations define the returned assessment and approved disposition. [Typed result contract](../navigator/contract.d.ts)

## Calculations and review

- The discharge parser preserves the original and normalizes compatible units. It requires strictly increasing samples, a time zone, explicit measurement level and procedure-bound maximum sampling gaps. Capacity and DC energy use trapezoidal integration. Reference comparisons check method, temperature, rate and observed voltage endpoints.
- The usable AC estimate applies the documented additional operating-window factor, conversion efficiency and available fraction once to measured DC energy. Energy, continuous and peak AC power, supported duration, voltage, temperature, duty and recharge, and BMS/inverter compatibility remain separate comparisons.
- A hold or unresolved concern takes precedence. Comparability and procedure acceptance depend on the configured model and scope. For a declared multi-module pack, both the individual module checks and the reviewed assembly must pass. Changing assessment inputs, rule activation or applicable evidence validity supersedes the current snapshot. Reconciliation requires a new engineering submission and approver decision even when the engineer retains the source from the earlier decision.
- Commercial amounts use INR with one explicit tax basis and inspectable dated quotations. Technical fit remains visible when pricing is missing or expired. Valuation is a conditional worksheet.
- Outcome records link to the historical approval and preserve the observed result, source and uncertainty. Review results offline, evaluate a proposed procedure version with the same and new cases, and record engineering review before activation. Earlier decisions retain their own version and scope.

## Architecture and deployment status

Node.js serves an authenticated, same-origin JavaScript interface and API. The single-site evaluation uses SQLite with a versioned schema, immutable source bytes and normalized records in the private data directory. The existing HTTPS origin and backup mechanism carry through. A shared browser module contains the deterministic assessment rules. There are no runtime npm dependencies.

Local OCR and the explicit BMS/CSV adapters are implemented. Live instrument connections, OEM databases, cloud-assisted document summaries, and automated government registry checks require authorized integration. The standalone demo uses labeled fictional inputs. The private service and sample rules require engineering and deployment validation before any operational use.

- Evaluate the battery, match the intended application and consider economics with the physical evidence available. The staged structure of this assessment follows the published research framework. [Montes et al., 2022](https://research-hub.nlr.gov/en/publications/procedure-for-assessing-the-suitability-of-battery-second-life-ap/)
- Obtain the procedure and standards applicable to the battery, intended use and jurisdiction. The offline rule thresholds are fictional. [UL Solutions on repurposing and evaluation](https://www.ul.com/news/ul-certification-helps-promote-repurposing-electric-vehicle-ev-batteries)
- Record the partner's official evidence and verification date under the site procedure. For Indian registrations, the official portal provides an external verification resource. [CPCB Battery Waste Management EPR Portal](https://eprbattery.cpcb.gov.in/)
