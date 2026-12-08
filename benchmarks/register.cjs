'use strict';

const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { openDatabase, transaction } = require('../pilot/database.cjs');
const { seedAccounts } = require('../pilot/seed.cjs');
const { createAsset } = require('../navigator/store.cjs');

const reference = process.argv[2] ? require(path.resolve(process.argv[2], 'navigator/workflow.cjs')) : null;
const current = require('../navigator/workflow.cjs');
const directory = mkdtempSync(path.join(tmpdir(), 'loop-register-benchmark-'));
const db = openDatabase(directory);
const now = '2026-12-08T14:00:00.000Z';
const assetCount = 600;
const trials = 30;
function measure(implementation, params) {
  for (let i = 0; i < 4; i++) implementation.list(db, actor, params, now);
  const durations = [];
  for (let i = 0; i < trials; i++) {
    const start = performance.now();
    const page = implementation.list(db, actor, params, now);
    durations.push(performance.now() - start);
    if (page.total !== assetCount || page.items.length !== 30) throw new Error('Unexpected page');
  }
  durations.sort((a,b) => a-b);
  return { median_ms: durations[Math.ceil(trials/2)-1], p95_ms: durations[Math.ceil(trials*.95)-1] };
}

let actor;
try {
  seedAccounts(db);
  actor = db.prepare('SELECT * FROM accounts WHERE username=?').get('fleet-intake');
  transaction(db, () => {
    for (let i = 0; i < assetCount; i++) createAsset(db, actor, { asset_id: 'BENCH-' + String(i).padStart(5,'0'), level: 'pack' }, now);
  });
  const params = new URLSearchParams('offset=30');
  console.log(JSON.stringify({ node: process.version, assetCount, trials, pagesize: 30,
    baseline: reference ? measure(reference, params) : null,
    revised: measure(current, params) }, null, 2));
} finally {
  db.close();
  rmSync(directory, { recursive: true });
}
