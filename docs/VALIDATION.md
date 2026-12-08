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
| Form editing, navigation and responsive presentation | Exercised manually |
| Local record saving and reopening | Exercised manually |
| JSON import with omitted efficiency | Passed; the value remained missing and application review was required |
| Automated capture of an exported report download | Timed out; successful downloaded-file capture was not confirmed |

JSON export and print actions are implemented. The timed-out download capture must not be represented as a confirmed export round trip or complete end-to-end coverage. To close that gap, download a report in a normal browser, inspect its contents, then reimport it and compare the resulting input and route. Record the browser, commit and result.

## Limits and regression practice

There are no real battery measurements, live OCR tests, equipment integrations or authenticated review journeys in this prototype. Multi-battery compatibility, evidence freshness, source-document authenticity and surge-duration modeling remain future work.

For changes to routing or calculations, add a focused regression case that demonstrates the behavioral risk. Re-run verification and check the affected browser scenario. Record actual outcomes and unresolved issues; do not infer a pass from the absence of a visible error.
