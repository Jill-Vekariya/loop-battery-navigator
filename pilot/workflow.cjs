'use strict';

const battery = require('../public/engine.js');
const engine = require('../public/recycler-engine.js');
const { sha256 } = require('./security.cjs');

const maxEvidenceBytes = 256 * 1024;
const workflowVersion = 'industrial-pilot-1';
const policyVersion = policy => policy.revision + '/' + workflowVersion + '/' + battery.version + '/' + engine.version;
const safeId = /^[A-Z0-9][A-Z0-9_.-]{2,63}$/;

class PilotError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new PilotError(status, message);
}

function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Send an object with the required fields.');
  return value;
}

function required(value, label, length = 120) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > length || /[\x00-\x1f\x7f]/.test(text)) fail(422, 'Enter a valid ' + label + '.');
  return text;
}

function decimal(value, label, min, max, places) {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : '';
  const pattern = new RegExp('^-?(?:\\d+)(?:\\.\\d{1,' + places + '})?$');
  const number = Number(text);
  if (!pattern.test(text) || number < min || number > max) fail(422, 'Enter a valid ' + label + '.');
  return number;
}

function money(value, label, min = 0) {
  return decimal(value, label, min, 100000000, 2);
}

function optionalMoney(value, label) {
  return value === undefined || value === null || value === '' ? null : money(value, label);
}

function rounded(n) {
  return Math.round(n * 100) / 100;
}

function time(value, label, now) {
  const text = required(value, label);
  if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(text)) {
    fail(422, 'Enter ' + label + ' as an ISO timestamp with a time zone.');
  }
  const day = text.slice(0, 10);
  if (!validDay(day)) fail(422, 'Enter a valid calendar date for ' + label + '.');
  const date = new Date(text);
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.parse(now) + 300000) {
    fail(422, 'Enter a valid ' + label + ' at or before the current time.');
  }
  return date.toISOString();
}

function validDay(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

function dateOnly(value, label, now) {
  const text = required(value, label);
  if (!validDay(text) || text > now.slice(0, 10)) {
    fail(422, 'Enter a valid ' + label + ' on or before today.');
  }
  return text;
}

function packId(value) {
  const id = required(value, 'battery ID', 64).toUpperCase();
  if (!safeId.test(id)) fail(422, 'Battery IDs use 3–64 letters, digits, periods, hyphens or underscores.');
  return id;
}

function intakeDetails(input, policy, now) {
  if (input.weightBasis !== policy.weightBasis) fail(422, 'Use the site weight basis, net kilograms.');
  const rawIds = Array.isArray(input.packIds) ? input.packIds : String(input.packIds || '').split(/[|,\n]/).map(id => id.trim()).filter(Boolean);
  const expected = Number(input.expectedAssets);
  if (!Number.isInteger(expected) || expected < 1 || expected > 100) {
    fail(422, 'Enter a whole number of expected battery records from 1 to 100.');
  }
  if (rawIds.length > expected) fail(422, 'The declared pack identifiers exceed the expected battery count.');
  const packIds = rawIds.map(packId);
  if (new Set(packIds).size !== packIds.length) fail(422, 'A battery ID is repeated in this lot.');
  return {
    weightBasis: policy.weightBasis,
    receivedAt: time(input.receivedAt, 'receiving time', now),
    contractRef: required(input.contractRef, 'contract reference'),
    receivedKg: decimal(input.receivedKg, 'received weight in kg', 0.01, 1000000, 3),
    packIds
  };
}

function domain(operation, status = 422) {
  try { return operation(); }
  catch (error) { fail(status, error.message); }
}

function createState(input, policy, now, source = null) {
  object(input);
  const receipt = intakeDetails(input, policy, now);
  const lot = domain(() => engine.newLot({ ...input, receivedKg: receipt.receivedKg }));
  const recorded = domain(() => engine.advanceLot(lot, 'intake', lot, now));
  return {
    lot: { ...recorded, events: [] },
    receipt: { ...receipt, source, originalRef: recorded.intakeRef },
    reports: [], approval: null, quote: null, finance: null, transfer: null, process: null, referral: null
  };
}

function clearApproval(state) {
  const lot = {
    ...state.lot, stage: 'review', review: null,
    safety: state.lot.safety?.status === 'hold' ? state.lot.safety : null
  };
  return { ...state, approval: null, referral: null, lot };
}

function gate(state, policy, now) {
  const current = engine.reviewGate(state.lot);
  const basic = { code: current.code, label: current.label, owner: current.owner, detail: current.detail };
  if (current.code === 'hold') return basic;
  if (state.lot.chemistry === 'Unknown') return { code: 'evidence', label: 'Chemistry unresolved', owner: 'Receiving', detail: 'Confirm the lot chemistry before routing.' };
  if (state.lot.chemistry !== policy.chemistry ||
      state.lot.assessments.some(item => item.input.model !== policy.model)) {
    return { code: 'engineering', label: 'Outside the pilot stream', owner: 'Engineering', detail: 'Refer this battery family or chemistry to the site’s existing qualified process.' };
  }
  const stale = state.reports.some(item => item.testedAt < new Date(Date.parse(now) - policy.maxEvidenceAgeDays * 86400000).toISOString());
  const wrongProcedure = state.reports.some(item => item.procedure !== policy.revision);
  if (stale || wrongProcedure) {
    return {
      code: 'evidence',
      label: stale ? 'Evidence expired' : 'Procedure review required',
      owner: 'Engineering',
      detail: stale ? 'Link current evidence under the recorded pilot procedure before routing.' : 'Evidence needs review against the current site procedure.'
    };
  }
  if (state.receipt.packIds.length !== state.lot.expectedAssets) {
    return { code: 'evidence', label: 'Pack list incomplete', owner: 'Receiving', detail: 'Register one pack ID for each expected battery.' };
  }
  if (!state.lot.intake.segregationRef) {
    return { code: 'evidence', label: 'Lot review reference needed', owner: 'Receiving', detail: 'Record the lot-wide review reference before routing.' };
  }
  if (state.reports.length !== state.lot.expectedAssets ||
      state.lot.assessments.some(item => item.input.chemistry !== state.lot.chemistry)) {
    return { code: 'evidence', label: 'Battery evidence needs review', owner: 'Engineering', detail: 'Link one current report per battery with chemistry that matches the receiving record.' };
  }
  if (state.lot.safety?.status !== 'cleared') {
    return { code: 'evidence', label: 'Site safety review needed', owner: 'EHS', detail: 'Record the approved site safety review and its evidence reference.' };
  }
  return basic;
}

function requireReady(state, policy, now) {
  const result = gate(state, policy, now);
  if (result.code !== 'ready') fail(409, result.detail);
}

function currentPolicy(input, policy) {
  if (input.procedure !== policy.revision) fail(409, 'Use the current approved procedure revision.');
}

function revisionPhase(state) {
  if (!['review', 'handoff'].includes(state.lot.stage)) {
    fail(409, 'Use the approved site exception process once custody has been transferred.');
  }
  return clearApproval(state);
}

function correction(state, input, policy, now) {
  const reopened = revisionPhase(state);
  const receipt = intakeDetails(input, policy, now);
  if (state.lineage && (receipt.receivedKg !== state.receipt.receivedKg || receipt.receivedAt !== state.receipt.receivedAt ||
      receipt.contractRef !== state.receipt.contractRef || receipt.weightBasis !== state.receipt.weightBasis ||
      JSON.stringify([...receipt.packIds].sort()) !== JSON.stringify([...state.receipt.packIds].sort()) ||
      Number(input.expectedAssets) !== state.lot.expectedAssets ||
      input.chemistry !== state.lot.chemistry)) {
    fail(409, 'Use the site lineage exception process for changes to allocated pack IDs, weight or provenance.');
  }
  if ([...state.reports, ...(state.navigatorLinks ?? [])].some(report => !receipt.packIds.includes(report.assetId))) {
    fail(409, 'A linked report still refers to a battery in the existing pack list.');
  }
  const lot = domain(() => engine.amendIntake(reopened.lot, { ...input, receivedKg: receipt.receivedKg }, now));
  return {
    state: { ...reopened, lot, receipt: { ...state.receipt, ...receipt } },
    reason: required(input.reason, 'intake correction reason'),
    details: { previousReceipt: state.receipt, correctedReceipt: receipt, newReference: lot.intakeRef, previousReference: state.lot.intakeRef, approvalInvalidated: state.approval?.ref ?? null }
  };
}

function assessment(state, input, policy, now) {
  const filename = required(input.filename, 'assessment filename');
  if (!/^[\w. -]+\.json$/i.test(filename)) fail(422, 'Choose a Navigator assessment JSON file.');
  if (typeof input.content !== 'string' || input.content.length > Math.ceil(maxEvidenceBytes / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(input.content)) fail(422, 'Attach a base64-encoded JSON assessment up to 256 KB.');
  const bytes = Buffer.from(input.content, 'base64');
  if (!bytes.length || bytes.length > maxEvidenceBytes || bytes.toString('base64') !== input.content) {
    fail(422, 'Attach a valid JSON file up to 256 KB.');
  }
  let report;
  try { report = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail(422, 'The attached assessment must be well-formed UTF-8 JSON.'); }
  const sha = sha256(bytes);
  const reopened = revisionPhase(state);
  const metadata = {
    procedure: required(input.procedure, 'assessment procedure'),
    testedAt: time(input.testedAt, 'test time', now),
    identityRef: required(input.identityRef, 'identity confirmation reference'),
    conditions: required(input.conditions, 'test conditions reference'),
    instrumentRef: required(input.instrumentRef, 'instrument or approved source reference')
  };
  const lot = domain(() => engine.linkAssessment(reopened.lot, report, filename, sha, now), 422);
  const linked = lot.assessments.at(-1);
  const assetId = packId(linked.input.id);
  if (!state.receipt.packIds.includes(assetId)) fail(422, 'This assessment ID is missing from the receiving pack list.');
  const previous = state.reports.find(item => item.assetId === assetId);
  if (previous?.sha256 === sha && Object.entries(metadata).every(([key, value]) => previous[key] === value)) {
    fail(409, 'This exact evidence is already the current version for this battery.');
  }
  const saved = { ...metadata, assetId, sha256: sha, filename, recordedAt: now };
  return {
    state: { ...reopened, lot, reports: state.reports.filter(item => item.assetId !== assetId).concat(saved) },
    reason: required(input.reason, 'evidence review reason'),
    details: { report: saved, supersedes: previous ?? null, approvalInvalidated: state.approval?.ref ?? null },
    blob: { bytes, report: saved }
  };
}

function safety(state, input, policy, now) {
  currentPolicy(input, policy);
  if (!['cleared', 'hold'].includes(input.status)) fail(422, 'Choose documented site review or safety hold.');
  if (state.lot.stage === 'closed') fail(409, 'Use the approved site incident process for closed lots.');
  if (input.status === 'cleared' && engine.reviewGate(state.lot).code === 'hold') {
    fail(409, 'A recorded hold remains in the site exception process.');
  }
  const ref = required(input.reference, 'site safety reference');
  const lot = domain(() => engine.recordSafety(state.lot, input.status, ref, now), 409);
  return { state: { ...state, lot }, reason: required(input.reason, 'safety decision reason'), details: { safety: lot.safety, procedure: policy.revision } };
}

function basis(input, policy) {
  if (input.currency !== policy.currency || input.taxBasis !== policy.taxBasis) {
    fail(422, 'Use the same currency and tax basis as the approved pilot contract.');
  }
}

function quoteMatchesPolicy(state, policy) {
  const { quote, receipt } = state;
  return !!quote && quote.contractRef === receipt.contractRef && quote.currency === policy.currency &&
    quote.taxBasis === policy.taxBasis && quote.contractModel === policy.contractModel;
}

function quote(state, input, policy, now) {
  if (state.lot.stage !== 'review') fail(409, 'A new quote needs review before custody transfer.');
  basis(input, policy);
  const next = {
    version: (state.quote?.version || 0) + 1,
    quoteRef: required(input.quoteRef, 'quote reference'),
    quoteDate: dateOnly(input.quoteDate, 'quote date', now),
    quoteNet: money(input.quoteNet, 'net quoted amount', -100000000),
    acquisitionCost: optionalMoney(input.acquisitionCost, 'planned acquisition cost'),
    additionalCost: optionalMoney(input.additionalCost, 'planned additional cost'),
    currency: policy.currency, taxBasis: policy.taxBasis, contractModel: policy.contractModel,
    contractRef: state.receipt.contractRef
  };
  return { state: { ...state, quote: next }, reason: 'Quote version recorded', details: { quote: next, previousQuote: state.quote } };
}

function approve(state, input, actor, policy, now) {
  currentPolicy(input, policy);
  requireReady(state, policy, now);
  if (!quoteMatchesPolicy(state, policy)) fail(409, 'Finance must record a quote on the current contract basis before this disposition.');
  const reviewRef = required(input.reviewRef, 'existing site disposition reference');
  const reason = required(input.reason, 'disposition reason');
  const lot = domain(() => engine.advanceLot(state.lot, 'review', { ...state.quote, reviewRef }, now), 409);
  const approval = {
    ref: reviewRef, by: actor.username, role: actor.role, time: now,
    ruleVersion: policyVersion(policy), procedure: policy.revision, route: lot.review.route,
    reason, quoteVersion: state.quote.version,
    linked: state.reports.map(({ evidenceId, sha256: digest, assetId, testedAt }) => ({ evidenceId, sha256: digest, assetId, testedAt })),
    ...(state.navigatorLinks?.length ? { navigatorAssessments: state.navigatorLinks.map(({ assetId, assessmentId, fingerprint }) =>
      ({ assetId, assessmentId, fingerprint })) } : {}),
    safety: state.lot.safety
  };
  return { state: { ...state, lot, approval }, reason, details: { approval } };
}

function transfer(state, input, policy, now) {
  requireReady(state, policy, now);
  if (!state.approval || state.approval.ruleVersion !== policyVersion(policy)) fail(409, 'Obtain a current disposition review first.');
  if (input.weightBasis !== policy.weightBasis) fail(422, 'Use the receiving weight basis for dispatch.');
  const dispatchedAt = time(input.dispatchedAt, 'dispatch time', now);
  if (dispatchedAt < state.receipt.receivedAt || dispatchedAt < state.approval.time) {
    fail(422, 'The recorded custody transfer must follow receiving and disposition.');
  }
  const handoff = {
    from: required(input.from, 'releasing party'),
    to: required(input.to, 'receiving party'),
    destinationRef: required(input.destinationRef, 'verified destination reference'),
    destination: required(input.destination, 'destination'),
    transferRef: required(input.transferRef, 'custody transfer reference'),
    dispatchKg: decimal(input.dispatchKg, 'dispatched weight in kg', 0.01, state.lot.intake.receivedKg, 3),
    dispatchedAt, weightBasis: policy.weightBasis
  };
  const lot = domain(() => engine.advanceLot(state.lot, 'handoff', handoff, now), 409);
  return { state: { ...state, lot, transfer: handoff }, reason: 'Approved custody transfer recorded', details: { transfer: handoff } };
}

function processLot(state, input, policy, now) {
  requireReady(state, policy, now);
  if (state.lot.stage !== 'processing' || !state.transfer) fail(409, 'Record the authorized custody transfer first.');
  const processing = measuredProcessing(state, input, policy, now);
  const { weightDifferenceKg, ...record } = processing;
  const lot = { ...state.lot, stage: 'settlement', processing };
  return { state: { ...state, lot, process: record }, reason: 'Recipient weight and processing batch recorded', details: { processing, source: record } };
}

function measuredProcessing(state, input, policy, now) {
  if (input.weightBasis !== state.transfer.weightBasis) fail(422, 'Acceptance weight must use the dispatch weight basis.');
  const acceptedAt = time(input.acceptedAt, 'acceptance time', now);
  if (acceptedAt < state.transfer.dispatchedAt) fail(422, 'Acceptance must follow dispatch.');
  const acceptedKg = decimal(input.acceptedKg, 'accepted weight in kg', 0.01, state.transfer.dispatchKg, 3);
  const outputKg = input.outputKg === '' || input.outputKg == null ? null : decimal(input.outputKg, 'reported output weight in kg', 0, acceptedKg, 3);
  const measured = input.recoveredKg != null && input.recoveredKg !== '' || input.residueKg != null && input.residueKg !== '';
  let massBalance = null;
  if (measured) {
    if (outputKg === null) fail(422, 'Record a measured output before adding recovery accounting.');
    const recoveredKg = decimal(input.recoveredKg, 'recovered product included in output, in kg', 0, outputKg, 3);
    const residueKg = decimal(input.residueKg, 'separately weighed residue outside output, in kg', 0, acceptedKg, 3);
    const unaccountedGrams = Math.round(acceptedKg * 1000) - Math.round(outputKg * 1000) - Math.round(residueKg * 1000);
    if (unaccountedGrams < 0) fail(422, 'Output plus separate residue exceeds the accepted input.');
    massBalance = { recoveredKg, residueKg, unaccountedKg: unaccountedGrams / 1000,
      recoveryPct: Math.round(recoveredKg / acceptedKg * 10000) / 100,
      reference: required(input.balanceRef, 'weighing and classification record') };
  }
  const record = {
    acceptedKg, outputKg, acceptedAt,
    batchRef: required(input.batchRef, 'processing batch reference'),
    acceptedRef: required(input.acceptedRef, 'recipient acknowledgement reference'),
    outputRef: outputKg === null ? null : required(input.outputRef, 'output source record'),
    ...(massBalance ? { massBalance } : {}),
    weightBasis: policy.weightBasis
  };
  return { ...record, weightDifferenceKg: Math.round((state.transfer.dispatchKg - acceptedKg) * 1000) / 1000 };
}

function requestProcessingCorrection(state, input, actor, policy, now) {
  if (state.lot.stage !== 'settlement' || !state.process || !state.transfer || state.processingCorrection) {
    fail(409, 'Request one correction at a time before final settlement.');
  }
  const pending = {
    proposal: measuredProcessing(state, input, policy, now), previous: state.lot.processing,
    reference: required(input.reference, 'source correction reference'),
    reason: required(input.reason, 'processing correction reason', 400),
    requestedAt: now, requestedBy: actor.username
  };
  return { state: { ...state, processingCorrection: pending }, reason: 'Processing correction submitted', details: { correction: pending } };
}

function reviewProcessingCorrection(state, input, actor, policy, now) {
  const correction = state.processingCorrection;
  if (state.lot.stage !== 'settlement' || !correction) fail(409, 'There is no pending processing correction for review.');
  if (correction.requestedBy === actor.username) fail(403, 'An independent reviewer must decide this correction.');
  if (!['approve', 'reject'].includes(input.decision)) fail(422, 'Approve or reject the requested correction.');
  const reason = required(input.reason, 'correction review reason', 400);
  const decisionRef = required(input.decisionRef, 'correction review reference');
  const outcome = { correction, decision: input.decision, decisionRef, reason, reviewer: actor.username, reviewedAt: now };
  const updated = { ...state, processingCorrection: null };
  if (input.decision === 'reject') return { state: updated, reason: 'Processing correction rejected', details: outcome };
  requireReady(state, policy, now);
  const { weightDifferenceKg, ...process } = correction.proposal;
  return {
    state: { ...updated, process, lot: { ...state.lot, processing: correction.proposal }, finance: null },
    reason: 'Processing correction approved',
    details: { ...outcome, financeInvalidated: state.finance !== null }
  };
}

function settle(state, input, actor, policy, now) {
  requireReady(state, policy, now);
  if (state.lot.stage !== 'settlement') fail(409, 'Record the processing batch before settlement.');
  if (state.processingCorrection) fail(409, 'Resolve the pending processing correction before settlement.');
  if (!quoteMatchesPolicy(state, policy)) fail(409, 'The approved quote and current commercial basis differ. Use the site reconciliation exception process.');
  basis(input, policy);
  const status = input.status;
  if (!['partial', 'disputed', 'final'].includes(status)) fail(422, 'Choose partial, disputed, or final settlement.');
  const record = {
    status, owner: actor.username, currency: policy.currency, taxBasis: policy.taxBasis, at: now,
    settlementRef: required(input.settlementRef, 'settlement reference'),
    credit: money(input.credit, 'gross credit'),
    fees: money(input.fees, 'recorded deductions'),
    adjustment: input.adjustment === '' || input.adjustment == null ? 0 : money(input.adjustment, 'signed settlement adjustment', -100000000),
    acquisitionCost: optionalMoney(input.acquisitionCost, 'actual acquisition cost'),
    additionalCost: optionalMoney(input.additionalCost, 'actual additional cost'),
    note: input.note ? required(input.note, 'reconciliation explanation', 400) : null
  };
  if (record.adjustment !== 0) record.adjustmentRef = required(input.adjustmentRef, 'adjustment source reference');
  const advanced = domain(() => engine.advanceLot(state.lot, 'settlement', record, now), 409);
  const actualNet = rounded(advanced.settlement.actualNet + record.adjustment);
  const actualContribution = advanced.settlement.actualContribution === null ? null : rounded(advanced.settlement.actualContribution + record.adjustment);
  const variance = rounded(actualNet - state.quote.quoteNet);
  if ((status !== 'final' || variance !== 0 || state.lot.processing.weightDifferenceKg !== 0) && !record.note) {
    fail(422, 'Record an explanation for pending settlement or weight and settlement differences.');
  }
  const finance = {
    ...advanced.settlement, ...record, actualNet, variance, actualContribution,
    contributionVariance: actualContribution === null || state.lot.review.quoteContribution === null
      ? null : rounded(actualContribution - state.lot.review.quoteContribution)
  };
  return {
    state: { ...state, lot: status === 'final' ? { ...advanced, settlement: finance } : state.lot, finance },
    reason: status === 'final' ? 'Final settlement reconciled' : 'Settlement remains ' + status,
    details: { finance, previousFinance: state.finance }
  };
}

function refer(state, input, actor, policy, now) {
  const result = gate(state, policy, now);
  if (state.lot.stage !== 'review' || result.code !== 'engineering') fail(409, 'This lot is currently outside the second-life review path.');
  const referral = { reference: required(input.reference, 'site engineering referral'), reason: required(input.reason, 'referral reason'), by: actor.username, at: now };
  return { state: { ...state, referral }, reason: referral.reason, details: { referral } };
}

function advance(state, action, input, actor, policy, now) {
  object(input);
  switch (action) {
    case 'correct-intake': return correction(state, input, policy, now);
    case 'link-evidence': return assessment(state, input, policy, now);
    case 'link-navigator': {
      const reopened = revisionPhase(state);
      const reason = required(input.reason, 'engineering linkage reason');
      const link = { ...input.reference, linkedAt: now, linkedBy: actor.username };
      return { state: { ...reopened, navigatorLinks: (state.navigatorLinks ?? []).filter(existing => existing.assetId !== link.assetId).concat(link) },
        reason, details: { navigatorLink: link, approvalInvalidated: state.approval?.ref ?? null } };
    }
    case 'safety': return safety(state, input, policy, now);
    case 'quote': return quote(state, input, policy, now);
    case 'approve': return approve(state, input, actor, policy, now);
    case 'handoff': return transfer(state, input, policy, now);
    case 'processing': return processLot(state, input, policy, now);
    case 'request-processing-correction': return requestProcessingCorrection(state, input, actor, policy, now);
    case 'review-processing-correction': return reviewProcessingCorrection(state, input, actor, policy, now);
    case 'settlement': return settle(state, input, actor, policy, now);
    case 'refer': return refer(state, input, actor, policy, now);
    default: fail(404, 'This operation is unavailable.');
  }
}

module.exports = { PilotError, fail, object, required, decimal, validDay, createState, gate, advance, policyVersion, quoteMatchesPolicy };
