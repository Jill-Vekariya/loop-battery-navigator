'use strict';

const path = require('node:path');
const { readFileSync } = require('node:fs');
const { openDatabase, transaction } = require('../pilot/database.cjs');
const { demoDirectory } = require('../pilot/seed.cjs');
const fixtures = require('../public/navigator/fixtures.js');
const store = require('./store.cjs');
const evidence = require('./evidence.cjs');
const { dischargeColumns } = require('./inputs.cjs');
const { csv } = require('../public/recycler-import.js');

function dischargeFile(record, doc) {
  const test = doc.data;
  return Buffer.from(csv([dischargeColumns, ...fixtures.traceSamples(test.capacityAh, record.level).map(row => [
    'loop-discharge-1', record.id, record.level, test.instrument_id, test.method, doc.observed_at, test.temperatureC, test.cRate,
    test.minVoltageV, test.maxVoltageV, Number(row.seconds.toFixed(6)), Number(row.volts.toFixed(6)), 'V', row.amps, 'A',
    'discharge-positive'
  ])]), 'utf8');
}

function seedNavigator(db, now = new Date().toISOString()) {
  const actor = role => {
    const account = db.prepare("SELECT * FROM accounts WHERE username=? AND organization_id='fleet-demo' AND site_id='receiving' AND role=? AND enabled=1")
      .get('fleet-' + role, role);
    if (!account) throw new Error('Run npm run pilot:seed in this synthetic workspace before adding Navigator examples.');
    return account;
  };
  const admin = actor('admin');
  const engineer = actor('engineer');
  const intake = actor('intake');
  const examples = fixtures.cases(now);
  const label = readFileSync(path.join(__dirname, '..', 'public', 'navigator', 'fictional-label.png')).toString('base64');
  return transaction(db, () => {
    const active = store.activeRule(db, admin);
    if (active.rule?.version === fixtures.rule.version && db.prepare(
      "SELECT count(*) AS n FROM nav_assets WHERE organization_id='fleet-demo' AND site_id='receiving' AND asset_id LIKE 'CASE-10%'"
    ).get().n === 10) return 0;
    if (active.rule) throw new Error('A procedure is already active. Use a separate synthetic directory to seed examples.');
    store.addRule(db, admin, fixtures.rule, now);
    store.ruleAction(db, engineer, 'review', fixtures.rule.version, { basis: 'Synthetic fixture review, no operational validation' }, now);
    store.ruleAction(db, admin, 'activate', fixtures.rule.version, { basis: 'Enable the training assessment procedure' }, now);
    const configuration = store.activeRule(db, admin);
    const loadCase = ({ asset, evidence: records, children }) => {
      store.createAsset(db, intake, asset, now);
      children.forEach(loadCase);
      for (const doc of records) {
        const ctx = store.getAsset(db, intake, asset.id);
        const operator = ['photo', 'label'].includes(doc.kind) ? intake : engineer;
        const payload = { kind: doc.kind, observed_at: doc.observed_at, document: doc.data };
        if (doc.kind === 'discharge') payload.file = dischargeFile(asset, doc).toString('base64');
        if (doc.kind === 'photo') payload.file = label;
        if (doc.kind === 'safety') payload.document = { ...doc.data, notes: 'Fictional engineer’s site inspection record.' };
        if (doc.kind === 'identity') payload.document = { ...doc.data, resolution: 'Matched the fictional retirement manifest.' };
        if (doc.kind === 'label') payload.document = { ...doc.data, source_ref: 'Fictional OCR output' };
        evidence.capture(db, operator, ctx.row, ctx.asset, payload, configuration, now);
      }
    };
    examples.forEach(loadCase);
    return examples.length;
  });
}

if (require.main === module) {
  const priorMask = process.umask(0o077);
  try {
    const db = openDatabase(process.env.LOOP_PILOT_DIR || demoDirectory);
    try { console.log('Navigator fictional scenarios added: ' + seedNavigator(db)); }
    finally { db.close(); }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  } finally {
    process.umask(priorMask);
  }
}

module.exports = { seedNavigator, dischargeFile };
