'use strict';

const { randomUUID } = require('node:crypto');
const intake = require('../public/recycler-import.js');
const workflow = require('./workflow.cjs');
const { transaction } = require('./database.cjs');
const { sha256 } = require('./security.cjs');
const navigator = require('../navigator/workflow.cjs');
const lineage = require('./lineage.cjs');

const actionRoles = Object.freeze({
  'correct-intake': 'intake',
  'link-evidence': 'engineer',
  'link-navigator': 'engineer',
  safety: 'ehs',
  quote: 'finance',
  approve: 'reviewer',
  handoff: 'dispatch',
  processing: 'processing',
  'request-processing-correction': 'processing',
  'review-processing-correction': 'reviewer',
  settlement: 'finance',
  refer: 'engineer'
});
const financial = new Set(['reviewer', 'finance', 'audit']);
const evidenceReaders = new Set(['engineer', 'ehs', 'reviewer', 'audit']);
const exportsAllowed = new Set(['reviewer', 'finance', 'audit']);
const filters = new Set(['review', 'handoff', 'processing', 'settlement', 'closed', 'reconfigured']);
const privateColumns = Object.freeze({
  contract_ref: 'contractRef', received_at: 'receivedAt', weight_basis: 'weightBasis', pack_ids: 'packIds'
});
const intakeTemplate = intake.template.trim() + ',' + Object.keys(privateColumns).join(',') + '\r\n';

function scope(actor) {
  return [actor.organization_id, actor.site_id];
}

function policy(actor) {
  return JSON.parse(actor.policy);
}

function allow(actor, roles) {
  if (!roles.has(actor.role)) workflow.fail(403, 'This role cannot perform that action.');
}

function role(actor, expected) {
  if (actor.role !== expected) workflow.fail(403, 'This role cannot perform that action.');
}

function findLot(db, actor, lotId) {
  const row = db.prepare('SELECT * FROM lots WHERE organization_id = ? AND site_id = ? AND lot_id = ?').get(...scope(actor), lotId.toUpperCase());
  if (!row) workflow.fail(404, 'Lot not found.');
  return row;
}

function lookupPacks(db, actor, lotId, packIds) {
  const query = db.prepare('SELECT site_id, lot_id FROM pack_claims WHERE organization_id = ? AND normalized_id = ?');
  for (const pack of packIds) {
    const found = query.get(actor.organization_id, pack);
    if (found && (found.site_id !== actor.site_id || found.lot_id !== lotId)) {
      workflow.fail(409, 'Battery ID ' + pack + ' is already registered on another lot in this organization.');
    }
  }
}

function savePacks(db, actor, lotId, packIds) {
  db.prepare('DELETE FROM pack_claims WHERE organization_id = ? AND site_id = ? AND lot_id = ?').run(...scope(actor), lotId);
  const insert = db.prepare('INSERT INTO pack_claims VALUES (?, ?, ?, ?)');
  for (const pack of packIds) insert.run(actor.organization_id, pack, actor.site_id, lotId);
}

function clean(state) {
  return { ...state, lot: { ...state.lot, events: [] } };
}

function appendEvent(db, actor, state, revision, action, previousStage, details, reason, now) {
  db.prepare('INSERT INTO lot_events VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(...scope(actor), state.lot.id, revision, now, actor.username, actor.role, action, previousStage,
      state.lot.stage, reason, JSON.stringify(details), workflow.policyVersion(policy(actor)));
}

function createLot(db, actor, input, now, source = null) {
  role(actor, 'intake');
  const state = workflow.createState(input, policy(actor), now, source);
  const { lot, receipt } = state;
  if (db.prepare('SELECT 1 FROM lots WHERE organization_id = ? AND site_id = ? AND lot_id = ?').get(...scope(actor), lot.id)) {
    workflow.fail(409, 'Lot ' + lot.id + ' already exists at this site.');
  }
  lookupPacks(db, actor, lot.id, receipt.packIds);
  db.prepare('INSERT INTO lots VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(...scope(actor), lot.id, 1, lot.stage, JSON.stringify(state), now);
  savePacks(db, actor, lot.id, receipt.packIds);
  appendEvent(db, actor, state, 1, 'intake', null, { receipt, intake: lot.intake }, 'Receiving recorded', now);
  return { id: lot.id, revision: 1 };
}

function importLots(db, actor, input, now) {
  role(actor, 'intake');
  if (typeof input.csv !== 'string' || Buffer.byteLength(input.csv) > 256 * 1024) {
    workflow.fail(422, 'Use a CSV up to 256 KB.');
  }
  const bytes = Buffer.from(input.csv, 'utf8');
  const digest = sha256(bytes);
  if (db.prepare('SELECT 1 FROM import_batches WHERE organization_id = ? AND site_id = ? AND sha256 = ?').get(...scope(actor), digest)) {
    workflow.fail(409, 'This exact file was already imported. Correct rejected rows in a revised file.');
  }
  let records;
  try { records = intake.parseIntakeCsv(input.csv, privateColumns); }
  catch (error) { workflow.fail(422, error.message); }
  const batchId = randomUUID();
  const rows = records.map(record => {
    if (record.error) return { row: record.row, error: record.error };
    try {
      const created = createLot(db, actor, record.values, now, { batchId, row: record.row, sha256: digest });
      return { row: record.row, id: created.id };
    } catch (error) {
      if (!(error instanceof workflow.PilotError)) throw error;
      return { row: record.row, error: error.message };
    }
  });
  db.prepare('INSERT INTO import_batches VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(...scope(actor), batchId, digest, bytes, actor.username, now);
  return { batchId, accepted: rows.filter(row => row.id).length, rows };
}

function apply(db, actor, lotId, action, input, now) {
  if (action === 'reconfigure') return reconfigure(db, actor, lotId, input, now);
  if (!Object.hasOwn(actionRoles, action)) workflow.fail(404, 'Unknown lot action.');
  role(actor, actionRoles[action]);
  const row = findLot(db, actor, lotId);
  if (!Number.isInteger(input.revision) || input.revision !== row.revision) workflow.fail(409, 'This lot changed. Refresh it before saving your draft.');
  const old = JSON.parse(row.state);
  if (old.supersededBy) workflow.fail(409, 'This historical lot is read-only. Open a resulting lot.');
  if (action === 'link-navigator') {
    const id = workflow.required(input.assetId, 'received pack identifier', 48).toUpperCase();
    if (!old.receipt.packIds.includes(id)) workflow.fail(422, 'Choose a pack identifier recorded at receiving.');
    const reference = navigator.routingReference(db, actor, id, now);
    if (reference.level !== 'pack' || reference.reviewerStatus !== 'REVIEWED' ||
        (reference.chemistry !== null && reference.chemistry !== old.lot.chemistry)) {
      workflow.fail(409, 'The pack needs a current, signed Navigator record with compatible identity.');
    }
    input = { ...input, reference };
  }
  if (['approve', 'handoff', 'processing', 'settlement'].includes(action) ||
      (action === 'review-processing-correction' && input.decision === 'approve') ||
      (action === 'safety' && input.status === 'cleared')) {
    const issue = navigatorGate(db, actor, old, now);
    if (issue) workflow.fail(409, issue.detail);
  }
  const result = workflow.advance(old, action, input, actor, policy(actor), now);
  const next = clean(result.state);
  const revision = row.revision + 1;
  if (action === 'correct-intake') {
    const removed = old.receipt.packIds.some(id => !next.receipt.packIds.includes(id));
    if (removed && (workflow.gate(old, policy(actor), now).code === 'hold' || navigatorGate(db, actor, old, now)?.code === 'hold')) {
      workflow.fail(409, 'A held lot cannot release received pack identifiers through an intake correction.');
    }
    lookupPacks(db, actor, row.lot_id, next.receipt.packIds);
  }
  if (result.blob) {
    const evidenceId = randomUUID();
    const { report, bytes } = result.blob;
    report.evidenceId = evidenceId;
    db.prepare('INSERT INTO evidence VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(...scope(actor), row.lot_id, evidenceId, report.assetId, report.filename, report.sha256, bytes, now);
  }
  const saved = db.prepare('UPDATE lots SET revision = ?, stage = ?, state = ?, updated_at = ? WHERE organization_id = ? AND site_id = ? AND lot_id = ? AND revision = ?')
    .run(revision, next.lot.stage, JSON.stringify(next), now, ...scope(actor), row.lot_id, row.revision);
  if (saved.changes !== 1) workflow.fail(409, 'This lot changed. Refresh it before saving your draft.');
  if (action === 'correct-intake') savePacks(db, actor, row.lot_id, next.receipt.packIds);
  appendEvent(db, actor, next, revision, action, old.lot.stage, result.details, result.reason, now);
  return { id: row.lot_id, revision };
}

function reconfigure(db, actor, lotId, input, now) {
  role(actor, 'reviewer');
  const currentPolicy = policy(actor);
  if (input.procedure !== currentPolicy.revision) workflow.fail(409, 'Use the current approved procedure revision.');
  const sourceList = lineage.sourceList(input);
  if (sourceList[0].id !== lotId.toUpperCase()) workflow.fail(422, 'The first source must match the open lot.');
  const existing = sourceList.map(source => {
    const row = findLot(db, actor, source.id);
    const state = JSON.parse(row.state);
    if (row.revision !== source.revision) workflow.fail(409, 'A source lot changed. Refresh before allocating packs.');
    if (!['review', 'handoff'].includes(row.stage) || state.transfer) workflow.fail(409, 'Only open lots before custody can be reconfigured.');
    if (workflow.gate(state, currentPolicy, now).code === 'hold' || navigatorGate(db, actor, state, now)?.code === 'hold') {
      workflow.fail(409, 'Resolve every active safety hold through the site process before changing lot membership.');
    }
    return { row, state };
  });
  const plan = lineage.plan(existing.map(item => item.state), input, currentPolicy, now);
  const children = plan.outputs.map(state => state.lot.id);
  for (const id of children) {
    if (db.prepare('SELECT 1 FROM lots WHERE organization_id=? AND site_id=? AND lot_id=?').get(...scope(actor), id)) {
      workflow.fail(409, 'A resulting lot ID is already registered at this site.');
    }
  }
  const allocate = db.prepare('UPDATE pack_claims SET lot_id=? WHERE organization_id=? AND site_id=? AND normalized_id=? AND lot_id=?');
  const copyEvidence = db.prepare(
    'INSERT INTO evidence SELECT organization_id, site_id, ?, evidence_id, asset_id, filename, sha256, bytes, created_at FROM evidence ' +
    'WHERE organization_id=? AND site_id=? AND lot_id=? AND evidence_id=?');
  const details = { lineageId: plan.id, parents: plan.parents, children, reference: plan.reference };
  for (const state of plan.outputs) {
    const id = state.lot.id;
    db.prepare('INSERT INTO lots VALUES (?, ?, ?, ?, ?, ?, ?)').run(...scope(actor), id, 1, state.lot.stage, JSON.stringify(state), now);
    for (const pack of state.receipt.packIds) {
      if (allocate.run(id, ...scope(actor), pack, plan.sourceByPack.get(pack)).changes !== 1) {
        workflow.fail(409, 'A pack allocation no longer matches the source lot.');
      }
    }
    for (const report of state.reports) {
      if (copyEvidence.run(id, ...scope(actor), plan.sourceByPack.get(report.assetId), report.evidenceId).changes !== 1) {
        workflow.fail(409, 'A source report is missing. Review the evidence before allocating this pack.');
      }
    }
    appendEvent(db, actor, state, 1, 'lineage-created', null, details, plan.reason, now);
  }
  for (const { row, state } of existing) {
    const next = { ...state, lot: { ...state.lot, stage: 'reconfigured' },
      supersededBy: { id: plan.id, children, reference: plan.reference } };
    const saved = db.prepare('UPDATE lots SET revision=?, stage=?, state=?, updated_at=? WHERE organization_id=? AND site_id=? AND lot_id=? AND revision=?')
      .run(row.revision + 1, next.lot.stage, JSON.stringify(next), now, ...scope(actor), row.lot_id, row.revision);
    if (saved.changes !== 1) workflow.fail(409, 'A source lot changed before allocation could be recorded.');
    appendEvent(db, actor, next, row.revision + 1, 'lineage-archived', row.stage, details, plan.reason, now);
  }
  return { id: children[0], revision: 1, lineageId: plan.id, sourceIds: plan.parents, resultingIds: children };
}

function execute(db, actor, key, route, body, operation) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{12,80}$/.test(key)) workflow.fail(400, 'Send a valid Idempotency-Key header.');
  const digest = sha256(route + '\n' + JSON.stringify(body));
  return transaction(db, () => {
    const entry = db.prepare('SELECT request_hash, response FROM commands WHERE username = ? AND idempotency_key = ?').get(actor.username, key);
    if (entry) {
      if (entry.request_hash !== digest) workflow.fail(409, 'That request key belongs to a different operation.');
      return JSON.parse(entry.response);
    }
    const response = operation();
    db.prepare('INSERT INTO commands VALUES (?, ?, ?, ?)').run(actor.username, key, digest, JSON.stringify(response));
    return response;
  });
}

function navigatorGate(db, actor, state, now) {
  const packs = state.receipt.packIds;
  if (packs.length) {
    const placeholders = packs.map(() => '?').join(', ');
    const held = db.prepare(
      'WITH RECURSIVE pack_tree(asset_id, state) AS (' +
      'SELECT asset_id, state FROM nav_assets WHERE organization_id=? AND site_id=? AND asset_id IN (' + placeholders + ') ' +
      'UNION SELECT child.asset_id, child.state FROM nav_assets child JOIN pack_tree parent ON child.parent_id=parent.asset_id ' +
      'WHERE child.organization_id=? AND child.site_id=?) SELECT 1 FROM pack_tree WHERE json_type(state, \'$.hold\')=\'object\' LIMIT 1'
    ).get(...scope(actor), ...packs, ...scope(actor));
    if (held) return { code: 'hold', label: 'Navigator safety hold', owner: 'EHS',
      detail: 'A received pack or one of its components has an active Navigator hold. Follow the controlled EHS workflow.' };
  }
  let issue = null;
  for (const link of state.navigatorLinks ?? []) {
    const current = navigator.routingReference(db, actor, link.assetId, now);
    if (current.safety === 'ACTIVE') return { code: 'hold', label: 'Navigator safety hold', owner: 'EHS',
      detail: 'A linked Navigator pack has an active hold. Follow the controlled EHS workflow.' };
    if (current.fingerprint !== link.fingerprint || current.assessmentId !== link.assessmentId || current.reviewerStatus !== 'REVIEWED') {
      issue ??= { code: 'evidence', label: 'Navigator assessment changed', owner: 'Engineering',
        detail: 'Review and relink the current signed Navigator record before proceeding.' };
    } else if (current.safety !== 'CLEAR' || current.chemistry !== state.lot.chemistry || current.decision !== 'REFER_RECYCLING') {
      issue ??= { code: 'engineering', label: 'Navigator decision requires review', owner: 'Engineering',
        detail: 'The linked Navigator decision does not support the reviewed recycling route.' };
    }
  }
  return issue;
}

function summary(db, row, state, actor, now) {
  const { lot, receipt, finance } = state;
  const sitePolicy = policy(actor);
  const siteGate = state.supersededBy ?
    { code: 'historical', label: 'Historical lot', owner: 'Audit', detail: 'Pack claims and current work moved to the resulting lots.' } :
    workflow.gate(state, sitePolicy, now);
  const gate = ['hold', 'historical'].includes(siteGate.code) ? siteGate : navigatorGate(db, actor, state, now) ?? siteGate;
  return {
    id: lot.id, name: lot.name, supplier: lot.supplier, chemistry: lot.chemistry,
    receivedKg: lot.intake.receivedKg, stage: lot.stage, revision: row.revision,
    gate, next: nextStep(state, gate, sitePolicy), updatedAt: row.updated_at, receivedAt: receipt.receivedAt,
    settlementStatus: finance?.status ?? null
  };
}

function nextStep(state, gate, sitePolicy) {
  if (state.lot.stage === 'closed') return { owner: 'Finance', label: 'Settlement closed' };
  if (gate.code === 'hold') return { owner: 'EHS', label: 'Review open hold in the site procedure' };
  if (state.processingCorrection) return { owner: 'Disposition reviewer', label: 'Review requested processing correction' };
  if (gate.code === 'engineering') return { owner: 'Engineering', label: 'Review and record the site referral' };
  if (gate.code !== 'ready') return { owner: gate.owner, label: gate.label };
  if (state.lot.stage === 'review' && !workflow.quoteMatchesPolicy(state, sitePolicy)) return { owner: 'Finance', label: 'Record the current quote' };
  if (state.lot.stage === 'settlement' && !workflow.quoteMatchesPolicy(state, sitePolicy)) {
    return { owner: 'Finance', label: 'Review the changed commercial basis through the site exception process' };
  }
  const next = {
    review: { owner: 'Disposition reviewer', label: 'Record the approved site decision' },
    handoff: { owner: 'Custody coordinator', label: 'Record the verified transfer' },
    processing: { owner: 'Processing', label: 'Record accepted weight and source batch' },
    settlement: { owner: 'Finance', label: 'Reconcile the quote and settlement' }
  };
  return next[state.lot.stage];
}

function list(db, actor, query, now) {
  const filter = (query.get('stage') || '').trim();
  const search = (query.get('q') || '').trim().slice(0, 120).toLowerCase();
  const offset = Number(query.get('offset') ?? 0);
  if (filter && !filters.has(filter)) workflow.fail(400, 'Unknown stage filter.');
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) workflow.fail(400, 'Invalid page offset.');
  const selection = "FROM lots WHERE organization_id = ? AND site_id = ? AND (? = '' OR stage = ?) AND (? = '' OR instr(lower(lot_id || ' ' || json_extract(state,'$.lot.name') || ' ' || json_extract(state,'$.lot.supplier')),?) > 0)";
  const args = [...scope(actor), filter, filter, search, search];
  const rows = db.prepare('SELECT * ' + selection + ' ORDER BY updated_at DESC, lot_id LIMIT 50 OFFSET ?').all(...args, offset);
  return {
    lots: rows.map(row => summary(db, row, JSON.parse(row.state), actor, now)),
    total: db.prepare('SELECT count(*) AS n ' + selection).get(...args).n,
    offset
  };
}

function detail(db, actor, lotId, now) {
  const row = findLot(db, actor, lotId);
  const state = JSON.parse(row.state);
  const canReadMoney = financial.has(actor.role);
  const canReadEvidence = evidenceReaders.has(actor.role);
  const events = db.prepare('SELECT * FROM lot_events WHERE organization_id = ? AND site_id = ? AND lot_id = ? ORDER BY revision DESC')
    .all(...scope(actor), row.lot_id).map(event => ({
      revision: event.revision, at: event.happened_at, actor: event.username, role: event.role,
      action: event.action, previousStage: event.before_stage, stage: event.after_stage,
      reason: event.reason, rules: event.rule_version,
      details: ((event.action === 'quote' || event.action === 'settlement') && !canReadMoney) ||
        (['link-evidence', 'link-navigator'].includes(event.action) && !canReadEvidence) ? null : JSON.parse(event.details)
    }));
  return {
    ...summary(db, row, state, actor, now),
    expected: state.lot.expectedAssets, packIds: state.receipt.packIds,
    receivingReference: state.lot.intakeRef, lotReviewReference: state.lot.segregationRef,
    intake: state.receipt, reports: canReadEvidence ? state.reports : state.reports.map(item => ({ assetId: item.assetId, testedAt: item.testedAt })),
    navigatorLinks: canReadEvidence ? state.navigatorLinks ?? [] : [],
    approval: state.approval, safety: state.lot.safety, quote: canReadMoney ? state.quote : null,
    finance: canReadMoney ? state.finance : null,
    transfer: state.transfer, processing: state.process,
    weightDifferenceKg: state.lot.processing?.weightDifferenceKg ?? null,
    lineage: state.lineage ?? null, supersededBy: state.supersededBy ?? null, processingCorrection: state.processingCorrection ?? null,
    referral: state.referral, events
  };
}

function evidenceFile(db, actor, lotId, evidenceId) {
  allow(actor, evidenceReaders);
  const row = db.prepare('SELECT filename, bytes FROM evidence WHERE organization_id = ? AND site_id = ? AND lot_id = ? AND evidence_id = ?')
    .get(...scope(actor), lotId.toUpperCase(), evidenceId);
  if (!row) workflow.fail(404, 'Evidence not found.');
  return row;
}

function sourceFile(db, actor, batchId) {
  allow(actor, new Set(['intake', 'audit']));
  const row = db.prepare('SELECT bytes FROM import_batches WHERE organization_id = ? AND site_id = ? AND batch_id = ?')
    .get(...scope(actor), batchId);
  if (!row) workflow.fail(404, 'Intake source not found.');
  return row.bytes;
}

function exportedLot(db, actor, id, now) {
  allow(actor, exportsAllowed);
  return detail(db, actor, id, now);
}

function registerCsv(db, actor) {
  allow(actor, exportsAllowed);
  const rows = [['lot_id', 'stage', 'receiving_ref', 'received_at', 'net_received_kg', 'net_dispatched_kg', 'net_accepted_kg', 'currency', 'quote_net', 'settlement_status', 'actual_net', 'variance', 'actual_contribution']];
  const records = db.prepare("SELECT state FROM lots WHERE organization_id = ? AND site_id = ? AND stage <> 'reconfigured' ORDER BY lot_id LIMIT 10001")
    .all(...scope(actor));
  if (records.length > 10000) workflow.fail(409, 'This export exceeds the pilot row limit.');
  for (const { state: raw } of records) {
    const { lot, receipt, finance, quote, transfer, process } = JSON.parse(raw);
    rows.push([lot.id, lot.stage, lot.intakeRef, receipt.receivedAt, lot.intake.receivedKg, transfer?.dispatchKg, process?.acceptedKg,
      quote?.currency, quote?.quoteNet, finance?.status, finance?.actualNet, finance?.variance, finance?.actualContribution]);
  }
  return intake.csv(rows);
}

module.exports = {
  actionRoles, financial, evidenceReaders, exportsAllowed, intakeTemplate, policy, allow, createLot, importLots,
  apply, execute, list, detail, evidenceFile, sourceFile, exportedLot, registerCsv
};
