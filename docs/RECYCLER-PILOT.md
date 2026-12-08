# Loop Engineering recycler pilot

## The buyer and the decision

The first buyer is a plant operations leader with a repeatable EV pack return stream, an existing authorized recycling process and access to lot-level receiving and settlement records. The pilot tests whether linking those records reduces avoidable work and exposes discrepancies earlier. Operations sponsors the trial, EHS and engineering own safety and disposition decisions, and Finance validates the cost model.

The scope is one facility and an agreed chemistry and form factor. Start with a supplier or fleet stream that can provide batch identity and custody references. Treat second-life as a qualified review path when appropriate. The pilot’s core value is measurable on a recycling-only stream.

### A 60-second pitch

Your team already weighs, sorts, tests and processes batteries. When receipts, decisions and settlements live in separate files, it takes time to reconstruct what happened to a lot and why the final payment differs from the quote. Loop brings the evidence and handoffs into one record. It shows missing documentation before review, keeps unresolved safety holds visible, and compares what the processing line accepted and what Finance settled with the original record. We propose a six-week pilot on one intake line. Your team keeps the approvals and required checks, and we measure whether Loop reduces admin time and avoidable repeat work enough to justify adoption.

## From supplier to settlement

| Step | What the recycler needs to know | Opportunity to measure | Pilot evidence |
| --- | --- | --- | --- |
| Source and book | Supplier, agreed material stream, contract basis, pickup and receipt expectations | Extra pickups, rejected arrivals, administrative time | Supplier reference, initial quote or agreement, collection record |
| Receive and identify | Lot ID, net received weight, confirmed model or chemistry, custody and exceptions | Time per intake, evidence completeness, rekeying | Receiving and weigh records, reference list, lot-wide review |
| Review the route | Unresolved concerns, linked assessment and approved recycling or alternate review | Avoidable repeat work and review cycle time | Condition reports, qualified decision reference, reason codes |
| Transfer custody | Approved destination, dispatch weight, recipient and custody acknowledgement | Unassigned transfers, missing acknowledgements | Handoff reference, time, destination and dispatch weight |
| Record processing | Plant or partner batch, accepted weight, reported output and residual records | Intake-to-processing variance, batch traceability | Accepted weight and batch report. Compare mass on the same basis |
| Reconcile and learn | Quote basis, credited amount, deductions, actual net and reason for variance | Variance, days to reconcile and repeat exceptions by supplier | Matched quote, invoice or settlement and adjustment evidence |

The workbench runs receiving, disposition review, custody handoff, processing record and settlement. It includes fictional examples and accepts de-identified pilot lots for browser-local evaluation. Bookings, plant equipment, source-file validation, supplier performance analytics and automatic transfers belong to later work after the buyer confirms value and controls. A mass entry in the prototype does not establish recovery efficiency, material purity or a closed mass balance. Settlement net is a commercial amount on an agreed basis. The workbench calculates contribution when both acquisition and additional costs outside that basis are entered.

## What the research supports

| Evidence | Implication for the pitch |
| --- | --- |
| The IEA reports that global recycling capacity exceeds available feedstock. It also discusses how lower-cost chemistries such as LFP challenge models based on recovered mineral value. | Use contract terms and stream-specific data. Lead with cost per lot and reliable evidence rather than one assumed material value. [IEA, Global EV Outlook 2026, EV batteries and recycling](https://www.iea.org/reports/global-ev-outlook-2026/electric-vehicle-batteries/) |
| Argonne’s EverBatt models collection and transportation alongside plant process costs. | Ask Finance for incremental haul, handling and testing costs. A handling workflow pilot cannot establish a plant's recovery cost or yield. [Argonne National Laboratory, EverBatt report, sections 4 and 5](https://publications.anl.gov/anlpubs/2019/07/153050.pdf) |
| Montes and colleagues evaluate battery condition, technical fit and economics as separate stages. UL 1974 addresses the sorting and grading process for applicable repurposing or remanufacturing. | Keep second-life assessment, destination decisions, and commercial review distinct. Use the recycler's approved criteria and qualified sign-off. [Montes et al., Batteries 2022](https://doi.org/10.3390/batteries8090122) · [UL Solutions](https://www.ul.com/services/second-life-electric-vehicle-battery-repurposing-facility-certification) |
| India's centralized EPR portal supports applicable registration, returns and certificate exchange under the Battery Waste Management Rules. | Have Compliance map verified receiving, processing and other required records to its current obligations. The pilot does not submit returns or issue certificates. [CPCB portal](https://eprbattery.cpcb.gov.in/) · [MoEF&CC parliamentary response, 18 December 2025](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2205804) |

### Positioning in a recycler's current systems

- **ERP, warehouse or plant systems.** Map the same lot IDs and finance references. Ask whether a short configuration project in the incumbent system could deliver the same outcome. Compare the usable effort and cost, including doing nothing.
- **Battery diagnostics.** A validated test provider can supply evidence for qualified review. [AVILOO](https://aviloo.com/en/aviloo-certified) is an example of a provider focused on used-EV battery condition.
- **Passports and supplier traceability.** A passport platform may provide or consume structured records. [Circulor](https://circulor.com/battery-passport) is an example focused on digital battery passports. Check existing data rights and interfaces with the customer.

### Example prospect to qualify

BatX Energies describes authorized OEM take-back, fleet collection and feedstock grading. Its stated workflow makes a single-stream intake and settlement comparison a reasonable discovery topic. Ask where the intake record, custody references and contract settlement diverge today and what its current software already covers. This is a research lead. [BatX Energies, Recycling Solutions for OEMs](https://www.batxenergies.com/solutions)

## Model the economics using site data

| Base assumption | Example |
| --- | --- |
| Volume | 60 lots/month, 720/year |
| Active admin effort | 30 to 18 min/lot at ₹600/hour |
| Lots with avoidable repeat tests | 15% to 8% at ₹1,200 incremental cost per affected lot |
| Lots with avoidable extra pickups | 6% to 3% at ₹1,000 incremental cost per affected lot |
| Recurring and setup costs | ₹8,000/month plus ₹36,000 once |

The base example values 144 staff hours at ₹86,400 a year and models ₹82,080 in direct costs avoided. Total operating value is ₹1,68,480 a year. After ₹1,32,000 in first-year costs, the modeled benefit is ₹36,480 including valued staff time. Direct costs alone give a first-year net of −₹49,920. If the pilot delivered half of the operational gains, first-year net including staff time would be −₹47,760. The full illustrative scenario breaks even on a first-year basis at 48 lots per month and has approximately six months of setup payback at 60 lots per month.

Costs are placeholders, not a commercial offer. Use invoices and comparable activities to avoid double counting labour. Only count observed avoidable repeat work and rescheduled pickups. Required safety and quality checks stay in scope. Volume and improvements are assumed from month one. Actual ramp, taxes, integration and pricing can change the case. Leave possible recovered revenue or material-yield gains out until independently verified.

## Six-week pilot agreement

1. **Week 1.** Name an owner in Operations, EHS and Finance. Share 15 de-identified historical lot records through the company's approved channel. Agree definitions, baseline inclusion criteria and locations of source records.
2. **Weeks 2–4.** Work through 25–40 incoming lots in parallel with the current workflow. Match by stream, supplier and exception status where feasible. Log actual active minutes by role and verify avoidable repeat checks or trips case by case. Use the approved site process to handle any disagreement.
3. **Weeks 5–6.** Walk sample records against receipts, custody and plant evidence. Finance checks direct costs and the value of time separately, and reconciles the available completed settlements. Keep immature settlements open and review them once source invoices are available.
4. **Decision.** Consider extending the pilot if median active admin time falls by at least 20%, at least 95% of applicable lot records contain the required evidence, observed mandatory checks and holds have zero bypasses, and Finance validates positive steady-state value. Match measurement windows, show denominators and report open exceptions. Verify any production build with the site's data governance, engineering and compliance teams.

The proposed offer is a fixed-scope paid pilot. Agree the fee, integration effort, required access and acceptance measures before commitment. Consider a site subscription only after reviewing pilot evidence.

### Suggested demo sequence

1. Open **Lot workbench** and process **DEMO-L1042** through the five steps. Open **Activity and references** and point to the evidence behind the ₹700 settlement variance.
2. Switch to **DEMO-L1043**, record its fictional intake and show the safety hold. Open the linked original battery assessment if the buyer wants the rationale. Use **DEMO-L1044** to show missing evidence and **DEMO-L1045** for engineering review.
3. Open **Savings model**. Toggle the value of staff time, select **Conservative**, and replace volume and event costs with the buyer's numbers during the discussion.
4. Close with the ask for one site, one stream, 15 de-identified records and an operations sponsor.
