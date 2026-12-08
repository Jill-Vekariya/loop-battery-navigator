# Architecture

## Current implementation

The demonstration runs entirely in the browser. It uses no application server or database. The Node development server serves static files; it is not a production battery-data service.

| Component | Responsibility |
| --- | --- |
| [index.html](../public/index.html) | Page structure, tabs, scenario controls and explanatory content |
| [style.css](../public/style.css) | Responsive layout, status presentation and print styling |
| [engine.js](../public/engine.js) | Deterministic assessment, input validation, calculations and five fictional records |
| [app.js](../public/app.js) | Form state, rendering, file preview/import/export and local saving |
| [master-prompt.txt](../public/master-prompt.txt) | Future product specification |
| [engine.test.cjs](../tests/engine.test.cjs) | Node-based assessment checks |

`LoopEngine.assess(input)` returns a route, reasons, missing fields, detailed checks, calculated metrics and a rule-version identifier. Browser and CommonJS exports expose the same engine. Assessment does not mutate the caller’s record.

## Evidence and decision flow

Inputs contain operator-declared outcomes, reference identifiers and numeric planning data. These references are text, not independently verified source documents. The engine evaluates safety failures first, then data conflicts, required evidence, performance outcomes, explicit disposition requests and application fit.

Unknown evidence remains unknown. Missing quantities return `null`; they are not silently converted to zero. Numeric validation rejects invalid ranges and non-finite values. Peak ratings below continuous ratings trigger review. Capacity measurements reported as non-comparable cannot establish retention.

Evidence checks and planning metrics remain separate. A displayed energy estimate does not clear an unresolved safety assessment. “Second-life candidate” always retains the engineering-approval boundary. There is no universal capacity cutoff that automatically selects reuse or recycling.

## Calculation model

Capacity retention is `measuredAh / referenceAh × 100`, only when valid comparable measurements are reported. A measurement above its reference is flagged rather than clamped.

Usable AC energy is:

```text
measuredKWh × usablePct/100 × efficiencyPct/100 × (1 − reservePct/100)
```

Measured energy already represents the entered battery’s condition; capacity retention is not applied a second time. The usable-window factor must describe an additional restriction relative to the measurement window. The demo cannot independently confirm that relationship.

Required energy is `loadKw × runtimeHours`; estimated constant-load runtime is usable AC energy divided by AC load. Continuous and peak checks separately compare the AC load with both the inverter AC rating and battery DC rating multiplied by the planning efficiency. Using one efficiency for all checks is an illustrative assumption.

Surge duration, thermal derating, voltage architecture, BMS current limits and system integration are not fully modeled. Passing these simplified checks does not establish a deployable design.

## Browser records

JSON imports accept one supported assessment object or an exported report containing `input`. Unknown fields and unsupported value types are rejected. Omitted numeric fields remain missing, including omitted efficiency. Current file limits are 1 MB for JSON and 8 MB for supported images.

Saved assessments use `loop-battery-demo-assessments-v1` in `localStorage`, with a 100-record limit. Reopening a record recalculates its route under the current engine. This is convenient local persistence, not immutable audit storage.

## Production priorities

Before operational use, add authenticated roles, tenant isolation, verified evidence storage, approved model/application-specific rules, qualified approvals and durable audit history. Then validate instrument/BMS adapters, measurement conditions, surge behavior and uncertainty. Feedback-driven changes require offline evaluation and approved version releases. The master prompt describes this future scope in greater detail.
