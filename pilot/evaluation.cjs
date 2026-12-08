'use strict';

const { readFileSync } = require('node:fs');
const { object, required, decimal, fail } = require('./workflow.cjs');

const round = value => Math.round(value * 100) / 100;
const observed = value => value !== undefined && value !== null && value !== '';
const numeric = (value, label, maximum = 100000000) =>
  observed(value) ? decimal(value, label, 0, maximum, 2) : null;
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function check(value, label) {
  if (value == null) return null;
  if (typeof value !== 'boolean') fail(422, 'Use true, false or null for ' + label + '.');
  return value;
}

function measurement(raw, sources) {
  const data = object(raw);
  const reference = required(data.reference, 'measurement evidence reference');
  if (sources.has(reference)) fail(422, 'Each observation needs a distinct evidence reference.');
  sources.add(reference);
  return { minutes: numeric(data.activeMinutes, 'active staff minutes', 100000),
    cash: numeric(data.directCashINR, 'verified direct cash cost in INR') };
}

function evaluate(input) {
  const data = object(input);
  const study = required(data.study, 'study reference');
  const site = required(data.site, 'site identifier');
  const stream = required(data.stream, 'battery stream');
  if (!['synthetic', 'shadow'].includes(data.mode)) fail(422, 'Identify the study as synthetic or shadow.');
  if (data.currency !== 'INR' || !['including-tax', 'excluding-tax'].includes(data.taxBasis)) {
    fail(422, 'Provide consistent INR costs and an explicit tax basis.');
  }
  const targets = object(data.targets);
  if (!Number.isInteger(targets.minimumPairs) || targets.minimumPairs < 1 || targets.minimumPairs > 10000) {
    fail(422, 'Specify an agreed minimum from 1 to 10,000 matched pairs.');
  }
  const minimumTimePct = decimal(targets.minimumTimeReductionPct, 'time reduction target percent', 0, 100, 2);
  const minimumCompletePct = decimal(targets.minimumEvidenceCompletenessPct, 'evidence completeness target percent', 0, 100, 2);
  const minimumAgreementPct = decimal(targets.minimumReviewerAgreementPct, 'reviewer agreement target percent', 0, 100, 2);
  const minimumNetCashINR = decimal(targets.minimumNetCashINR ?? 0, 'net cash target in INR', 0, 100000000, 2);
  const programCost = numeric(data.programDirectCashINR, 'incremental program cost in INR');
  if (!Array.isArray(data.pairs) || !data.pairs.length || data.pairs.length > 10000) fail(422, 'Enter one to 10,000 matched pair records.');
  const sources = new Set();
  const ids = new Set();
  const pairs = data.pairs.map(raw => {
    const pair = object(raw);
    const id = required(pair.id, 'matched pair ID');
    if (ids.has(id)) fail(422, 'Each matched pair ID must be unique.');
    ids.add(id);
    required(pair.matchBasis, 'approved matching basis', 400);
    const baseline = measurement(pair.baseline, sources);
    const shadow = measurement(pair.shadow, sources);
    const holdGate = pair.shadow.holdGate ?? 'not-observed';
    if (!['blocked', 'bypassed', 'not-observed'].includes(holdGate)) fail(422, 'Identify whether an active hold was observed and respected.');
    return { baseline, shadow, holdGate, complete: check(pair.shadow.evidenceComplete, 'evidence completeness'),
      agrees: check(pair.shadow.reviewerAgrees, 'engineering reviewer agreement') };
  });
  const n = pairs.length;
  const timed = pairs.filter(pair => pair.baseline.minutes !== null && pair.shadow.minutes !== null);
  const priced = pairs.filter(pair => pair.baseline.cash !== null && pair.shadow.cash !== null);
  const baselineMedian = median(timed.map(pair => pair.baseline.minutes));
  const shadowMedian = median(timed.map(pair => pair.shadow.minutes));
  const timeReduction = timed.length === n && baselineMedian > 0 ? 100 * (baselineMedian - shadowMedian) / baselineMedian : null;
  const observedReviews = pairs.filter(pair => pair.agrees !== null).length;
  const disagreements = pairs.filter(pair => pair.agrees === false).length;
  const observedCompleteness = pairs.filter(pair => pair.complete !== null).length;
  const agreement = observedReviews === n ? 100 * pairs.filter(pair => pair.agrees).length / n : null;
  const completeness = observedCompleteness === n ? 100 * pairs.filter(pair => pair.complete).length / n : null;
  const blocked = pairs.filter(pair => pair.holdGate === 'blocked').length;
  const bypassed = pairs.filter(pair => pair.holdGate === 'bypassed').length;
  const cashDeltaINR = priced.length === n && programCost !== null
    ? (priced.reduce((sum, pair) => sum + Math.round(pair.baseline.cash * 100) - Math.round(pair.shadow.cash * 100), 0) -
      Math.round(programCost * 100)) / 100
    : null;
  const targetsMet = n >= targets.minimumPairs && timeReduction !== null && timeReduction >= minimumTimePct &&
    completeness !== null && completeness >= minimumCompletePct && agreement !== null && agreement >= minimumAgreementPct &&
    cashDeltaINR !== null && cashDeltaINR >= minimumNetCashINR;
  const status = bypassed ? 'STOP_FOR_SAFETY_REVIEW' : disagreements ? 'PAUSE_FOR_ENGINEERING_REVIEW' : n < targets.minimumPairs || !blocked ||
    [timeReduction, completeness, agreement, cashDeltaINR].includes(null) ? 'MORE_EVIDENCE_REQUIRED' :
    targetsMet ? 'TARGETS_MET_FOR_SPONSOR_REVIEW' : 'TARGETS_NOT_MET';
  const reported = value => value === null ? null : round(value);
  return {
    version: 'loop-shadow-trial-v2', study, site, stream, mode: data.mode, status,
    pairedLots: n, timedPairs: timed.length, pricedPairs: priced.length, completenessObservations: observedCompleteness,
    reviewerObservations: observedReviews, reviewerDisagreements: disagreements,
    pairedMedianActiveMinutesSaved: reported(median(timed.map(pair => pair.baseline.minutes - pair.shadow.minutes))),
    baselineMedianActiveMinutes: reported(baselineMedian), shadowMedianActiveMinutes: reported(shadowMedian),
    timeReductionPct: reported(timeReduction), evidenceCompletenessPct: reported(completeness),
    reviewerAgreementPct: reported(agreement), observedHoldBlocks: blocked, observedHoldBypasses: bypassed,
    cashNetOfProgramCostINR: cashDeltaINR, programDirectCashINR: programCost, taxBasis: data.taxBasis,
    targets: { minimumPairs: targets.minimumPairs, minimumTimeReductionPct: minimumTimePct,
      minimumEvidenceCompletenessPct: minimumCompletePct, minimumReviewerAgreementPct: minimumAgreementPct, minimumNetCashINR }
  };
}

if (require.main === module) {
  try {
    const path = process.argv[2];
    if (!path) throw new Error('Use npm run pilot:evaluate -- <local paired study JSON file>');
    const result = evaluate(JSON.parse(readFileSync(path, 'utf8')));
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { evaluate };
