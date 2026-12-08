'use strict';

const { randomUUID } = require('node:crypto');
const core = require('../public/navigator/assessment.js');
const { fail, required } = require('../pilot/workflow.cjs');
const { sha256 } = require('../pilot/security.cjs');
const store = require('./store.cjs');
const evidence = require('./evidence.cjs');
const { integer } = require('./inputs.cjs');

function context(db, actor, id, active, now) {
  const { row, asset } = store.getAsset(db, actor, id);
  const docs = evidence.list(db, actor, id);
  const descendants = db.prepare('SELECT asset_id FROM nav_assets WHERE organization_id=? AND site_id=? AND parent_id=? ORDER BY asset_id')
    .all(...store.scope(actor), id).map(entry => context(db, actor, entry.asset_id, active, now));
  const result = core.assess({ asset, evidence: docs, rule: active.rule, children: descendants.map(child => child.result), now });
  const snapshotDocs = docs.filter(doc => doc.current && !evidence.nonAssessmentKinds.has(doc.kind)).map(doc => ({
    id: doc.id, kind: doc.kind, sha256: doc.sha256, observed_at: doc.observed_at, recorded_by: doc.username
  }));
  const excluded = [...evidence.nonAssessmentKinds];
  // Keep unchanged approvals from earlier schema versions. Later input mutations start a new review.
  const assessmentInputEvent = db.prepare(`SELECT event_id FROM nav_events WHERE organization_id=? AND site_id=? AND asset_id=?
    AND event_id > (SELECT previous_event_id FROM nav_assessment_migration) AND (
    kind IN ('intake-recorded','intake-corrected','hold-opened','hold-released','evidence-reconciled') OR
    (kind='evidence-recorded' AND json_extract(details,'$.kind') NOT IN (${excluded.map(() => '?').join(',')}))
    ) ORDER BY event_id DESC LIMIT 1`).get(...store.scope(actor), id, ...excluded);
  const snapshot = { result, inputs: asset, rule: active.rule, rule_activation: active.activation, evidence: snapshotDocs,
    ...(assessmentInputEvent ? { assessment_input_event: assessmentInputEvent.event_id } : {}),
    modules: descendants.map(child => ({ asset_id: child.asset.id, fingerprint: child.fingerprint, evidence: child.snapshot.evidence })) };
  const { assessment_timestamp, ...reproducibleResult } = result;
  const fingerprint = sha256(JSON.stringify({ ...snapshot, result: reproducibleResult }));
  return { row, asset, docs, result, snapshot, fingerprint };
}

function latest(db, actor, id) {
  const row = db.prepare('SELECT a.*,d.decision FROM nav_assessments a LEFT JOIN nav_decisions d USING (organization_id,site_id,asset_id,assessment_id) ' +
    'WHERE a.organization_id=? AND a.site_id=? AND a.asset_id=? ORDER BY a.event_id DESC LIMIT 1').get(...store.scope(actor), id);
  if (!row) return null;
  const snapshot = JSON.parse(row.snapshot);
  return { snapshot, fingerprint: row.fingerprint, decision: row.decision ? JSON.parse(row.decision) : null };
}

function reviewerState(current, assessment) {
  if (!assessment) {
    if (current.result.recommendation_code === 'SECOND_LIFE_CANDIDATE' || current.result.recommendation_code === 'RECYCLING_REVIEW') {
      return { ...current.result, next_actions: [{ owner: 'Test engineer', action: 'Review the evidence and submit the assessment snapshot' }] };
    }
    return current.result;
  }
  if (assessment.fingerprint !== current.fingerprint) {
    return { ...reviewerState(current, null), workflow_status: 'REASSESSMENT_REQUIRED', reviewer_status: 'SUPERSEDED' };
  }
  const stored = assessment.snapshot.result;
  return {
    ...stored, workflow_status: assessment.decision ? 'DECISION_RECORDED' : 'AWAITING_APPROVAL',
    reviewer_status: assessment.decision ? 'REVIEWED' : 'PENDING',
    next_actions: assessment.decision && stored.safety_hold_status !== 'ACTIVE' ?
      [{ owner: 'Test engineer', action: 'Record the observed outcome when supporting records are available' }] :
      [{ owner: 'Approver', action: 'Review the submitted evidence and record the scoped decision or hold action' }]
  };
}

function sequence(db, actor, id, limit) {
  return db.prepare('SELECT event_id,kind,username,role,happened_at,details FROM nav_events WHERE organization_id=? AND site_id=? AND asset_id=? ORDER BY event_id DESC LIMIT ?')
    .all(...store.scope(actor), id, limit).map(event => ({ ...event, details: JSON.parse(event.details) }));
}

function detail(db, actor, id, now) {
  const active = store.activeRule(db, actor);
  const assessment = latest(db, actor, id);
  const current = context(db, actor, id, active, now);
  return {
    asset: current.asset, revision: current.row.revision, evidence: current.docs, fingerprint: current.fingerprint,
    result: reviewerState(current, assessment),
    previous_review: assessment?.decision ?? null, latest_assessment: assessment?.snapshot.result.assessment_id ?? null,
    procedure: active.activation, history: sequence(db, actor, id, 100)
  };
}

function list(db, actor, params, now) {
  const active = store.activeRule(db, actor);
  const q = String(params.get('q') || '').trim().slice(0, 100).toLowerCase();
  const offset = integer(params.get('offset') || 0, 0, 1000000, 'offset');
  const queue = params.get('queue') === '1';
  const level = params.get('level') || null;
  const recommendation = params.get('recommendation');
  const selection = "FROM nav_assets WHERE organization_id=? AND site_id=? AND (?='' OR instr(lower(asset_id || ' ' || coalesce(json_extract(state,'$.serial'),'') || ' ' || coalesce(json_extract(state,'$.model'),'')),?)>0) " +
    "AND (? IS NULL OR json_extract(state,'$.level')=?)";
  const parameters = [...store.scope(actor), q, q, level, level];
  const ordered = 'SELECT asset_id ' + selection + ' ORDER BY updated_at DESC,asset_id';
  const needsAssessmentFilter = queue || Boolean(recommendation);
  const pageSize = 30;
  const rows = needsAssessmentFilter ? db.prepare(ordered).iterate(...parameters) :
    db.prepare(ordered + ' LIMIT ? OFFSET ?').iterate(...parameters, pageSize, offset);
  const items = [];
  let total = 0;
  for (const row of rows) {
    const current = context(db, actor, row.asset_id, active, now);
    const assessment = latest(db, actor, row.asset_id);
    const result = reviewerState(current, assessment);
    if ((queue && result.workflow_status !== 'AWAITING_APPROVAL') || (recommendation && recommendation !== result.recommendation_code)) continue;
    if ((!needsAssessmentFilter || total >= offset) && items.length < pageSize) items.push({
      asset_id: row.asset_id, level: current.asset.level, model: result.confirmed_identity?.model ?? current.asset.model,
      serial: result.confirmed_identity?.serial ?? current.asset.serial, recommendation: result.recommendation_code,
      evidence_status: result.evidence_status, workflow: result.workflow_status, hold: result.safety_hold_status,
      next: result.next_actions[0]
    });
    total++;
  }
  if (!needsAssessmentFilter) total = db.prepare('SELECT count(*) AS total ' + selection).get(...parameters).total;
  return { items, total, offset, page_size: pageSize };
}

function assess(db, actor, current, input, now) {
  store.access(actor, 'engineer');
  if (input.fingerprint !== current.fingerprint) fail(409, 'Evidence or the active procedure changed. Review the refreshed assessment.');
  const review = required(input.review_ref, 'engineering review reference', 300);
  const assessmentId = randomUUID();
  const snapshot = {
    ...current.snapshot,
    result: { ...current.result, assessment_id: assessmentId, assessment_timestamp: now },
    engineer: actor.username, engineering_review: review
  };
  const evt = store.event(db, actor, current.asset.id, 'assessment-submitted', { assessment_id: assessmentId, review,
    version: current.result.rule_version, recommendation: current.result.recommendation_code, fingerprint: current.fingerprint }, now);
  db.prepare('INSERT INTO nav_assessments VALUES (?,?,?,?,?,?,?)')
    .run(...store.scope(actor), current.asset.id, assessmentId, evt, current.fingerprint, JSON.stringify(snapshot));
  return { assessment_id: assessmentId };
}

const compatibleDecisions = {
  HOLD_FOR_REVIEW: ['KEEP_HOLD'],
  NEEDS_EVIDENCE: ['REQUEST_EVIDENCE'],
  TEST_PENDING: ['REQUEST_EVIDENCE'],
  SECOND_LIFE_CANDIDATE: ['SECOND_LIFE_EVALUATION', 'REQUEST_EVIDENCE'],
  REFURBISHMENT_REVIEW: ['REFER_ENGINEERING', 'REQUEST_EVIDENCE'],
  RECYCLING_REVIEW: ['REFER_RECYCLING', 'REQUEST_EVIDENCE']
};

function approve(db, actor, current, input, now) {
  store.access(actor, 'reviewer');
  const signed = latest(db, actor, current.asset.id);
  if (!signed || signed.fingerprint !== current.fingerprint || input.assessment_id !== signed.snapshot.result.assessment_id) {
    fail(409, 'An engineer must submit a current assessment snapshot before disposition review.');
  }
  if (signed.decision) fail(409, 'This snapshot already has a recorded decision.');
  if (signed.snapshot.engineer === actor.username) fail(403, 'The submitting engineer cannot also approve this snapshot.');
  if (!compatibleDecisions[current.result.recommendation_code].includes(input.decision)) {
    fail(422, 'This decision is incompatible with the current recommendation or safety hold.');
  }
  const decision = {
    assessment_id: input.assessment_id, decision: input.decision, approver: actor.username, approved_at: now,
    scope: required(input.scope, 'decision scope', 300), conditions: required(input.conditions, 'review conditions or limits', 400),
    basis: required(input.basis, 'decision evidence or reason', 500), fingerprint: signed.fingerprint,
    rule_version: signed.snapshot.result.rule_version, signed_evidence_ids: signed.snapshot.evidence.map(doc => doc.id)
  };
  const evt = store.event(db, actor, current.asset.id, 'disposition-recorded', decision, now);
  db.prepare('INSERT INTO nav_decisions VALUES (?,?,?,?,?,?)')
    .run(...store.scope(actor), current.asset.id, input.assessment_id, evt, JSON.stringify(decision));
  return { decision };
}

function release(db, actor, current, input, active, now) {
  store.access(actor, 'reviewer');
  if (!current.asset.hold) fail(409, 'There is no active hold on this asset.');
  const reviews = current.docs.filter(doc => doc.kind === 'safety' && doc.current);
  const clearance = reviews.find(doc => doc.id === input.evidence_id && doc.data.status === 'clear');
  if (reviews.length !== 1 || !clearance || !active.rule || clearance.observed_at < current.asset.hold.opened_at ||
      Date.parse(now) - Date.parse(clearance.observed_at) > active.rule.maxAgeDays.safety * 86400000) {
    fail(422, 'Supply one current, validated clearance review observed after the hold was opened.');
  }
  const reason = required(input.reason, 'authorized release basis', 500);
  store.event(db, actor, current.asset.id, 'hold-released', { previous: current.asset.hold, evidence_id: clearance.id, reason,
    rule_version: active.rule.version }, now);
  return store.saveAsset(db, actor, current.row, { ...current.asset, hold: null }, now);
}

function action(db, actor, id, verb, input, now) {
  const { row, asset } = store.getAsset(db, actor, id);
  if (input.revision !== row.revision) fail(409, 'The asset changed. Refresh before saving.');
  if (verb === 'correct') return store.correction(db, actor, row, asset, input, now);
  const active = store.activeRule(db, actor);
  if (verb === 'evidence') return evidence.capture(db, actor, row, asset, input, active, now);
  if (verb === 'resolve-evidence') return evidence.reconcile(db, actor, row, asset, input, active, now);
  const current = context(db, actor, id, active, now);
  if (verb === 'assessment') return assess(db, actor, current, input, now);
  if (verb === 'decision') return approve(db, actor, current, input, now);
  if (verb === 'hold-release') return release(db, actor, current, input, active, now);
  fail(404, 'Navigator action not found.');
}

function passport(db, actor, id, now) {
  const view = detail(db, actor, id, now);
  const history = db.prepare('SELECT a.snapshot,a.fingerprint,d.decision FROM nav_assessments a LEFT JOIN nav_decisions d USING (organization_id,site_id,asset_id,assessment_id) ' +
    'WHERE a.organization_id=? AND a.site_id=? AND a.asset_id=? ORDER BY a.event_id').all(...store.scope(actor), id);
  return {
    schema_version: 'loop-technical-passport-1', record_type: 'Internal technical battery record',
    organization: actor.organization_id, site: actor.site_id, generated_at: now, asset: view.asset, assessment: view.result,
    assessments: history.map(row => ({ signed_snapshot: JSON.parse(row.snapshot), fingerprint: row.fingerprint, decision: row.decision ? JSON.parse(row.decision) : null })),
    evidence: view.evidence, custody: view.evidence.filter(doc => doc.kind === 'custody'),
    outcomes: view.evidence.filter(doc => doc.kind === 'outcome'), partners: view.evidence.filter(doc => doc.kind === 'partner'),
    audit: sequence(db, actor, id, -1)
  };
}

function routingReference(db, actor, id, now) {
  const current = context(db, actor, id, store.activeRule(db, actor), now);
  const signed = latest(db, actor, id);
  const review = reviewerState(current, signed);
  return {
    assetId: id, level: current.asset.level, fingerprint: current.fingerprint,
    chemistry: review.confirmed_identity?.chemistry ?? null, assessmentId: review.assessment_id,
    procedure: review.rule_version, reviewerStatus: review.reviewer_status, safety: review.safety_hold_status,
    decision: signed?.decision?.decision ?? null, decisionAt: signed?.decision?.approved_at ?? null
  };
}

module.exports = { compatibleDecisions, detail, list, action, passport, routingReference };
