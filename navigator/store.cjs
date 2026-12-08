'use strict';

const { randomUUID } = require('node:crypto');
const { fail, required } = require('../pilot/workflow.cjs');
const { sha256, hashPassword } = require('../pilot/security.cjs');
const { assetColumns, assetId, intake, table, decodeText, bytesOf, normalizeRule, choice } = require('./inputs.cjs');
const { rule: fixtureRule } = require('../public/navigator/fixtures.js');

const roles = Object.freeze({
  intake: 'Intake operator', engineer: 'Test engineer', reviewer: 'Approver', admin: 'Administrator'
});

function scope(actor) {
  return [actor.organization_id, actor.site_id];
}

function access(actor, ...allowed) {
  if (!Object.hasOwn(roles, actor.role) || (allowed.length && !allowed.includes(actor.role))) {
    fail(403, 'Your assigned Navigator role cannot perform this action.');
  }
}

function event(db, actor, id, kind, details, now) {
  return Number(db.prepare('INSERT INTO nav_events (organization_id,site_id,asset_id,kind,username,role,happened_at,details) VALUES (?,?,?,?,?,?,?,?)')
    .run(...scope(actor), id, kind, actor.username, actor.role, now, JSON.stringify(details)).lastInsertRowid);
}

function getAsset(db, actor, id) {
  const row = db.prepare('SELECT * FROM nav_assets WHERE organization_id=? AND site_id=? AND asset_id=?').get(...scope(actor), id);
  if (!row) fail(404, 'Battery record not found.');
  return { row, asset: JSON.parse(row.state) };
}

function hazards(asset) {
  return asset.damage === 'present' || asset.exposure === 'present';
}

function createAsset(db, actor, input, now, original = null) {
  access(actor, 'intake');
  const asset = intake(input);
  if (db.prepare('SELECT 1 FROM nav_assets WHERE organization_id=? AND site_id=? AND asset_id=?').get(...scope(actor), asset.id)) {
    fail(409, 'This asset ID is already registered at this site.');
  }
  if (asset.parent_id) {
    const parent = getAsset(db, actor, asset.parent_id).asset;
    const count = db.prepare('SELECT count(*) AS n FROM nav_assets WHERE organization_id=? AND site_id=? AND parent_id=?')
      .get(...scope(actor), asset.parent_id).n;
    if (parent.level !== 'pack' || count >= parent.expected_modules) fail(422, 'Choose a pack with an unfilled declared module position.');
  }
  asset.hold = hazards(asset) ? { reason: 'A receiving damage or exposure concern is recorded.', opened_at: now, evidence_id: null } : null;
  db.prepare('INSERT INTO nav_assets VALUES (?,?,?,?,?,?,?)')
    .run(...scope(actor), asset.id, asset.parent_id, 1, JSON.stringify(asset), now);
  event(db, actor, asset.id, 'intake-recorded', { intake: asset, original }, now);
  return { asset_id: asset.id, revision: 1 };
}

function saveAsset(db, actor, row, asset, now) {
  if (db.prepare('UPDATE nav_assets SET revision=revision+1,state=?,updated_at=? WHERE organization_id=? AND site_id=? AND asset_id=? AND revision=?')
    .run(JSON.stringify(asset), now, ...scope(actor), row.asset_id, row.revision).changes !== 1) fail(409, 'The asset has changed.');
  return { asset_id: asset.id, revision: row.revision + 1 };
}

function correction(db, actor, row, asset, input, now) {
  access(actor, 'intake');
  const reason = required(input.reason, 'intake correction reason', 300);
  const corrected = intake({ ...asset, ...input, id: asset.id, level: asset.level, parent_id: asset.parent_id });
  const childCount = db.prepare('SELECT count(*) AS n FROM nav_assets WHERE organization_id=? AND site_id=? AND parent_id=?')
    .get(...scope(actor), asset.id).n;
  if (corrected.expected_modules < childCount) fail(422, 'The declared module count cannot hide a linked module.');
  corrected.hold = asset.hold;
  if (hazards(corrected) && !hazards(asset)) {
    corrected.hold = { reason: 'A new damage or exposure concern was recorded.', opened_at: now, evidence_id: null };
  }
  event(db, actor, asset.id, 'intake-corrected', { reason, previous: asset, current: corrected }, now);
  return saveAsset(db, actor, row, corrected, now);
}

function importAssets(db, actor, input, now) {
  access(actor, 'intake');
  const bytes = bytesOf(input.file, 196608);
  const digest = sha256(bytes);
  if (db.prepare('SELECT 1 FROM nav_imports WHERE organization_id=? AND site_id=? AND sha256=?').get(...scope(actor), digest)) {
    fail(409, 'This exact intake file has already been processed.');
  }
  const rows = table(decodeText(bytes), assetColumns, 150);
  const batch = randomUUID();
  db.prepare('INSERT INTO nav_imports VALUES (?,?,?,?,?,?,?)').run(...scope(actor), batch, digest, bytes, actor.username, now);
  return { batch_id: batch, sha256: digest, rows: rows.map(({ row, values }) => {
    if (!values) return { row, error: 'Cell count differs from the CSV header.' };
    try { return { row, ...createAsset(db, actor, values, now, { batch_id: batch, source_row: row, sha256: digest }) }; }
    catch (error) {
      if (typeof error.status !== 'number') throw error;
      return { row, asset_id: values.asset_id, error: error.message };
    }
  }) };
}

function importFile(db, actor, batch) {
  const data = db.prepare('SELECT bytes FROM nav_imports WHERE organization_id=? AND site_id=? AND batch_id=?').get(...scope(actor), batch);
  if (!data) fail(404, 'Intake archive not found.');
  return data.bytes;
}

function activeRule(db, actor) {
  const activated = db.prepare("SELECT event_id,happened_at,username,details FROM nav_events WHERE organization_id=? AND site_id=? AND kind='procedure-activated' ORDER BY event_id DESC LIMIT 1")
    .get(...scope(actor));
  if (!activated) return { rule: null, activation: null };
  const { version, engineer_review } = JSON.parse(activated.details);
  const row = db.prepare('SELECT rule FROM nav_procedures WHERE organization_id=? AND site_id=? AND version=?').get(...scope(actor), version);
  return { rule: JSON.parse(row.rule), activation: { version, event_id: activated.event_id, at: activated.happened_at,
    by: activated.username, engineer_review } };
}

function approvedRule(db, actor, version) {
  const review = db.prepare("SELECT event_id,happened_at,username,details FROM nav_events WHERE organization_id=? AND site_id=? AND kind='procedure-reviewed' AND json_extract(details,'$.version')=? ORDER BY event_id DESC LIMIT 1")
    .get(...scope(actor), version);
  return review ? { event_id: review.event_id, at: review.happened_at, by: review.username, basis: JSON.parse(review.details).basis } : null;
}

function addRule(db, actor, body, now) {
  access(actor, 'admin');
  const rule = normalizeRule(body, fixtureRule);
  if (db.prepare('SELECT 1 FROM nav_procedures WHERE organization_id=? AND site_id=? AND version=?').get(...scope(actor), rule.version)) {
    fail(409, 'That procedure version already exists. Publish a distinct draft.');
  }
  db.prepare('INSERT INTO nav_procedures VALUES (?,?,?,?,?,?)').run(...scope(actor), rule.version, JSON.stringify(rule), actor.username, now);
  event(db, actor, null, 'procedure-drafted', { version: rule.version, source: rule.source }, now);
  return { version: rule.version };
}

function ruleAction(db, actor, verb, version, body, now) {
  access(actor, verb === 'review' ? 'engineer' : 'admin');
  const draft = db.prepare('SELECT rule FROM nav_procedures WHERE organization_id=? AND site_id=? AND version=?').get(...scope(actor), version);
  if (!draft) fail(404, 'Procedure version not found.');
  const basis = required(body.basis, 'documented basis for the decision', 500);
  const review = approvedRule(db, actor, version);
  if (verb === 'review') {
    if (review) fail(409, 'This immutable version already has an engineering review.');
    event(db, actor, null, 'procedure-reviewed', { version, basis }, now);
  } else {
    if (!review) fail(409, 'An engineer must review this version before activation.');
    event(db, actor, null, 'procedure-activated', { version, basis, engineer_review: review }, now);
  }
  return { version, active: verb === 'activate' };
}

function configuration(db, actor) {
  const active = activeRule(db, actor);
  const procedures = db.prepare('SELECT * FROM nav_procedures WHERE organization_id=? AND site_id=? ORDER BY created_at DESC,version')
    .all(...scope(actor)).map(row => ({
      rule: JSON.parse(row.rule), created_by: row.username, created_at: row.created_at,
      reviewed: approvedRule(db, actor, row.version), active: active.rule?.version === row.version
    }));
  const users = actor.role === 'admin' ? db.prepare("SELECT username,role,enabled,navigator_only FROM accounts WHERE organization_id=? AND site_id=? AND role IN ('intake','engineer','reviewer','admin') ORDER BY username")
    .all(...scope(actor)) : [];
  const events = db.prepare('SELECT event_id,kind,username,happened_at,details FROM nav_events WHERE organization_id=? AND site_id=? AND asset_id IS NULL ORDER BY event_id DESC LIMIT 50')
    .all(...scope(actor)).map(row => ({ ...row, details: JSON.parse(row.details) }));
  return { ...active, procedures, users, events };
}

function manageUser(db, actor, input, now) {
  access(actor, 'admin');
  const username = required(input.username, 'new or existing username', 64).toLowerCase();
  if (!/^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username)) fail(422, 'Use 3–64 letters, digits, hyphens, underscores or periods.');
  if (input.operation === 'create') {
    const role = choice(input.role, Object.keys(roles), 'role');
    if (typeof input.initial_password !== 'string' || input.initial_password.length < 16 || input.initial_password.length > 128) {
      fail(422, 'Use a unique initial password of 16–128 characters.');
    }
    if (db.prepare('SELECT 1 FROM accounts WHERE username=?').get(username)) fail(409, 'Choose another username.');
    db.prepare('INSERT INTO accounts (username,organization_id,site_id,role,password_hash,navigator_only) VALUES (?,?,?,?,?,1)')
      .run(username, ...scope(actor), role, hashPassword(input.initial_password));
    event(db, actor, null, 'user-created', { username, role }, now);
    return { username, role };
  }
  if (typeof input.enabled !== 'boolean' || input.operation !== 'set-enabled' || username === actor.username) {
    fail(422, 'Choose another account and supply an enabled or disabled status.');
  }
  const user = db.prepare('SELECT username,role FROM accounts WHERE organization_id=? AND site_id=? AND username=? AND navigator_only=1')
    .get(...scope(actor), username);
  if (!user || !Object.hasOwn(roles, user.role)) fail(404, 'Navigator account not found.');
  db.prepare('UPDATE accounts SET enabled=? WHERE organization_id=? AND site_id=? AND username=?')
    .run(input.enabled ? 1 : 0, ...scope(actor), username);
  if (!input.enabled) db.prepare('DELETE FROM sessions WHERE username=?').run(username);
  event(db, actor, null, 'user-status-changed', { username, enabled: input.enabled }, now);
  return { username, enabled: input.enabled };
}

module.exports = { roles, scope, access, event, getAsset, createAsset, saveAsset, correction, importAssets, importFile,
  activeRule, configuration, addRule, ruleAction, manageUser };
