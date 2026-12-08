# Loop Engineering · Battery Decision Navigator

A browser-based demonstration for battery recyclers. Follow a lot from intake, through disposition and custody, to processing and settlement. The original battery assessment remains available for reviewing entered technical evidence.

**The workbench is for pilot evaluation.** It includes fictional examples and accepts de-identified lot records. It records entered references and decisions. Site-approved procedures and reviewers govern actual operations. “Loop Engineering” is a working project name.

## Try it locally

Use Node.js 22 or newer and npm. From the repository root:

```sh
npm ci
npm run verify
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). No API keys or external packages are required. Stop the development server with `Ctrl+C`.

**Live GitHub Pages demo:** [Open the Battery Decision Navigator](https://jill-vekariya.github.io/loop-battery-navigator/)

**Source:** [Jill-Vekariya/loop-battery-navigator](https://github.com/Jill-Vekariya/loop-battery-navigator)

Pushes to `main` run verification before GitHub Pages publication. See the [deployment guide](docs/DEPLOYMENT.md).

## Battery Decision Navigator

Explore eight fictional battery cases at [the local static demo](http://127.0.0.1:3000/navigator/index.html). The separate signed-in workspace adds controlled evidence, deterministic assessment, engineering submission, scoped approval and technical passport export.

After seeding the pilot accounts, run `npm run navigator:seed` and `npm run pilot:start` with Node.js 24. Open [the private assessment workspace](http://127.0.0.1:3030/navigator). See the [Navigator guide](docs/NAVIGATOR.md) for the full setup, procedure, role and adapter details.

## Private industrial pilot

The repository includes an authenticated local workbench for synthetic lot data. It records receiving, evidence, authorized disposition, custody, processing, and signed settlements in a durable database with site-scoped access and audit events.

Run `npm run pilot:seed` and `npm run pilot:start` with Node.js 24. Run `npm run pilot:demo` in a second terminal to create the example lot. The [private pilot guide](docs/INDUSTRIAL-PILOT.md) covers accounts, normal use, verification, and the deployment review. The [trial charter](docs/INDUSTRIAL-PILOT-TRIAL.md) and [prospect briefs](docs/INDUSTRIAL-PILOT-PROSPECTS.md) cover the buyer evaluation.

Sign in as Finance, a disposition reviewer or Audit to open **Settlement review**. Review open lots, age, final quote variance and recorded contribution by currency and tax basis. Download a receiving cohort or evaluate the fictional paired study in `docs/pilot/paired-evaluation.example.json`.

## Recycler pilot demonstration

- **Lot workbench.** Create a lot or load the CSV template, then record intake. Link one Navigator assessment JSON file per battery ID and record the lot safety review reference. Resolve all gates before recording a reviewed disposition, custody handoff, processing batch and settlement.
- **Records and economics.** Search or filter lots, export the register as CSV and the individual lot history as JSON, and compare quote and settlement on the same basis. Include acquisition and other direct costs to see lot contribution. Pilot lots save in this browser. Sample lots reset on reload.
- **Savings model.** Edit assumptions in INR, compare base and conservative cases, separate staff time from direct costs and export the calculation.
- **Pilot & research.** Review the proposed six-week pilot, evidence requirements and research sources. The [recycler pilot brief](docs/RECYCLER-PILOT.md) includes the business case and demo sequence.

## Battery assessment scenarios

| Fictional scenario | Expected route |
| --- | --- |
| Photo only | Assessment incomplete |
| Second-life candidate | Candidate requiring engineering review |
| Safety concern | Safety hold |
| Power mismatch | Application review required |
| Recycling review | Referenced recycling review requested |

Change the form values to see the recommendation, reasons, missing evidence and calculations update. Safety failures take precedence. A favorable capacity percentage cannot override a hold, and adequate energy cannot compensate for insufficient power.

The interface supports temporary photo previews, JSON import, local record saving, JSON export and a print-report action. Photos are neither saved nor exported. Saved records remain in that browser’s `localStorage`; they are not a shared or controlled audit trail. The public-site JSON export/import round trip has been verified; see the [validation record](docs/VALIDATION.md).

## Implemented scope

The public demonstration uses plain HTML, CSS and JavaScript with a deterministic browser engine for entered declarations and planning quantities. The private pilot adds role-based sign-in, private evidence and audited lot records in a separate server process. Site-referenced engineering reviews govern pilot decisions.

The [master build prompt](public/master-prompt.txt) describes the intended product scope. See the [Navigator guide](docs/NAVIGATOR.md) for implemented interfaces and remaining deployment dependencies.

## Project guide

- [Architecture and calculations](docs/ARCHITECTURE.md)
- [Deployment and release checks](docs/DEPLOYMENT.md)
- [Validation coverage and limitations](docs/VALIDATION.md)
- [Security and data handling](SECURITY.md)
- [Contribution guidance](CONTRIBUTING.md)

Use fictional or de-identified test records. Keep company records, evidence and credentials outside the public source repository.

## Licensing

The project is currently **UNLICENSED**. No open-source license has been selected. Public visibility does not by itself grant an open-source license; any broader use or distribution requires an appropriate permission or license from the rights holder.

## Recycler acceptance release

See the [lot lineage, correction and readiness guide](docs/RECYCLER_ACCEPTANCE.md), [pilot offer](docs/STARTUP_COMMERCIAL.md), [private API](docs/startup-openapi.yaml), [jurisdiction and technical record notes](docs/BATTERY_RECORD_REGULATORY.md) and [offline battery model evaluation](research/README.md). Use Node.js 24 and `npm run verify` for the release checks. Run `node pilot/evaluation.cjs docs/pilot/paired-evaluation.example.json` for the fictional paired-pilot report.
