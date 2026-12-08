# Loop Engineering private recycler pilot

This pilot records one retired EV battery stream across receiving, evidence review, authorized disposition, custody, processing, and finance. It runs with synthetic accounts and a durable database on a local workstation. The buyer's established procedures, decision records, and ERP remain the operating references during a trial.

## Baseline and delivery

| App or branch | Evidence at the start of this work on 8 December 2026 |
| --- | --- |
| Public GitHub Pages | Remote `main` was `ffbf84d`. The live site's HTML served the original battery assessment view. |
| Browser-only recycler upgrade | Local `recycler-pilot` was `5cea3f4`. The intake, assessment linkage, routing, settlement, and INR savings model passed 38 checks. |
| Private industrial pilot | The `industrial-pilot` feature branch adds a loopback application, account and site isolation, retained evidence, controlled approvals, audit events, and signed settlement reconciliation. |

The original static demonstration remains in `public/`. Its CI continues to package only that directory. The authenticated application lives under `pilot/` and uses a separate process and database. Existing assessment JSON reports are accepted as evidence with the required site metadata. [Validation and test results](VALIDATION.md)

## Start the synthetic pilot

Use Node.js 24 and a clean checkout of `industrial-pilot`.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run verify
npm run verify:pilot
npm run pilot:seed
npm run pilot:start
```

Open **http://127.0.0.1:3030**. The seed command writes generated account credentials to `.pilot-data/synthetic-accounts.json` with restricted permissions. Use the role accounts in that file. Keep this file and the database inside the controlled local environment. The seed command creates a separate synthetic organization and an additional site to verify isolation. Use a fresh directory for a new seed.

In a second terminal with the same pilot data directory, run a complete synthetic rehearsal through the live HTTP server.

```sh
npm run pilot:demo
```

Sign in as `fleet-audit` and open `PILOT-L1042`. The fixture records 240 kg dispatched, 228 kg accepted, ₹21,600 quoted, and ₹20,900 net settled. The ₹700 settlement gap, the ₹5,600 lot contribution, the signed adjustment, and the eight activity records come from synthetic inputs. The output weight field stays unrecorded where the fixture supplies no measurement.

`LOOP_PILOT_DIR` selects a dedicated data directory and defaults to `.pilot-data`. `LOOP_PILOT_PORT` defaults to `3030`. Use `npm run dev` to open the separate public demonstration, including its illustrative savings calculator.

## Operating roles and approval gates

| Role | Allowed actions |
| --- | --- |
| Receiving | Create, correct and bulk-import intake, record pack identifiers and weights, download the source intake CSV |
| Engineering | Review and link Navigator assessment evidence, record an engineering referral, retrieve linked source reports |
| EHS | Record existing site safety review references and active holds, inspect supporting evidence |
| Disposition reviewer | Record an approved site recycling disposition after evidence, EHS, and quote checks and view reviewed evidence and commercial references |
| Custody coordinator | Record the verified parties, destination, weight, time and custody reference once disposition is current |
| Processing | Record the accepted weight, receipt and batch on the same weight basis as custody |
| Finance | Record quote versions, partial or disputed settlements, documented signed adjustments and final settlement |
| Audit | Read scoped lot history and source evidence, export a lot or register |
| Site administration | View the scoped register, with approval permissions held by the corresponding operating roles |

The pilot uses a synthetic LFP pack family, net kilograms, one procedure revision, and INR excluding tax. Its 30-day evidence age is a fixture setting for demonstrating a block. A qualified partner must approve real battery families, evidence validity, and site procedures before they enter configuration. The pilot keeps active holds visible and blocks transfer in software. Release from hold and post-transfer safety exceptions remain under the existing site process. A qualified second-life referral preserves custody and review status without transferring a recycling decision into the application.

## Interfaces

| Endpoint | Purpose |
| --- | --- |
| `POST /api/login`, `GET /api/session`, `POST /api/logout` | Named account sign-in, scoped session discovery and sign-out |
| `GET /api/lots?q=&stage=&offset=` | Scoped, paginated searchable register |
| `POST /api/lots`, `GET /api/intake-template`, `POST /api/imports` | Manual and CSV receiving |
| `GET /api/lots/{id}` | Lot details, recommendation, current owner, and permitted audit fields |
| `POST /api/lots/{id}/{action}` | Role-controlled write with current `revision` |
| `GET /api/lots/{id}/evidence/{evidenceId}` | Authorized download of exact uploaded report bytes |
| `GET /api/imports/{batchId}` | Authorized CSV source snapshot, downloaded as plain text |
| `GET /api/lots/{id}/export`, `GET /api/register` | Scoped JSON and CSV exports |
| `GET /api/settlement-review`, `GET /api/settlement-review.csv` | Site-scoped settlement queue and same-basis financial review with inclusive UTC receiving dates |
| `POST /api/trial-evaluation` | Evaluate a paired study and return its summary with input digest |

Use the session cookie and same-origin `Origin` for writes. Signed-in writes require the session's `X-Loop-CSRF` token. Lot writes require an `Idempotency-Key`. Reusing the same key and request returns the original result. A changed request using that key, or an old record revision, returns HTTP 409. The user interface retains the active draft in the open tab when a request loses connectivity, and sends the same key when the request body is retried. Refresh to verify server state before making a separate decision. A browser restart clears open drafts.

The intake template extends the demonstration CSV with contract, timezone-aware receipt timestamp, weight basis and expected pack IDs. Separate multiple pack IDs with a pipe. The original import parser still accepts its established public columns. Bulk import retains a batch checksum and source file, reports accepted and rejected rows, and protects the lot and pack keys. Engineering uploads a Navigator JSON file and provides a procedure, test timestamp, identity source, instrument source and conditions reference. The server checks the decoded bytes and stores the source and SHA-256 hash. Quote and settlement inputs are validated to two decimal places.

## Storage and deployment review

- SQLite schema migration `001.sql` creates site-scoped lots, account sessions, pack claims, evidence and audit records. Each committed change updates the lot revision and appends a matching event in one transaction. Evidence versions and audit events have database protections against routine edit or deletion.
- Application access is restricted to the signed-in account's organization and site. The server enforces role permissions, CSRF checks, bounded imports and audit exports. Sessions use random identifiers, hashed server-side storage, expiry, an HTTP-only cookie, and a same-site policy. [OWASP session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)
- For a customer-hosted pilot, have its data owner approve the deployment region, access list, storage encryption, backup location, evidence use and retention. Bind the app to loopback behind the company's HTTPS reverse proxy, restrict ingress to approved users and networks, and set `LOOP_PILOT_ORIGIN` to the exact externally served HTTPS origin so the server validates the host and issues Secure cookies. Provision named accounts with an approved identity or account lifecycle process, replace the synthetic procedure and verify isolation before a real trial.
- The local seed supplies synthetic accounts. It provides a rehearsal for account separation and roles. Company sign-on, operational access and lifecycle integration, immutable off-host retention, and a reviewed procedure configuration are rollout tasks for an approved environment.
- Use `npm run pilot:backup -- /approved/new-snapshot-directory` to create an online-consistent SQLite snapshot in an available destination. The snapshot is verified and omits live sessions. Restore by starting the pilot with `LOOP_PILOT_DIR` set to the snapshot directory in an isolated environment, signing in with a permitted account and confirming lot, source evidence and event history before accepting writes. Keep the previous service data until the authorized cutover is verified. [Node SQLite backup API](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html)
- Company retention and deletion require an approved procedure covering evidence, audit history, sessions, attachments, and backup copies. Use synthetic or approved de-identified records until those policies are in place. The prototype uses a single app instance and database at one plant. Validate the site's lineage, correction, and settlement procedures, any automated ERP interface, and jurisdiction-specific reporting during a partner-approved trial.

## Pilot team materials

- [Six-week charter and measurement protocol](INDUSTRIAL-PILOT-TRIAL.md)
- [Prospect briefs, demonstration scripts and outreach drafts](INDUSTRIAL-PILOT-PROSPECTS.md)
- [Scorecard template](pilot/scorecard.csv)
- [Feedback register](pilot/feedback_register.csv)

## Signed Navigator references and mass accounting

An engineer can link a scoped, signed Navigator assessment to an exact received pack ID from the lot screen. The service records its assessment ID, decision, procedure and fingerprint in the lot history. Before approved transitions, it rechecks the current linked safety and assessment state. Changed or stale records require review. A second-life decision requires qualified follow-up. The recycler's existing site evidence, safety and disposition approvals remain required.

For a processing batch, the recycler can provide a measured recovered product mass as a subset of recorded output and separately weighed residue outside that output. Unaccounted mass is accepted input less recorded output and separate residue. The reported recovery percentage divides recovered product mass by accepted input. Use one recorded weighing basis and source reference. This calculation does not establish element recovery or grade.
