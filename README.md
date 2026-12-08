# Loop Engineering · Battery Decision Navigator

A browser-based concept demonstration for exploring the next justified action for a retired EV battery. It brings entered identity, assessment outcomes, capacity measurements and application requirements into a transparent decision workflow.

**This is a public software demonstration using fictional examples.** It does not inspect batteries, verify reports, measure health, certify safety or authorize deployment. “Loop Engineering” is a working project name.

## Try it locally

Use Node.js 22 or newer and npm. From the repository root:

```sh
npm ci
npm run verify
npm run dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). No API keys or external packages are required. Stop the development server with `Ctrl+C`.

**Live demo:** [Open the Battery Decision Navigator](https://jill-vekariya.github.io/loop-battery-navigator/)

**Source:** [Jill-Vekariya/loop-battery-navigator](https://github.com/Jill-Vekariya/loop-battery-navigator)

Pushes to `main` run verification before GitHub Pages publication. See the [deployment guide](docs/DEPLOYMENT.md).

## What you can explore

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

The application is plain HTML, CSS and JavaScript. A deterministic engine evaluates entered declarations and planning quantities. There is no backend, authentication, OCR, AI inference, hardware connection, test-equipment integration, regulatory certification or remaining-life prediction.

The [master build prompt](public/master-prompt.txt) describes a broader future product, including approved procedures, accountable review and controlled improvement. Those requirements are a blueprint, not a list of implemented features.

## Project guide

- [Architecture and calculations](docs/ARCHITECTURE.md)
- [Deployment and release checks](docs/DEPLOYMENT.md)
- [Validation coverage and limitations](docs/VALIDATION.md)
- [Security and data handling](SECURITY.md)
- [Contribution guidance](CONTRIBUTING.md)

Only fictional or non-sensitive demonstration data belong in this public project. Do not commit real battery histories, customer records, credentials or private company documents.

## Licensing

The project is currently **UNLICENSED**. No open-source license has been selected. Public visibility does not by itself grant an open-source license; any broader use or distribution requires an appropriate permission or license from the rights holder.
