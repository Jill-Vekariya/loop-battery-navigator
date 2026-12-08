'use strict';

const { readFileSync } = require('node:fs');
const { randomUUID } = require('node:crypto');
const path = require('node:path');
const { demoDirectory } = require('./seed.cjs');
const { syntheticLot } = require('./example.cjs');

async function example() {
  const port = Number(process.env.LOOP_PILOT_PORT || 3030);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Choose a valid LOOP_PILOT_PORT.');
  if (process.env.LOOP_PILOT_ORIGIN) throw new Error('Run the synthetic sample on the loopback pilot only.');
  const origin = 'http://127.0.0.1:' + port;
  const directory = path.resolve(process.env.LOOP_PILOT_DIR || demoDirectory);
  const credentialsFile = path.join(directory, 'synthetic-accounts.json');
  const credentials = JSON.parse(readFileSync(credentialsFile, 'utf8'));
  const sessions = new Map();
  const fixture = syntheticLot(new Date().toISOString());
  const lotId = fixture.intake.id;
  const route = '/api/lots/' + lotId;

  async function call(url, session, input) {
    const headers = {};
    if (session) {
      headers.cookie = session.cookie;
      headers['x-loop-csrf'] = session.csrf;
    }
    if (input !== undefined) {
      headers.origin = origin;
      headers['content-type'] = 'application/json';
      headers['idempotency-key'] = randomUUID();
    }
    const response = await fetch(origin + url, { method: input === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(input) });
    return { response, data: await response.json() };
  }

  async function account(role) {
    if (sessions.has(role)) return sessions.get(role);
    const user = credentials.find(item => item.username === 'fleet-' + role);
    if (!user) throw new Error('The synthetic ' + role + ' account is missing. Seed the pilot first.');
    const { response, data } = await call('/api/login', null, { username: user.username, password: user.password });
    if (!response.ok) throw new Error(data.error);
    const session = { cookie: response.headers.get('set-cookie').split(';')[0], csrf: data.csrf };
    sessions.set(role, session);
    return session;
  }

  async function read() {
    return call(route, await account('audit'));
  }

  async function save(role, endpoint, input) {
    const { response, data } = await call(endpoint, await account(role), input);
    if (!response.ok) throw new Error(data.error);
    return data;
  }

  try {
    let existing = await read();
    if (existing.response.status === 404) {
      let saved = await save('intake', '/api/lots', fixture.intake);
      const actions = [
        ['engineer', 'link-evidence', () => fixture.report()],
        ['ehs', 'safety', () => fixture.cleared],
        ['finance', 'quote', () => fixture.quote],
        ['reviewer', 'approve', () => fixture.approve],
        ['dispatch', 'handoff', () => ({ ...fixture.handoff, dispatchedAt: new Date().toISOString() })],
        ['processing', 'processing', () => ({ ...fixture.processing, acceptedAt: new Date().toISOString() })],
        ['finance', 'settlement', () => fixture.settlement]
      ];
      for (const [role, action, input] of actions) {
        saved = await save(role, route + '/' + action, { ...input(), revision: saved.revision });
        console.log(action + ' recorded');
      }
      existing = await read();
    }
    if (!existing.response.ok || existing.data.stage !== 'closed') {
      throw new Error('The example lot is incomplete. Finish it in the pilot workspace or use a fresh synthetic directory.');
    }
    const record = existing.data;
    console.log(JSON.stringify({
      lot: record.id, stage: record.stage, activityRecords: record.events.length,
      weightDifferenceKg: record.weightDifferenceKg, settlementGapINR: record.finance.variance,
      contributionINR: record.finance.actualContribution
    }, null, 2));
  } finally {
    for (const session of sessions.values()) {
      await call('/api/logout', session, {}).catch(() => {});
    }
  }
}

example().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
