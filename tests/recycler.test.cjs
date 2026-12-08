'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { baseSavings, conservativeSavings, calculateSavings, createLot, reviewGate, advanceLot } = require('../public/recycler-engine.js');

const received = { receivedKg: 240, intakeRef: 'DEMO-RECEIPT', segregationRef: 'DEMO-LOT-REVIEW' };
const reviewed = { reviewRef: 'DEMO-DECISION', quoteRef: 'DEMO-QUOTE', quoteNet: 21600 };
const handedOff = { destination: 'Demo plant line', transferRef: 'DEMO-TRANSFER', dispatchKg: 240 };
const processed = { batchRef: 'DEMO-BATCH', acceptedKg: 228, outputKg: 96 };
const settled = { settlementRef: 'DEMO-SETTLEMENT', credit: 24500, fees: 3600 };

test('the complete journey preserves records, distinguishes weights and reconciles the quote', () => {
  let lot = createLot('DEMO-L1042');
  const original = structuredClone(lot);
  const stages = Object.entries({ intake: received, review: reviewed, handoff: handedOff, processing: processed, settlement: settled });
  for (const [action, data] of stages) lot = advanceLot(lot, action, data, '2026-12-08T09:00:00.000Z');
  assert.equal(lot.stage, 'closed');
  assert.equal(lot.review.quoteNet, 21600);
  assert.equal(lot.processing.acceptedKg, 228);
  assert.equal(lot.processing.outputKg, 96);
  assert.equal(lot.processing.weightDifferenceKg, 12);
  assert.equal(lot.settlement.actualNet, 20900);
  assert.equal(lot.settlement.variance, -700);
  assert.deepEqual(lot.events.map(({ stage }) => stage), stages.map(([stage]) => stage));
  assert.deepEqual(createLot('DEMO-L1042'), original);
});

test('a reported safety hold, incomplete evidence or second-life review blocks disposition', () => {
  for (const [id, code] of [['DEMO-L1043', 'hold'], ['DEMO-L1044', 'evidence'], ['DEMO-L1045', 'engineering']]) {
    const withIntake = advanceLot(createLot(id), 'intake', received);
    assert.equal(reviewGate(withIntake).code, code);
    assert.throws(() => advanceLot(withIntake, 'review', reviewed), { message: reviewGate(withIntake).detail });
  }
});

test('lot-wide evidence is needed even when a linked asset has a documented route', () => {
  const incomplete = advanceLot(createLot('DEMO-L1042'), 'intake', { ...received, segregationRef: '' });
  assert.equal(reviewGate(incomplete).code, 'evidence');
  assert.throws(() => advanceLot(incomplete, 'review', reviewed));
});

test('workflow order and weight checks block incomplete and inconsistent handoffs', () => {
  const lot = createLot('DEMO-L1042');
  assert.throws(() => advanceLot(lot, 'settlement', settled), /preceding/);
  const intake = advanceLot(lot, 'intake', received);
  assert.throws(() => advanceLot(intake, 'review', { ...reviewed, quoteNet: '' }), /net quoted amount/);
  const review = advanceLot(intake, 'review', reviewed);
  assert.throws(() => advanceLot(review, 'handoff', { ...handedOff, dispatchKg: 241 }), /up to received/);
  const handoff = advanceLot(review, 'handoff', handedOff);
  assert.throws(() => advanceLot(handoff, 'processing', { ...processed, acceptedKg: 241 }), /up to dispatched/);
  assert.throws(() => advanceLot(handoff, 'processing', { ...processed, outputKg: 229 }), /accepted weight/);
});

test('the same calculation accepts a fee payable as a negative quote', () => {
  const intake = advanceLot(createLot('DEMO-L1042'), 'intake', received);
  const review = advanceLot(intake, 'review', { ...reviewed, quoteNet: '-300' });
  const handoff = advanceLot(review, 'handoff', handedOff);
  const process = advanceLot(handoff, 'processing', processed);
  const settlement = advanceLot(process, 'settlement', { ...settled, credit: '0', fees: '450' });
  assert.equal(settlement.settlement.actualNet, -450);
  assert.equal(settlement.settlement.variance, -150);
});

test('the base example reports staff capacity separately from direct-cost effects', () => {
  const base = calculateSavings(baseSavings).totals;
  const direct = calculateSavings(baseSavings, false).totals;
  assert.equal(base.staffHours, 144);
  assert.equal(base.staffValue, 86400);
  assert.equal(base.directValue, 82080);
  assert.equal(base.grossValue, 168480);
  assert.equal(base.firstYearCost, 132000);
  assert.equal(base.yearOneNet, 36480);
  assert.equal(direct.yearOneNet, -49920);
  assert.equal(direct.paybackMonths, null);
  assert.equal(base.paybackMonths, 5.96);
  assert.equal(base.breakEvenLots, 48);
});

test('the conservative case retains fixed costs and halves each operating gain', () => {
  const conservative = calculateSavings(conservativeSavings).totals;
  assert.equal(conservative.grossValue, 84240);
  assert.equal(conservative.yearOneNet, -47760);
  assert.equal(conservative.paybackMonths, null);
});

test('missing, out of range and fractional lot count inputs are rejected', () => {
  const scenario = calculateSavings({ ...baseSavings, lotsPerMonth: 0.5, hourlyRate: '', repeatBeforePct: 101 });
  assert.deepEqual(scenario.invalid, ['lotsPerMonth', 'hourlyRate', 'repeatBeforePct']);
  assert.equal(scenario.totals, null);
});

test('cost increases remain visible and do not turn into savings or payback', () => {
  const scenario = calculateSavings({ ...baseSavings, adminAfter: 150, repeatAfterPct: 30, pickupAfterPct: 15 }).totals;
  assert.ok(scenario.grossValue < 0);
  assert.equal(scenario.breakEvenLots, null);
  assert.equal(scenario.paybackMonths, null);
});

const engine = require('../public/recycler-engine.js');
const battery = require('../public/engine.js');
const intakeCsv = require('../public/recycler-import.js');
const newInput = {
  id: 'site-001', name: 'Local fleet returns', supplier: 'Example operator',
  chemistry: 'LFP', receivedKg: 240, expectedAssets: 2,
  intakeRef: 'SITE-RECEIPT', segregationRef: 'SITE-LOT-REVIEW'
};

function ownLot(changes = {}) {
  return engine.advanceLot(engine.newLot({ ...newInput, ...changes }), 'intake', received);
}

function link(lot, id, source = battery.samples.recycle) {
  return engine.linkAssessment(lot, { input: { ...source, id } }, 'example.json', 'a'.repeat(64));
}

test('manual intake requires documented safety and complete matching evidence for every asset', () => {
  let lot = ownLot();
  assert.equal(lot.id, 'SITE-001');
  lot = link(lot, 'Battery-1');
  assert.throws(() => engine.advanceLot(lot, 'review', reviewed), /documented lot safety/);
  lot = engine.recordSafety(lot, 'cleared', 'EHS-REF-001');
  assert.throws(() => engine.advanceLot(lot, 'review', reviewed), /one valid battery record/);
  lot = link(lot, 'Battery-2', { ...battery.samples.recycle, chemistry: 'NMC' });
  assert.throws(() => engine.advanceLot(lot, 'review', reviewed), /differs from the lot chemistry/);
  lot = link(lot, 'battery-2');
  assert.equal(lot.assessments.length, 2);
  assert.equal(lot.assessments[0].checksum, 'a'.repeat(64));
  assert.equal(engine.advanceLot(lot, 'review', reviewed).stage, 'handoff');
});

test('a linked safety hold is locked and survives intake corrections', () => {
  let lot = link(ownLot(), 'Battery-1', battery.samples.hold);
  assert.equal(engine.reviewGate(lot).code, 'hold');
  assert.throws(() => link(lot, 'battery-1'), /locked/);
  assert.throws(() => engine.unlinkAssessment(lot, 'Battery-1'), /locked/);
  lot = engine.amendIntake(lot, { chemistry: 'Unknown', expectedAssets: 1, receivedKg: 239 });
  assert.equal(engine.reviewGate(lot).code, 'hold');
  assert.equal(lot.intake.receivedKg, 239);
});

test('a new documented hold blocks physical handoff after disposition', () => {
  let lot = engine.recordSafety(ownLot(), 'cleared', 'EHS-PASS');
  lot = link(link(lot, 'Battery-1'), 'Battery-2');
  lot = engine.advanceLot(lot, 'review', reviewed);
  lot = engine.recordSafety(lot, 'hold', 'EHS-HOLD');
  assert.throws(() => engine.advanceLot(lot, 'handoff', handedOff), /reported safety concern/);
  assert.throws(() => engine.recordSafety(lot, 'cleared', 'EHS-FAIL'), /cannot change/);
});

test('review and settlement record optional lot contribution on the same basis', () => {
  let lot = engine.advanceLot(createLot('DEMO-L1042'), 'intake', received);
  lot = engine.advanceLot(lot, 'review', { ...reviewed, acquisitionCost: '12500', additionalCost: '2600' });
  lot = engine.advanceLot(lot, 'handoff', handedOff);
  lot = engine.advanceLot(lot, 'processing', processed);
  lot = engine.advanceLot(lot, 'settlement', { ...settled, acquisitionCost: '12500', additionalCost: '2800' });
  assert.equal(lot.review.quoteContribution, 6500);
  assert.equal(lot.settlement.actualContribution, 5600);
  assert.equal(lot.settlement.contributionVariance, -900);
});

test('CSV intake preserves quoted fields and reports incomplete rows individually', () => {
  const data = '\ufeff' + intakeCsv.template + 'PILOT-1,"Lot, A",SUP,LFP,240,1,RR,LR\r\nPILOT-2,another\r\n';
  const [good, bad] = intakeCsv.parseIntakeCsv(data);
  assert.equal(good.values.name, 'Lot, A');
  assert.equal(good.values.expectedAssets, '1');
  assert.equal(engine.newLot(good.values).chemistry, 'LFP');
  assert.ok(bad.error);
  assert.throws(() => intakeCsv.parseIntakeCsv('lot_id,review_status\r\nX,approved'), /Unsupported CSV/);
  assert.throws(() => intakeCsv.parseIntakeCsv(intakeCsv.template + 'PILOT-2,"open'), /quoted field/);
  assert.throws(() => engine.newLot({ ...newInput, id: 'DEMO-L1042' }), /reserved/);
});

test('spreadsheet exports escape text formulas while preserving signed numeric amounts', () => {
  assert.equal(intakeCsv.csv([['  =1+1', -49]]), '\ufeff"\'  =1+1","-49"\r\n');
});
