'use strict';

const { after, before, test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { createPilotServer } = require('../pilot/server.cjs');
const { openDatabase } = require('../pilot/database.cjs');
const { seedAccounts } = require('../pilot/seed.cjs');
const { seedNavigator } = require('../navigator/seed.cjs');
const { syntheticLot } = require('../pilot/example.cjs');
const { samples } = require('../public/engine.js');
const { intakeTemplate } = require('../pilot/records.cjs');

const now = '2026-12-08T08:00:00.000Z';
let directory;
let server;
let origin;
let credentials;
const sessions = new Map();

async function start() {
  server = createPilotServer({ directory, clock: () => new Date(now), logger: { error(message) { assert.fail(message); } } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
}

async function stop() {
  if (!server?.listening) return;
  const closed = once(server, 'close');
  server.close();
  await closed;
}

async function request(route, session, data, extras = {}) {
  const headers = { ...extras };
  if (session) {
    headers.cookie = session.cookie;
    headers['x-loop-csrf'] ??= session.csrf;
  }
  if (data !== undefined) {
    headers['content-type'] = 'application/json';
    headers['idempotency-key'] ??= randomUUID();
    headers.origin ??= origin;
  }
  const response = await fetch(origin + route, { method: data === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(data) });
  const kind = response.headers.get('content-type') || '';
  const result = kind.startsWith('application/json') ? await response.json() : await response.text();
  return { response, result, status: response.status };
}

async function as(username) {
  if (sessions.has(username)) return sessions.get(username);
  const login = credentials.find(account => account.username === username);
  const auth = await request('/api/login', null, { username, password: login.password });
  assert.equal(auth.status, 200);
  const session = { cookie: auth.response.headers.get('set-cookie').split(';')[0], csrf: auth.result.csrf };
  sessions.set(username, session);
  return session;
}

async function act(id, action, actor, data, revision, expected = 200, extras) {
  const outcome = await request('/api/lots/' + id + '/' + action, await as(actor), { ...data, revision }, extras);
  assert.equal(outcome.status, expected, JSON.stringify(outcome.result));
  return outcome.result;
}

async function receive(example) {
  const outcome = await request('/api/lots', await as('fleet-intake'), example.intake);
  assert.equal(outcome.status, 201, JSON.stringify(outcome.result));
  return outcome.result;
}

async function ready(example) {
  const id = example.intake.id;
  let state = await receive(example);
  state = await act(id, 'link-evidence', 'fleet-engineer', example.report(), state.revision);
  state = await act(id, 'safety', 'fleet-ehs', example.cleared, state.revision);
  return act(id, 'quote', 'fleet-finance', example.quote, state.revision);
}

before(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'loop-pilot-tests-'));
  const db = openDatabase(directory);
  credentials = seedAccounts(db);
  seedNavigator(db, now);
  db.close();
  await start();
});

test('links signed pack evidence with role checks and rechecks holds before custody', async () => {
  const pack = 'CASE-107';
  const fixture = syntheticLot(now, { id: 'LINKED-107', pack });
  const id = fixture.intake.id;
  const asset = '/api/navigator/assets/' + pack;
  const engineer = await as('fleet-engineer');
  const reviewer = await as('fleet-reviewer');
  const view = (await request(asset, engineer)).result;
  const signed = await request(asset + '/assessment', engineer, { revision: view.revision, fingerprint: view.fingerprint, review_ref: 'NAV-ENG-107' });
  assert.equal(signed.status, 200);
  const decision = await request(asset + '/decision', reviewer, { revision: view.revision,
    assessment_id: signed.result.assessment_id, decision: 'REFER_RECYCLING', conditions: 'Fixture only',
    scope: 'Signed route review', basis: 'NAV-FIN-107' });
  assert.equal(decision.status, 200);
  const brief = await request(asset + '/brief', engineer);
  assert.equal(brief.result.assessment_id, signed.result.assessment_id);
  assert.equal((await request(asset + '/brief', await as('other-intake'))).status, 404);
  let state = await receive(fixture);
  await act(id, 'link-navigator', 'fleet-reviewer', { assetId: pack, reason: 'Wrong role' }, state.revision, 403);
  state = await act(id, 'link-navigator', 'fleet-engineer', { assetId: pack, reason: 'Confirmed identical pack identifier at receiving' }, state.revision);
  const linked = (await request('/api/lots/' + id, engineer)).result;
  assert.equal(linked.navigatorLinks[0].assessmentId, signed.result.assessment_id);
  assert.equal((await request('/api/lots/' + id, await as('fleet-intake'))).result.navigatorLinks.length, 0);
  assert.equal(linked.gate.code, 'evidence');
  state = await act(id, 'link-evidence', 'fleet-engineer', fixture.report(), state.revision);
  state = await act(id, 'safety', 'fleet-ehs', fixture.cleared, state.revision);
  state = await act(id, 'quote', 'fleet-finance', fixture.quote, state.revision);
  state = await act(id, 'approve', 'fleet-reviewer', fixture.approve, state.revision);
  const hazard = await request(asset + '/evidence', engineer, { revision: view.revision, kind: 'safety', observed_at: now, document: {
    status: 'hold', damage: 'present', exposure: 'unknown', history: 'documented',
    source_ref: 'NAV-HOLD-107', notes: 'New fictional receiving concern'
  } });
  assert.equal(hazard.status, 200);
  const blocked = (await request('/api/lots/' + id, reviewer)).result;
  assert.equal(blocked.gate.code, 'hold');
  assert.equal(blocked.approval.navigatorAssessments[0].assessmentId, signed.result.assessment_id);
  await act(id, 'handoff', 'fleet-dispatch', fixture.handoff, state.revision, 409);
});

after(async () => {
  await stop();
  await rm(directory, { recursive: true, force: true });
});

test('records authenticated intake, evidence, approval, custody and signed settlement across restart', async () => {
  const fixture = syntheticLot(now);
  const id = fixture.intake.id;
  let state = await ready(fixture);
  state = await act(id, 'approve', 'fleet-reviewer', fixture.approve, state.revision);
  state = await act(id, 'handoff', 'fleet-dispatch', fixture.handoff, state.revision);
  state = await act(id, 'processing', 'fleet-processing', fixture.processing, state.revision);
  state = await act(id, 'settlement', 'fleet-finance', { ...fixture.settlement, status: 'partial', note: 'Waiting for accepted-weight confirmation.' }, state.revision);
  const pending = (await request('/api/lots/' + id, await as('fleet-audit'))).result;
  assert.equal(pending.stage, 'settlement');
  assert.equal(pending.finance.status, 'partial');
  assert.equal(pending.finance.owner, 'fleet-finance');
  await act(id, 'settlement', 'fleet-finance', { ...fixture.settlement, note: '' }, state.revision, 422);
  await act(id, 'settlement', 'fleet-finance', fixture.settlement, state.revision);

  await stop();
  await start();
  const reopened = await request('/api/lots/' + id, await as('fleet-audit'));
  assert.equal(reopened.status, 200);
  const record = reopened.result;
  assert.equal(record.stage, 'closed');
  assert.equal(record.finance.actualNet, 20900);
  assert.equal(record.finance.variance, -700);
  assert.equal(record.finance.actualContribution, 5600);
  assert.equal(record.finance.contributionVariance, -900);
  assert.equal(record.weightDifferenceKg, 12);
  assert.equal(record.processing.outputKg, null);
  assert.equal(record.approval.by, 'fleet-reviewer');
  assert.equal(record.approval.linked[0].sha256, record.reports[0].sha256);
  assert.equal(record.events.length, 9);
  assert.equal(record.events[0].action, 'settlement');
  assert.equal(record.events[0].previousStage, 'settlement');
  assert.equal(record.events.at(-1).actor, 'fleet-intake');
  const raw = await request('/api/lots/' + id + '/evidence/' + record.reports[0].evidenceId, await as('fleet-audit'));
  assert.equal(raw.result, Buffer.from(fixture.report().content, 'base64').toString('utf8'));
  assert.match(raw.response.headers.get('content-disposition'), /attachment/);
  const exported = await request('/api/lots/' + id + '/export', await as('fleet-audit'));
  assert.equal(exported.result.finance.variance, -700);
  const register = await request('/api/register', await as('fleet-audit'));
  assert.match(register.result, /"PILOT-L1042".*"20900","-700","5600"/);
});

test('isolates organizations and sites and enforces action and evidence permissions', async () => {
  const id = 'PILOT-L1042';
  const detail = '/api/lots/' + id;
  assert.equal((await request(detail)).status, 401);
  assert.equal((await request(detail, await as('other-audit'))).status, 404);
  assert.equal((await request(detail, await as('secondary-audit'))).status, 404);
  const localView = await request(detail, await as('fleet-intake'));
  assert.equal(localView.status, 200);
  assert.equal(localView.result.finance, null);
  assert.equal(localView.result.quote, null);
  assert.equal(localView.result.events.find(event => event.action === 'settlement').details, null);
  const audit = (await request(detail, await as('fleet-audit'))).result;
  assert.equal((await request(detail + '/evidence/' + audit.reports[0].evidenceId, await as('other-audit'))).status, 404);
  assert.equal((await request(detail + '/evidence/' + audit.reports[0].evidenceId, await as('fleet-intake'))).status, 403);
  assert.equal((await request('/api/register', await as('fleet-admin'))).status, 403);
  assert.equal((await request('/api/lots', await as('fleet-audit'), syntheticLot(now).intake)).status, 403);
  assert.equal((await request('/api/lots', await as('fleet-intake'), syntheticLot(now).intake, { 'x-loop-csrf': 'invalid' })).status, 403);
  assert.equal((await request('/api/lots', await as('fleet-intake'), syntheticLot(now).intake, { origin: 'https://unrelated.example' })).status, 403);
});

test('blocks missing and mixed evidence and prevents a safety hold override', async () => {
  const fixture = syntheticLot(now, { id: 'PILOT-HOLD', pack: 'PACK-HOLD' });
  const id = fixture.intake.id;
  let state = await receive(fixture);
  await act(id, 'approve', 'fleet-reviewer', fixture.approve, state.revision, 409);
  state = await act(id, 'link-evidence', 'fleet-engineer', fixture.report({ chemistry: 'NMC' }), state.revision);
  state = await act(id, 'safety', 'fleet-ehs', fixture.cleared, state.revision);
  const mixed = (await request('/api/lots/' + id, await as('fleet-engineer'))).result;
  assert.match(mixed.gate.detail, /chemistry/);
  state = await act(id, 'link-evidence', 'fleet-engineer', fixture.report({ ...samples.hold, id: fixture.intake.packIds[0] }), state.revision);
  state = await act(id, 'quote', 'fleet-finance', fixture.quote, state.revision);
  const held = (await request('/api/lots/' + id, await as('fleet-audit'))).result;
  assert.equal(held.gate.code, 'hold');
  await act(id, 'safety', 'fleet-ehs', fixture.cleared, state.revision, 409);
  await act(id, 'link-evidence', 'fleet-engineer', fixture.report(), state.revision, 422);
  await act(id, 'approve', 'fleet-reviewer', fixture.approve, state.revision, 409);
  await act(id, 'handoff', 'fleet-dispatch', fixture.handoff, state.revision, 409);
});

test('captures aging evidence and engineering referral without automatic routing', async () => {
  const fixture = syntheticLot(now, { id: 'PILOT-REUSE', pack: 'PACK-REUSE' });
  let state = await receive(fixture);
  state = await act(state.id, 'link-evidence', 'fleet-engineer', fixture.report({}, '2026-09-01T08:00:00.000Z'), state.revision);
  state = await act(state.id, 'safety', 'fleet-ehs', fixture.cleared, state.revision);
  let record = (await request('/api/lots/' + state.id, await as('fleet-audit'))).result;
  assert.equal(record.gate.label, 'Evidence expired');
  state = await act(state.id, 'link-evidence', 'fleet-engineer', fixture.report({ ...samples.candidate, id: 'PACK-REUSE' }), state.revision);
  state = await act(state.id, 'safety', 'fleet-ehs', fixture.cleared, state.revision);
  await act(state.id, 'refer', 'fleet-engineer', { reference: 'FIXTURE-REFERRAL', reason: 'Existing qualified second-life review' }, state.revision);
  record = (await request('/api/lots/' + state.id, await as('fleet-audit'))).result;
  assert.equal(record.gate.code, 'engineering');
  assert.equal(record.referral.reference, 'FIXTURE-REFERRAL');
  assert.equal(record.stage, 'review');
});

test('superseding evidence before custody invalidates the approval and preserves prior bytes', async () => {
  const fixture = syntheticLot(now, { id: 'PILOT-REVIEW', pack: 'PACK-REVIEW' });
  let state = await ready(fixture);
  state = await act(state.id, 'approve', 'fleet-reviewer', fixture.approve, state.revision);
  const approved = (await request('/api/lots/' + state.id, await as('fleet-audit'))).result;
  const previousEvidence = approved.approval.linked[0].evidenceId;
  await act(state.id, 'link-evidence', 'fleet-engineer', fixture.report(), state.revision, 409);
  state = await act(state.id, 'link-evidence', 'fleet-engineer', fixture.report({ evidenceRef: 'FIXTURE-CORRECTED-REPORT' }), state.revision);
  const changed = (await request('/api/lots/' + state.id, await as('fleet-audit'))).result;
  assert.equal(changed.stage, 'review');
  assert.equal(changed.approval, null);
  assert.equal(changed.safety, null);
  assert.equal(changed.events[0].details.approvalInvalidated, 'FIXTURE-DISPOSITION');
  assert.equal((await request('/api/lots/' + state.id + '/evidence/' + previousEvidence, await as('fleet-audit'))).status, 200);
  await act(state.id, 'handoff', 'fleet-dispatch', fixture.handoff, state.revision, 409);
});

test('serializes concurrent changes and replays identical requests exactly once', async () => {
  const fixture = syntheticLot(now, { id: 'PILOT-RETRY', pack: 'PACK-RETRY' });
  const user = await as('fleet-intake');
  const key = randomUUID();
  const create = await request('/api/lots', user, fixture.intake, { 'idempotency-key': key });
  const repeat = await request('/api/lots', user, fixture.intake, { 'idempotency-key': key });
  assert.equal(create.status, 201);
  assert.deepEqual(repeat.result, create.result);
  assert.equal((await request('/api/lots', user, { ...fixture.intake, receivedKg: 235 }, { 'idempotency-key': key })).status, 409);

  const route = '/api/lots/' + fixture.intake.id + '/correct-intake';
  const results = await Promise.all([235, 238].map(receivedKg =>
    request(route, user, { ...fixture.intake, receivedKg, reason: 'Synthetic weigh record correction', revision: 1 })));
  assert.deepEqual(results.map(item => item.status).sort(), [200, 409]);
  const last = (await request('/api/lots/' + fixture.intake.id, await as('fleet-audit'))).result;
  assert.equal(last.events.length, 2);
  assert.equal(last.revision, 2);
  assert.equal(last.events[0].details.previousReceipt.receivedKg, 240);
});

test('retains CSV sources and rejects duplicate lot and pack IDs with per-row results', async () => {
  const row = (id, pack) => [id, 'Test sample', 'FLEET', 'LFP', 240, 1, 'REC-1', 'SEG-1', 'CON-1', now, 'net-kg', pack].join(',') + '\r\n';
  const csv = intakeTemplate + row('PILOT-IMPORT', 'PACK-IMPORT') + row('PILOT-IMPORT', 'PACK-IMPORT') + row('PILOT-DUPPACK', 'PACK-IMPORT');
  const imported = await request('/api/imports', await as('fleet-intake'), { csv });
  assert.equal(imported.status, 201);
  assert.equal(imported.result.accepted, 1);
  assert.deepEqual(imported.result.rows.map(row => !!row.error), [false, true, true]);
  const archive = await request('/api/imports/' + imported.result.batchId, await as('fleet-audit'));
  assert.equal(archive.result, csv);
  assert.equal((await request('/api/imports/' + imported.result.batchId, await as('other-audit'))).status, 404);
  assert.equal((await request('/api/imports', await as('fleet-intake'), { csv })).status, 409);
  const duplicate = syntheticLot(now, { id: 'SECONDARY-IMPORT', pack: 'PACK-IMPORT' });
  assert.equal((await request('/api/lots', await as('secondary-intake'), duplicate.intake)).status, 409);
  assert.equal((await request('/api/lots', await as('other-intake'), duplicate.intake)).status, 201);
});

test('forces ongoing custody decisions back to EHS for an active post-approval hold', async () => {
  const fixture = syntheticLot(now, { id: 'PILOT-STOP', pack: 'PACK-STOP' });
  let state = await ready(fixture);
  state = await act(state.id, 'approve', 'fleet-reviewer', fixture.approve, state.revision);
  state = await act(state.id, 'safety', 'fleet-ehs', fixture.held, state.revision);
  await act(state.id, 'handoff', 'fleet-dispatch', fixture.handoff, state.revision, 409);
  const record = (await request('/api/lots/' + state.id, await as('fleet-audit'))).result;
  assert.equal(record.gate.code, 'hold');
  assert.equal(record.next.owner, 'EHS');
  assert.equal(record.approval.ref, 'FIXTURE-DISPOSITION');
});

test('database protects committed audit events and evidence versions from routine updates', () => {
  const db = openDatabase(directory);
  try {
    assert.throws(() => db.prepare('UPDATE lot_events SET reason = ? WHERE lot_id = ?').run('changed', 'PILOT-L1042'), /append-only/);
    assert.throws(() => db.prepare('DELETE FROM evidence WHERE lot_id = ?').run('PILOT-L1042'), /immutable/);
  } finally {
    db.close();
  }
});

test('a verified snapshot restores closed lots without carrying live sessions', async () => {
  const { backupPilot } = require('../pilot/backup.cjs');
  const destination = path.join(directory, 'restore-test');
  await backupPilot(directory, destination);
  const restored = openDatabase(destination);
  try {
    const lot = restored.prepare("SELECT state FROM lots WHERE organization_id = ? AND site_id = ? AND lot_id = ?")
      .get('fleet-demo', 'receiving', 'PILOT-L1042');
    assert.equal(JSON.parse(lot.state).finance.variance, -700);
    assert.equal(restored.prepare('SELECT count(*) AS count FROM sessions').get().count, 0);
    assert.throws(() => restored.prepare('UPDATE lot_events SET reason = ?').run('edited'), /append-only/);
  } finally {
    restored.close();
  }
  await assert.rejects(backupPilot(directory, destination), { code: 'EEXIST' });
});

test('a corrected contract requires a new quote before approval can resume', async () => {
  const fixture = syntheticLot(now, { id: 'PILOT-CONTRACT', pack: 'PACK-CONTRACT' });
  let record = await ready(fixture);
  record = await act(record.id, 'correct-intake', 'fleet-intake', { ...fixture.intake, contractRef: 'FIXTURE-CONTRACT-REV', reason: 'Correct the referenced contract.' }, record.revision);
  record = await act(record.id, 'safety', 'fleet-ehs', fixture.cleared, record.revision);
  const result = await act(record.id, 'approve', 'fleet-reviewer', fixture.approve, record.revision, 409);
  assert.match(result.error, /current contract/);
  record = await act(record.id, 'quote', 'fleet-finance', { ...fixture.quote, quoteRef: 'FIXTURE-QUOTE-REV' }, record.revision);
  await act(record.id, 'approve', 'fleet-reviewer', fixture.approve, record.revision);
  const updated = (await request('/api/lots/' + record.id, await as('fleet-audit'))).result;
  assert.equal(updated.approval.quoteVersion, 2);
  assert.equal(updated.quote.contractRef, 'FIXTURE-CONTRACT-REV');
  assert.equal(updated.events.find(event => event.action === 'quote').details.previousQuote.quoteRef, 'FIXTURE-QUOTE');
});

test('reconciles measured mass with explicit residue and rejects double-counted output', async () => {
  const fixture = syntheticLot(now, { id: 'MASS-108', pack: 'MASS-PACK-108' });
  const id = fixture.intake.id;
  let state = await ready(fixture);
  state = await act(id, 'approve', 'fleet-reviewer', fixture.approve, state.revision);
  state = await act(id, 'handoff', 'fleet-dispatch', fixture.handoff, state.revision);
  const readings = { ...fixture.processing, outputKg: 180, outputRef: 'OUTPUT-108', recoveredKg: 150, residueKg: 40, balanceRef: 'BAL-108' };
  await act(id, 'processing', 'fleet-processing', { ...readings, residueKg: 49 }, state.revision, 422);
  await act(id, 'processing', 'fleet-processing', { ...readings, recoveredKg: 181 }, state.revision, 422);
  await act(id, 'processing', 'fleet-processing', readings, state.revision);
  const result = (await request('/api/lots/' + id, await as('fleet-audit'))).result;
  assert.deepEqual(result.processing.massBalance,
    { recoveredKg: 150, residueKg: 40, unaccountedKg: 8, recoveryPct: 65.79, reference: 'BAL-108' });
});
