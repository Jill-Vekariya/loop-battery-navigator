'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const context = { module: { exports: {} } };
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/engine.js'), 'utf8'), context);
const engine = context.module.exports;
const { assess, samples, defaults } = engine;
assert.equal(context.LoopEngine, engine, 'Browser and CommonJS exports must expose the same API.');
let count = 0;
function check(name, fn) {
  fn();
  count += 1;
  console.log('PASS ' + name);
}
function changed(values) { return Object.assign({}, samples.candidate, values); }
function near(actual, expected) { assert.ok(Math.abs(actual - expected) < 1e-10, `${actual} != ${expected}`); }

check('Synthetic sample routes and explicit release boundary', () => {
  const routes = { photo: 'incomplete', candidate: 'candidate', hold: 'safety_hold', mismatch: 'application_review', recycle: 'recycle_review' };
  for (const [key, expected] of Object.entries(routes)) {
    const result = assess(samples[key]);
    assert.equal(result.code, expected, key);
    assert.equal(result.release, 'Engineering approval required');
    assert.equal(result.version, engine.version);
  }
});
check('Capacity and energy calculations use measured energy without applying SoH twice', () => {
  const { metrics } = assess(samples.candidate);
  near(metrics.capacityRetentionPct, 80);
  near(metrics.usableAcKWh, 23.328);
  near(metrics.requiredKWh, 16);
  near(metrics.runtimeHours, 5.832);
  assert.equal(metrics.energyFit, true);
  assert.equal(metrics.continuousFit, true);
  assert.equal(metrics.peakFit, true);
});
check('Safety hold takes precedence over invalid numeric input and requested recycling', () => {
  const result = assess(changed({ insulation: 'fail', measuredAh: -1, disposition: 'recycle', dispositionRef: 'DEMO-ref' }));
  assert.equal(result.code, 'safety_hold');
  assert.ok(result.reasons.some(reason => reason.includes('Insulation')));
  assert.ok(result.reasons.some(reason => reason.includes('Measured capacity')));
});
check('Every safety assessment can independently block a candidate', () => {
  for (const field of ['physical', 'history', 'insulation', 'bms', 'thermal']) {
    assert.equal(assess(changed({ [field]: 'fail' })).code, 'safety_hold', field);
  }
});
check('Unknown history and other unknown assessments cannot pass', () => {
  for (const field of ['physical', 'history', 'insulation', 'bms', 'thermal', 'performance', 'comparable']) {
    assert.equal(assess(changed({ [field]: 'unknown' })).code, 'incomplete', field);
  }
  assert.equal(defaults.history, 'unknown');
});
check('A failed performance assessment requires diagnostics, not automatic recycling', () => {
  assert.equal(assess(changed({ performance: 'fail' })).code, 'performance_review');
  assert.equal(assess(changed({ performance: 'fail', disposition: 'recycle', dispositionRef: 'DEMO-ref' })).code, 'performance_review');
});
check('Repair and recycling need explicit disposition references', () => {
  for (const disposition of ['repair', 'recycle']) {
    assert.equal(assess(changed({ disposition, dispositionRef: '' })).code, 'incomplete');
    assert.equal(assess(changed({ disposition, dispositionRef: 'DEMO-authorized-review' })).code, disposition + '_review');
  }
});
check('Low capacity alone cannot select a recycling route', () => {
  const result = assess(changed({ measuredAh: 20, measuredKWh: 9 }));
  assert.equal(result.code, 'application_review');
  assert.equal(result.metrics.capacityRetentionPct, 20);
});
check('Missing measurements stay null; an empty numerator is never zero', () => {
  for (const measuredAh of [null, '', '   ']) {
    const result = assess(changed({ measuredAh }));
    assert.equal(result.code, 'incomplete');
    assert.equal(result.metrics.capacityRetentionPct, null);
  }
});
check('Numeric zero, negative, non-finite, nonnumeric, and boolean values cannot pass', () => {
  for (const referenceAh of [0, -1, Infinity, NaN, '100 Ah', false]) {
    assert.equal(assess(changed({ referenceAh })).code, 'data_review', String(referenceAh));
  }
  for (const field of ['measuredAh', 'measuredKWh', 'continuousKw', 'peakKw', 'loadKw', 'loadPeakKw', 'runtimeHours', 'inverterKw', 'inverterPeakKw']) {
    assert.equal(assess(changed({ [field]: 0 })).code, 'data_review', field);
  }
});
check('Decimal and scientific strings from HTML controls are accepted', () => {
  const result = assess(changed({ referenceAh: '1e2', measuredAh: '8.0e1', loadKw: '4', reservePct: '10' }));
  assert.equal(result.code, 'candidate');
  near(result.metrics.capacityRetentionPct, 80);
});
check('Measured capacity above reference is flagged and never clamped', () => {
  const result = assess(changed({ measuredAh: 105 }));
  assert.equal(result.code, 'data_review');
  near(result.metrics.capacityRetentionPct, 105);
});
check('Non-comparable measurements block capacity retention', () => {
  const result = assess(changed({ comparable: 'no' }));
  assert.equal(result.code, 'data_review');
  assert.equal(result.metrics.capacityRetentionPct, null);
});
check('Unrecognized enums and malformed records produce data review', () => {
  for (const override of [{ chemistry: 'lead-acid' }, { physical: 'safe' }, { physical: ['pass'] }, { bms: {} }, { disposition: 'approved' }, { comparable: true }]) {
    assert.equal(assess(changed(override)).code, 'data_review');
  }
  for (const input of [null, [], 'battery']) assert.equal(assess(input).code, 'data_review');
});
check('Conflicting peak and continuous ratings produce data review', () => {
  for (const override of [{ peakKw: 5 }, { inverterPeakKw: 5 }, { loadPeakKw: 3 }]) {
    assert.equal(assess(changed(override)).code, 'data_review');
  }
});
check('Energy fit cannot mask a continuous or peak-power mismatch', () => {
  const continuous = assess(changed({ continuousKw: 3 }));
  assert.equal(continuous.metrics.energyFit, true);
  assert.equal(continuous.metrics.continuousFit, false);
  assert.equal(continuous.code, 'application_review');
  const peak = assess(changed({ loadPeakKw: 10 }));
  assert.equal(peak.metrics.energyFit, true);
  assert.equal(peak.metrics.peakFit, false);
  assert.equal(peak.code, 'application_review');
  const mismatchSample = assess(samples.mismatch);
  assert.equal(mismatchSample.metrics.energyFit, true);
  assert.equal(mismatchSample.metrics.continuousFit, true);
  assert.equal(mismatchSample.metrics.peakFit, false);
});
check('Battery DC power is converted before comparison with AC load', () => {
  const result = assess(changed({ loadKw: 5.8, runtimeHours: 1 }));
  assert.equal(result.metrics.energyFit, true);
  assert.equal(result.metrics.continuousFit, false);
  assert.equal(result.metrics.peakFit, true);
  assert.equal(result.code, 'application_review');
  const missingEfficiency = assess(changed({ efficiencyPct: null }));
  assert.equal(missingEfficiency.metrics.continuousFit, null);
  assert.equal(missingEfficiency.metrics.peakFit, null);
  const omitted = changed({});
  delete omitted.efficiencyPct;
  assert.equal(assess(omitted).metrics.continuousFit, null);
  assert.equal(assess(omitted).metrics.peakFit, null);
});
check('Missing application measurements lead to application review', () => {
  for (const field of ['measuredKWh', 'continuousKw', 'peakKw', 'loadKw', 'loadPeakKw', 'runtimeHours', 'inverterKw', 'inverterPeakKw', 'usablePct', 'efficiencyPct', 'reservePct']) {
    assert.equal(assess(changed({ [field]: null })).code, 'application_review', field);
  }
});
check('Planning percentages enforce their boundaries, including a valid zero reserve', () => {
  for (const override of [{ usablePct: 0 }, { usablePct: 101 }, { efficiencyPct: 0 }, { efficiencyPct: 101 }, { reservePct: -1 }, { reservePct: 100 }]) {
    assert.equal(assess(changed(override)).code, 'data_review');
  }
  assert.equal(assess(changed({ usablePct: 100, efficiencyPct: 100, reservePct: 0 })).code, 'candidate');
});
check('Missing identity, traceability, or test-plan evidence blocks a candidate', () => {
  for (const field of ['id', 'model', 'evidenceRef', 'testPlan']) {
    assert.equal(assess(changed({ [field]: '' })).code, 'incomplete', field);
  }
  assert.equal(assess(changed({ chemistry: 'unknown' })).code, 'incomplete');
});
check('Numeric overflow cannot become an application fit', () => {
  const result = assess(changed({ measuredKWh: 1e308, usablePct: 100, efficiencyPct: 100, reservePct: 0 }));
  assert.equal(result.code, 'data_review');
  assert.equal(result.metrics.usableAcKWh, null);
  assert.equal(result.metrics.energyFit, null);
});
check('Numeric underflow cannot make a zero-energy target pass', () => {
  const result = assess(changed({ loadKw: 1e-200, runtimeHours: 1e-200 }));
  assert.equal(result.code, 'data_review');
  assert.equal(result.metrics.requiredKWh, null);
  assert.equal(result.metrics.energyFit, null);
});
check('Assessment is deterministic and does not mutate the caller record', () => {
  const input = changed({ measuredAh: '80' });
  const snapshot = JSON.stringify(input);
  assert.equal(JSON.stringify(assess(input)), JSON.stringify(assess(input)));
  assert.equal(JSON.stringify(input), snapshot);
});
console.log(`Completed ${count} meaningful engine checks.`);
