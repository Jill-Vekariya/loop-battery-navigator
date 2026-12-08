(function (root) {
  'use strict';

  const battery = typeof module !== 'undefined' && module.exports ? require('./engine.js') : root.LoopEngine;
  const version = 'recycler-workbench-2.0';
  const stages = Object.freeze(['intake', 'review', 'handoff', 'processing', 'settlement', 'closed']);
  const sampleLots = Object.freeze([
    Object.freeze({ id: 'DEMO-L1042', name: 'Fleet returns', supplier: 'Demo Fleet Services', sample: 'recycle', chemistry: 'LFP', receivedKg: 240, intakeRef: 'DEMO-RECEIPT-1042', segregationRef: 'DEMO-LOT-REVIEW-1042' }),
    Object.freeze({ id: 'DEMO-L1043', name: 'Warranty returns', supplier: 'Demo Fleet Services', sample: 'hold', chemistry: 'LFP', receivedKg: 160, intakeRef: 'DEMO-RECEIPT-1043', segregationRef: 'DEMO-LOT-REVIEW-1043' }),
    Object.freeze({ id: 'DEMO-L1044', name: 'Unidentified returns', supplier: 'Demo Collection Partner', sample: 'photo', chemistry: 'Unknown', receivedKg: 112, intakeRef: 'DEMO-RECEIPT-1044', segregationRef: '' }),
    Object.freeze({ id: 'DEMO-L1045', name: 'Second-life assessment', supplier: 'Demo Fleet Services', sample: 'candidate', chemistry: 'LFP', receivedKg: 180, intakeRef: 'DEMO-RECEIPT-1045', segregationRef: 'DEMO-LOT-REVIEW-1045' })
  ]);

  const field = (label, max, step = 1, min = 0) => Object.freeze({ label, min, max, step });
  const savingsFields = Object.freeze({
    lotsPerMonth: field('Lots received per month', 100000, 1, 1),
    hourlyRate: field('Loaded labour cost (₹/hour)', 1000000),
    adminBefore: field('Current admin minutes per lot', 10080, 0.1),
    adminAfter: field('Pilot admin minutes per lot', 10080, 0.1),
    repeatBeforePct: field('Current lots with repeat tests (%)', 100, 0.1),
    repeatAfterPct: field('Pilot lots with repeat tests (%)', 100, 0.1),
    repeatCost: field('Incremental cost per affected lot (₹)', 10000000),
    pickupBeforePct: field('Current lots with extra pickups (%)', 100, 0.1),
    pickupAfterPct: field('Pilot lots with extra pickups (%)', 100, 0.1),
    pickupCost: field('Incremental cost per affected lot (₹)', 10000000),
    recurringMonthly: field('Recurring costs per month (₹)', 100000000),
    setupCost: field('One-time setup cost (₹)', 1000000000)
  });
  const baseSavings = Object.freeze({
    lotsPerMonth: 60, hourlyRate: 600, adminBefore: 30, adminAfter: 18,
    repeatBeforePct: 15, repeatAfterPct: 8, repeatCost: 1200,
    pickupBeforePct: 6, pickupAfterPct: 3, pickupCost: 1000,
    recurringMonthly: 8000, setupCost: 36000
  });
  // Hold throughput and costs constant. Halve each modeled operational gain.
  const conservativeSavings = Object.freeze({
    ...baseSavings, adminAfter: 24, repeatAfterPct: 11.5, pickupAfterPct: 4.5
  });

  function amount(value, min, max) {
    if (typeof value === 'string' && /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) value = Number(value);
    return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : null;
  }

  function text(value) {
    return typeof value === 'string' && value.trim().length <= 120 ? value.trim() : '';
  }

  function lotId(value) {
    const id = text(value).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(id)) {
      throw new Error('Use 3–32 letters, digits, hyphens or underscores for the lot ID.');
    }
    if (id.startsWith('DEMO-')) throw new Error('The DEMO- lot ID prefix is reserved for examples.');
    return id;
  }

  function event(lot, stage, role, summary, reference, timestamp) {
    const actor = (lot.sample ? 'Demo ' : '') + role;
    return {
      ...lot, revision: lot.revision + 1,
      events: [...lot.events, { timestamp, actor, stage, summary, reference }]
    };
  }

  function rounded(value) {
    return Number(value.toFixed(2));
  }

  function calculateSavings(input, includeTime = true) {
    const values = {};
    const invalid = [];
    for (const [key, spec] of Object.entries(savingsFields)) {
      values[key] = amount(input?.[key], spec.min, spec.max);
      if (values[key] === null || (key === 'lotsPerMonth' && !Number.isInteger(values[key]))) invalid.push(key);
    }
    if (invalid.length) return { invalid, totals: null };

    const v = values;
    const staffHours = v.lotsPerMonth * 12 * (v.adminBefore - v.adminAfter) / 60;
    const staffValue = staffHours * v.hourlyRate;
    const repeatValue = v.lotsPerMonth * 12 * (v.repeatBeforePct - v.repeatAfterPct) / 100 * v.repeatCost;
    const pickupValue = v.lotsPerMonth * 12 * (v.pickupBeforePct - v.pickupAfterPct) / 100 * v.pickupCost;
    const directValue = repeatValue + pickupValue;
    const grossValue = directValue + (includeTime ? staffValue : 0);
    const annualRecurring = 12 * v.recurringMonthly;
    const steadyNet = grossValue - annualRecurring;
    const monthlyContributionPerLot = grossValue / (12 * v.lotsPerMonth);
    const firstYearCost = annualRecurring + v.setupCost;
    const breakEvenRaw = firstYearCost / (monthlyContributionPerLot * 12);
    return {
      invalid,
      values,
      includeTime,
      totals: {
        staffHours: rounded(staffHours), staffValue: rounded(staffValue),
        repeatValue: rounded(repeatValue), pickupValue: rounded(pickupValue),
        directValue: rounded(directValue), grossValue: rounded(grossValue),
        firstYearCost: rounded(firstYearCost), steadyNet: rounded(steadyNet),
        yearOneNet: rounded(grossValue - firstYearCost),
        directYearOneNet: rounded(directValue - firstYearCost),
        paybackMonths: steadyNet > 0 ? rounded(v.setupCost * 12 / steadyNet) : null,
        breakEvenLots: monthlyContributionPerLot > 0 && Number.isSafeInteger(Math.ceil(breakEvenRaw))
          ? Math.ceil(Math.max(0, breakEvenRaw - 1e-9)) : null
      }
    };
  }

  function state(header) {
    return {
      ...header, revision: 0, stage: 'intake', intake: null, review: null, handoff: null,
      processing: null, settlement: null, assessments: [], safety: null, events: []
    };
  }

  function createLot(id) {
    const seed = sampleLots.find((sample) => sample.id === id);
    if (!seed) throw new Error('Choose a fictional lot.');
    return state(seed);
  }

  function newLot(input) {
    const id = lotId(input.id);
    const name = text(input.name);
    const supplier = text(input.supplier);
    const receivedKg = amount(input.receivedKg, 0.01, 1000000);
    const expectedAssets = amount(input.expectedAssets, 1, 100);
    const chemistry = text(input.chemistry).toUpperCase();
    const intakeRef = text(input.intakeRef);
    if (!name || !supplier || !intakeRef) throw new Error('Enter a lot name, supplier reference and receiving record reference.');
    if (receivedKg === null) throw new Error('Enter a positive received weight in kilograms, up to 1,000,000 kg.');
    if (!Number.isInteger(expectedAssets)) throw new Error('Enter a whole number of expected battery records from 1 to 100.');
    if (!['LFP', 'NMC', 'UNKNOWN'].includes(chemistry)) throw new Error('Chemistry must be LFP, NMC or Unknown.');
    return state({
      id, name, supplier, chemistry: chemistry === 'UNKNOWN' ? 'Unknown' : chemistry,
      receivedKg, expectedAssets, intakeRef, segregationRef: text(input.segregationRef)
    });
  }

  function amendIntake(lot, changes, timestamp = new Date().toISOString()) {
    if (lot.sample || lot.stage !== 'review') throw new Error('Only your lots awaiting disposition can update receiving evidence.');
    const corrected = newLot({ ...lot, ...changes, id: lot.id, name: lot.name, supplier: lot.supplier });
    const { chemistry, expectedAssets, receivedKg, intakeRef, segregationRef } = corrected;
    const intake = { ...lot.intake, chemistry, receivedKg, intakeRef, segregationRef, correctedAt: timestamp };
    return event({ ...lot, chemistry, expectedAssets, receivedKg, intakeRef, segregationRef, intake },
      'intake-update', 'Intake operator', 'Intake evidence corrected', intakeRef, timestamp);
  }

  function assessmentInput(report) {
    const input = report && Object.hasOwn(report, 'input') ? report.input : report;
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Use a Battery Navigator assessment JSON record.');
    const keys = Object.keys(input);
    if (keys.some(key => !Object.hasOwn(battery.defaults, key))) throw new Error('Unexpected assessment fields. Use a Navigator report export.');
    for (const [key, value] of Object.entries(input)) {
      const numeric = battery.defaults[key] === null || typeof battery.defaults[key] === 'number';
      if (value !== null && typeof value !== 'string' && !(numeric && typeof value === 'number' && Number.isFinite(value))) {
        throw new Error('Invalid assessment value in ' + key + '.');
      }
      if (typeof value === 'string' && value.length > 2000) throw new Error('Assessment field ' + key + ' is too long.');
    }
    const id = text(input.id);
    if (!id) throw new Error('The assessment must contain a battery ID.');
    return { ...input, id };
  }

  function linkAssessment(lot, report, sourceName, checksum, timestamp = new Date().toISOString()) {
    if (lot.sample || lot.stage !== 'review') throw new Error('Link evidence to your own lot after intake and before disposition is recorded.');
    const input = assessmentInput(report);
    const previous = lot.assessments.find(item => item.input.id.toUpperCase() === input.id.toUpperCase());
    if (previous && battery.assess(previous.input).code === 'safety_hold') {
      throw new Error('Linked evidence that triggered a safety hold is locked in this workspace.');
    }
    if (!previous && lot.assessments.length >= 100) throw new Error('This workspace supports up to 100 battery records per lot.');
    const assessment = {
      input, filename: text(sourceName), checksum: /^[a-f0-9]{64}$/.test(checksum ?? '') ? checksum : null
    };
    const assessments = lot.assessments.filter(item => item !== previous).concat(assessment);
    return event({ ...lot, assessments }, 'evidence', 'Test engineer',
      (previous ? 'Updated evidence for ' : 'Linked evidence for ') + input.id,
      assessment.checksum || assessment.filename, timestamp);
  }

  function unlinkAssessment(lot, id, timestamp = new Date().toISOString()) {
    if (lot.sample || lot.stage !== 'review') throw new Error('Evidence can be adjusted before review only.');
    const recorded = lot.assessments.find(item => item.input.id === id);
    if (!recorded) throw new Error('This battery record is already unlinked.');
    if (battery.assess(recorded.input).code === 'safety_hold') throw new Error('Evidence that triggered a safety hold is locked.');
    return event({ ...lot, assessments: lot.assessments.filter(item => item !== recorded) }, 'evidence',
      'Test engineer', 'Unlinked evidence for ' + id, recorded.checksum || recorded.filename, timestamp);
  }

  function recordSafety(lot, status, reference, timestamp = new Date().toISOString()) {
    if (lot.sample || lot.stage === 'intake' || lot.safety?.status === 'hold') throw new Error('This lot cannot change its safety record here.');
    if (status !== 'hold' && (status !== 'cleared' || lot.stage !== 'review')) throw new Error('Select a documented safety status before review.');
    const ref = text(reference);
    if (!ref) throw new Error('Enter the site safety record reference.');
    return event({ ...lot, safety: { status, ref, timestamp } }, 'safety', 'EHS reviewer',
      status === 'hold' ? 'Site safety hold recorded' : 'Site safety review reference recorded', ref, timestamp);
  }

  function reviewGate(lot) {
    const inputs = lot.sample ? [battery.samples[lot.sample]] : lot.assessments.map(item => item.input);
    const assessments = inputs.map(input => battery.assess(input));
    const common = { assessments, assessment: assessments[0] ?? null };
    const disposition = (code, label, owner, detail) => ({ ...common, code, label, owner, detail });
    if (lot.safety?.status === 'hold' || assessments.some(result => result.code === 'safety_hold')) {
      return disposition('hold', 'Safety hold', 'EHS reviewer',
        'A lot or linked battery has a reported safety concern. Follow the site’s EHS procedure. Review and physical handoffs are locked here.');
    }
    const evidence = lot.intake || lot;
    const pending = [];
    if (!evidence.segregationRef) pending.push('Record the lot-wide review reference.');
    if (!lot.sample) {
      if (lot.safety?.status !== 'cleared') pending.push('Record a documented lot safety review.');
      if (lot.chemistry === 'Unknown') pending.push('Confirm the lot chemistry.');
      if (!assessments.length || assessments.length !== lot.expectedAssets) pending.push('Link one valid battery record per expected asset.');
      if (inputs.some(input => input.chemistry !== lot.chemistry)) pending.push('Resolve any linked chemistry that differs from the lot chemistry.');
    }
    if (pending.length) return disposition('evidence', 'Evidence needed', 'Intake lead', pending.join(' '));
    if (assessments.some(result => ['candidate', 'repair_review', 'application_review', 'performance_review'].includes(result.code))) {
      return disposition('engineering', 'Engineering review', 'Test engineer',
        'At least one linked battery requires a different technical review. Document its disposition under the site’s approved procedure before routing the whole lot.');
    }
    if (!assessments.length || assessments.some(result => result.code !== 'recycle_review')) {
      pending.push('Supply assessment evidence supporting a referenced recycling review.');
    }
    if (pending.length) return disposition('evidence', 'Evidence needed', 'Intake lead', pending.join(' '));
    return disposition('ready', 'Recycling review', 'Disposition reviewer',
      'Linked battery evidence and lot review references support a recycling review. Record the site reviewer’s disposition before handoff.');
  }

  function costs(payload) {
    const rawAcquisition = payload.acquisitionCost;
    const rawOther = payload.additionalCost;
    const acquisition = amount(rawAcquisition, 0, 100000000);
    const other = amount(rawOther, 0, 100000000);
    if ((rawAcquisition?.toString().trim() && acquisition === null) || (rawOther?.toString().trim() && other === null)) {
      throw new Error('Enter non-negative acquisition and additional costs, or leave them blank.');
    }
    return {
      acquisitionCost: acquisition === null ? null : rounded(acquisition),
      additionalCost: other === null ? null : rounded(other),
      complete: acquisition !== null && other !== null
    };
  }

  function advanceLot(lot, action, payload, timestamp = new Date().toISOString()) {
    if (lot.stage !== action || action === 'closed' || !stages.includes(action)) {
      throw new Error('Complete the preceding workflow steps first.');
    }
    if (action !== 'intake') {
      const gate = reviewGate(lot);
      if (gate.code !== 'ready') throw new Error(gate.detail);
    }

    let record;
    let actor;
    let summary;
    if (action === 'intake') {
      const receivedKg = amount(payload.receivedKg, 0.01, 1000000);
      const intakeRef = text(payload.intakeRef);
      if (receivedKg === null || !intakeRef) throw new Error('Enter a positive received weight and a receiving record reference.');
      record = { receivedKg, intakeRef, segregationRef: text(payload.segregationRef), chemistry: lot.chemistry };
      actor = 'Intake operator';
      summary = 'Receiving evidence recorded';
    } else if (action === 'review') {
      const reviewRef = text(payload.reviewRef);
      const quoteRef = text(payload.quoteRef);
      const quoteNet = amount(payload.quoteNet, -100000000, 100000000);
      if (!reviewRef || !quoteRef || quoteNet === null) throw new Error('Enter a review record, a quote reference and a net quoted amount.');
      const breakdown = costs(payload);
      record = {
        reviewRef, quoteRef, quoteNet: rounded(quoteNet), route: 'Recycling', technicalRuleVersion: battery.version,
        acquisitionCost: breakdown.acquisitionCost, additionalCost: breakdown.additionalCost,
        quoteContribution: breakdown.complete ? rounded(rounded(quoteNet) - breakdown.acquisitionCost - breakdown.additionalCost) : null
      };
      actor = 'Disposition reviewer';
      summary = 'Referenced recycling disposition recorded';
    } else if (action === 'handoff') {
      const destination = text(payload.destination);
      const transferRef = text(payload.transferRef);
      const dispatchKg = amount(payload.dispatchKg, 0.01, lot.intake.receivedKg);
      if (!destination || !transferRef || dispatchKg === null) throw new Error('Enter a destination, custody reference, and positive dispatch weight up to received weight.');
      record = { destination, transferRef, dispatchKg };
      actor = 'Dispatch coordinator';
      summary = 'Custody handoff recorded';
    } else if (action === 'processing') {
      const batchRef = text(payload.batchRef);
      const acceptedKg = amount(payload.acceptedKg, 0.01, lot.handoff.dispatchKg);
      const outputKg = amount(payload.outputKg, 0, acceptedKg ?? 0);
      if (!batchRef || acceptedKg === null || outputKg === null) {
        throw new Error('Enter a batch reference and accepted weight up to dispatched weight. Reported output must be between zero and the accepted weight.');
      }
      record = {
        batchRef, acceptedKg, outputKg,
        weightDifferenceKg: rounded(lot.handoff.dispatchKg - acceptedKg)
      };
      actor = 'Processing lead';
      summary = 'Processing batch and reported output recorded';
    } else {
      const settlementRef = text(payload.settlementRef);
      const credit = amount(payload.credit, 0, 100000000);
      const fees = amount(payload.fees, 0, 100000000);
      if (!settlementRef || credit === null || fees === null) {
        throw new Error('Enter a settlement reference, credited amount and deductions.');
      }
      const actualNet = rounded(rounded(credit) - rounded(fees));
      const breakdown = costs(payload);
      const contribution = breakdown.complete ? rounded(actualNet - breakdown.acquisitionCost - breakdown.additionalCost) : null;
      record = {
        settlementRef, credit: rounded(credit), fees: rounded(fees), actualNet,
        variance: rounded(actualNet - lot.review.quoteNet),
        acquisitionCost: breakdown.acquisitionCost, additionalCost: breakdown.additionalCost,
        actualContribution: contribution,
        contributionVariance: contribution === null || lot.review.quoteContribution === null
          ? null : rounded(contribution - lot.review.quoteContribution)
      };
      actor = 'Finance analyst';
      summary = 'Quote and actual net proceeds reconciled';
    }

    return event({
      ...lot, [action]: { ...record, timestamp, actor: lot.sample ? 'Demo ' + actor : actor },
      stage: stages[stages.indexOf(action) + 1]
    }, action, actor, summary, null, timestamp);
  }

  const api = Object.freeze({
    version, stages, sampleLots, createLot, newLot, amendIntake, reviewGate, advanceLot, linkAssessment, unlinkAssessment, recordSafety,
    savingsFields, baseSavings, conservativeSavings, calculateSavings
  });
  root.LoopRecyclerEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
