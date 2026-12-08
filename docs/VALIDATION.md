# Validation record

This record describes verification of the demonstration software, not validation of battery-test methods, physical battery performance or regulatory conformity.

## Automated assessment checks

The engine suite contains **23 checks**. Run the repository verification command:

```sh
npm run verify
```

Coverage includes all five sample routes, deterministic behavior, safety precedence, unknown evidence, explicit repair/recycling references and separation of energy from continuous/peak power. Numeric checks cover absent values, invalid types, finite ranges, incompatible capacity conditions, conflicting power ratings, overflow and underflow.

The suite also checks DC-to-AC power comparison, measured-energy calculations without double-counting degradation, percentage boundaries and the absence of automatic recycling based only on low capacity. Passing checks establish those modeled behaviors; they do not validate real measurements supplied by an operator.

## Browser checks recorded during preparation

| Area | Recorded result |
| --- | --- |
| Five fictional scenario selections and displayed routes | Passed |
| Form editing and navigation | Passed in Chrome |
| Responsive presentation | Responsive CSS implemented; desktop visually checked; mobile device testing not performed |
| Local record saving and reopening | Exercised manually |
| JSON import with omitted efficiency | Passed; the value remained missing and application review was required |
| Public-site JSON report download | Passed in Chrome; completed download captured |
| Reimport of the downloaded public-site report | Passed; asset DEMO-LFP-001, 80% capacity retention and second-life-candidate route preserved |
| Master prompt on the published repository subpath | Loaded successfully |

The first automated download-capture attempt on the localhost preview timed out. The public GitHub Pages download and reimport were subsequently verified successfully in Chrome on 2026-12-08 against commit `6f90c10100fb9a93d2d7a7c529b3cab63fda9fd9`. The initial [GitHub Actions run](https://github.com/Jill-Vekariya/loop-battery-navigator/actions/runs/48004194766) passed application validation, artifact packaging and publication.

The print-report action is implemented but print-output capture was not tested. These checks do not establish complete coverage of every browser or user journey.

## Recycler workbench verification

On 8 December 2026, the original 23 Navigator checks and 15 recycler checks passed. The recycler tests cover sample and manual lot routing, complete matching assessment evidence, safety precedence, signed quote and settlement math, contribution, the scenario model and CSV input and output.

In Chrome, a de-identified test lot went from manual intake through linked Navigator JSON, documented safety review, disposition, custody, processing and settlement. The ₹700 settlement gap and ₹900 contribution variance remained visible after reloading. CSV template import, duplicate rejection, search, register export and the base, direct-only and conservative savings results were checked in the browser. Five main views fit a 375 px content viewport without horizontal overflow. The sample safety hold blocked a simulated handoff.

## Private industrial pilot verification

The private pilot was exercised with Node.js 24 and synthetic accounts. The following checks were recorded on 8 December 2026.

| Check | Observed result |
| --- | --- |
| `npm run verify` | All 38 Navigator and browser workbench checks passed. |
| `npm run verify:pilot` | All 11 HTTP and database tests passed. These cover role permissions, organization and site isolation, held-lot blocks, evidence expiry, approval invalidation, quote revisions, CSV duplicate handling, retries, and backup restoration. |
| Normal startup and `npm run pilot:demo` | The synthetic lot `PILOT-L1042` reached closed settlement and kept eight activity records. The accepted weight was 12 kg below the dispatched weight. Net settlement was ₹700 below the quote and recorded contribution was ₹5,600. |
| Chromium workflow | The pilot ran from receiving through Finance across seven roles. A simulated loss of the intake response preserved the draft. Retrying with the same request key recovered the saved record and produced one intake event. |
| Responsive layout and export | The completed lot and its JSON export were checked at desktop, 768 px tablet and 390 px mobile widths. The smaller views had no horizontal overflow. |
| Durable records | A closed synthetic lot reopened after a server restart. The backup restored the lot and its audit history without carrying live sessions. |

Pilot checks establish the software behavior for the synthetic stream and staged procedure. Actual plant performance, partner integration, approved company procedures, and cost savings require supervised evaluation under the [trial charter](INDUSTRIAL-PILOT-TRIAL.md).

## Battery Decision Navigator verification

The following checks ran on 8 December 2026 with synthetic battery data.

| Check | Observed result |
| --- | --- |
| `npm run verify:navigator` | All 14 tests passed. Coverage includes the eight fixtures, compatible units and time-series integrity, rule versions, surge and module gates, scoped account provisioning, source and audit immutability, authorized hold release, evidence reconciliation and passport history. |
| Browser assessment rehearsal | Chromium completed intake, retained the original label photo, extracted the printed serial with local Tesseract, recorded four engineer-reviewed evidence types, and exported the approver's signed technical passport. The verified case calculated approximately 78% retention. |
| Browser layouts and export | The public cases and reviewed private asset rendered at 1440 px, 768 px and 390 px. The public JSON case export and private passport downloads both opened and contained the expected results. |
| Browser evidence reconciliation | An engineer compared conflicting surge durations of 20 s and 3 s, retained the reviewed source and submitted a new assessment. The approver recorded a second scoped decision. The passport included both decisions and the reconciliation event. |
| Existing database migration | A fresh copy of the earlier SQLite schema upgraded to schema version 2. The previously closed recycler lot and its eight revisions remained intact. |
| Assessment database migration | Upgrading schema version 2 to version 3 preserved an unchanged signed assessment and its review status. |
| Earlier features | All 38 original demonstration checks and all 11 recycler pilot tests passed alongside the Navigator checks. |

## Limits and regression practice

The builds use synthetic battery measurements in verification. The browser demonstration uses local records. The private apps add authenticated review and evidence freshness checks under synthetic policies. Physical test methods, live hardware, company-specific thresholds, source authenticity and operational deployment require partner validation.

For changes to routing or calculations, add a focused regression case that demonstrates the behavioral risk. Re-run verification and check the affected browser scenario. Record actual outcomes and unresolved issues; do not infer a pass from the absence of a visible error.
