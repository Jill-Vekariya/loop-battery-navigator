'use strict';

const http = require('node:http');
const path = require('node:path');
const { readFileSync } = require('node:fs');
const { openDatabase, transaction } = require('./database.cjs');
const { demoDirectory } = require('./seed.cjs');
const security = require('./security.cjs');
const records = require('./records.cjs');
const { report: settlementReview } = require('./settlement-review.cjs');
const { evaluate } = require('./evaluation.cjs');
const navigator = require('../navigator/routes.cjs');
const { PilotError, fail, object } = require('./workflow.cjs');

const bodyLimit = 384 * 1024;
const staticFiles = new Map([
  ['/', ['web/index.html', 'text/html; charset=utf-8']],
  ['/pilot.css', ['web/pilot.css', 'text/css; charset=utf-8']],
  ['/pilot.js', ['web/pilot.js', 'text/javascript; charset=utf-8']],
  ['/facility.webp', ['../public/battery-recycling-floor.webp', 'image/webp']]
]);

function respond(res, status, value, type = 'application/json; charset=utf-8', extra = {}) {
  const body = type.startsWith('application/json') && !Buffer.isBuffer(value) ? JSON.stringify(value) : value;
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    ...extra
  });
  res.end(body);
}

function attachment(res, mime, filename, value) {
  respond(res, 200, value, mime, { 'Content-Disposition': 'attachment; filename="' + filename + '"' });
}

async function requestBody(req, limit = bodyLimit) {
  if ((req.headers['content-type'] || '').split(';')[0].trim() !== 'application/json') {
    req.resume();
    fail(415, 'Use application/json.');
  }
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    fail(413, 'The request exceeds the pilot file limit.');
  }
  const parts = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total <= limit) parts.push(chunk);
  }
  if (total > limit) fail(413, 'The request exceeds the pilot file limit.');
  let value;
  try { value = JSON.parse(Buffer.concat(parts).toString('utf8')); }
  catch { fail(400, 'The request body must be valid JSON.'); }
  return object(value);
}

function me(account) {
  return {
    username: account.username, role: account.role, roleName: security.roleNames[account.role],
    organization: account.organization_id, site: account.site_id, siteName: account.site_name,
    csrf: account.csrf, policy: records.policy(account),
    canReadFinancial: records.financial.has(account.role),
    canReadEvidence: records.evidenceReaders.has(account.role),
    canExport: records.exportsAllowed.has(account.role)
  };
}

function authenticate(req, db) {
  const token = security.sessionToken(req);
  if (!token) fail(401, 'Sign in to the pilot workspace.');
  const row = db.prepare(
    'SELECT a.*,s.csrf,si.name AS site_name,si.policy FROM sessions s JOIN accounts a ON s.username = a.username JOIN sites si ON a.organization_id = si.organization_id AND a.site_id = si.site_id WHERE token_hash = ? AND expires_ms > ? AND a.enabled = 1'
  ).get(security.sha256(token), Date.now());
  if (!row) fail(401, 'Your pilot session has expired. Sign in again.');
  return row;
}

function configuredOrigin(value) {
  if (!value) return null;
  const url = new URL(value);
  if (url.origin !== value || url.protocol !== 'https:') throw new Error('Set LOOP_PILOT_ORIGIN to the HTTPS origin without a path.');
  return url;
}

function createPilotServer({ directory = demoDirectory, origin, clock = () => new Date(), logger = console, ocrEnabled = false } = {}) {
  const deployment = configuredOrigin(origin);
  const db = openDatabase(directory);
  const attempts = new Map();

  function login(req, res, input) {
    const connection = req.socket.remoteAddress;
    const time = Date.now();
    for (const [ip, state] of attempts) {
      if (state.until <= time) attempts.delete(ip);
    }
    const state = attempts.get(connection) || { count: 0, until: time + 120000 };
    if (state.count >= 20) fail(429, 'Too many sign-in attempts. Wait before retrying.');
    const username = typeof input.username === 'string' ? input.username.trim().toLowerCase() : '';
    const row = /^[a-z0-9][a-z0-9_.-]{2,63}$/.test(username)
      ? db.prepare('SELECT * FROM accounts WHERE username = ? AND enabled = 1').get(username) : null;
    if (!security.verifyPassword(input.password, row?.password_hash)) {
      attempts.set(connection, { ...state, count: state.count + 1 });
      fail(401, 'The username or password did not match.');
    }

    const token = security.secret();
    const csrf = security.secret();
    transaction(db, () => {
      db.prepare('DELETE FROM sessions WHERE expires_ms <= ?').run(time);
      const previous = security.sessionToken(req);
      if (previous) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(security.sha256(previous));
      db.prepare('INSERT INTO sessions VALUES (?,?,?,?)').run(security.sha256(token), row.username, csrf, time + security.SESSION_DURATION_MS);
    });
    attempts.delete(connection);
    const account = db.prepare('SELECT a.*,si.name AS site_name,si.policy FROM accounts a JOIN sites si ON a.organization_id = si.organization_id AND a.site_id = si.site_id WHERE a.username = ?').get(row.username);
    respond(res, 200, me({ ...account, csrf }), undefined, { 'Set-Cookie': security.cookie(token, !!deployment) });
  }

  const server = http.createServer({ requestTimeout: 20000, headersTimeout: 10000 }, async (req, res) => {
    const originUrl = deployment || new URL('http://127.0.0.1:' + server.address().port);
    try {
      if ((req.headers.host || '').toLowerCase() !== originUrl.host.toLowerCase()) fail(403, 'Use the configured pilot origin.');
      const url = new URL(req.url, originUrl);
      if (url.origin !== originUrl.origin) fail(403, 'Use the configured pilot origin.');
      const target = url.pathname;
      const method = req.method;
      const now = clock().toISOString();
      if (method === 'GET' && staticFiles.has(target)) {
        const [filename, mime] = staticFiles.get(target);
        respond(res, 200, readFileSync(path.join(__dirname, filename)), mime);
        return;
      }
      if (method === 'GET') {
        const page = navigator.staticPage(target);
        if (page) return respond(res, 200, page.bytes, page.mime);
      }
      if (!target.startsWith('/api/')) fail(404, 'Route not found.');
      if (method !== 'GET' && method !== 'POST') fail(405, 'Method unavailable.');
      if (method === 'POST' && req.headers.origin !== originUrl.origin) fail(403, 'Use a same-origin request.');
      if (method === 'POST' && target === '/api/login') {
        login(req, res, await requestBody(req));
        return;
      }
      const account = authenticate(req, db);
      if (method === 'POST' && req.headers['x-loop-csrf'] !== account.csrf) fail(403, 'Refresh the session before writing.');
      if (method === 'POST' && target === '/api/logout') {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(security.sha256(security.sessionToken(req)));
        respond(res, 200, { signedOut: true }, undefined, { 'Set-Cookie': security.cookie('', !!deployment, 0) });
        return;
      }
      if (method === 'GET' && target === '/api/session') {
        respond(res, 200, me(account));
        return;
      }
      if (target.startsWith('/api/navigator/')) {
        await navigator.route({ db, account, url, req, res, now, respond, attachment, requestBody, ocrEnabled });
        return;
      }
      if (account.navigator_only) fail(403, 'This account is assigned to the Navigator workspace.');
      if (method === 'GET' && target === '/api/lots') {
        respond(res, 200, records.list(db, account, url.searchParams, now));
        return;
      }
      if (method === 'GET' && target === '/api/intake-template') {
        attachment(res, 'text/csv; charset=utf-8', 'Loop_Pilot_Intake_Template.csv', records.intakeTemplate);
        return;
      }
      if (method === 'GET' && target === '/api/register') {
        attachment(res, 'text/csv; charset=utf-8', 'Loop_Pilot_Register.csv', records.registerCsv(db, account));
        return;
      }
      if (method === 'GET' && ['/api/settlement-review', '/api/settlement-review.csv'].includes(target)) {
        records.allow(account, records.financial);
        const download = target.endsWith('.csv');
        const review = settlementReview(db, account, url.searchParams, now, download);
        if (download) attachment(res, 'text/csv; charset=utf-8', 'Loop_Settlement_Review.csv', review);
        else respond(res, 200, review);
        return;
      }
      if (method === 'POST' && target === '/api/trial-evaluation') {
        records.allow(account, records.financial);
        const study = await requestBody(req);
        if (study.mode === 'shadow' && study.site !== account.site_id) fail(422, 'Use the study site assigned to this session.');
        const result = evaluate(study);
        respond(res, 200, { ...result, organization: account.organization_id, workspaceSite: account.site_id,
          evaluatedAt: now, inputSha256: security.sha256(JSON.stringify(study)) });
        return;
      }
      const lot = target.match(/^\/api\/lots\/([a-zA-Z0-9_-]{3,32})$/);
      const action = target.match(/^\/api\/lots\/([a-zA-Z0-9_-]{3,32})\/([a-z-]+)$/);
      const evidence = target.match(/^\/api\/lots\/([a-zA-Z0-9_-]{3,32})\/evidence\/([a-f0-9-]{36})$/);
      const source = target.match(/^\/api\/imports\/([a-f0-9-]{36})$/);
      if (method === 'GET' && lot) {
        respond(res, 200, records.detail(db, account, lot[1], now));
        return;
      }
      if (method === 'GET' && action?.[2] === 'export') {
        const record = records.exportedLot(db, account, action[1], now);
        attachment(res, 'application/json; charset=utf-8', 'Loop_' + record.id + '.json', Buffer.from(JSON.stringify(record, null, 2) + '\n'));
        return;
      }
      if (method === 'GET' && evidence) {
        const file = records.evidenceFile(db, account, evidence[1], evidence[2]);
        attachment(res, 'application/octet-stream', file.filename, Buffer.from(file.bytes));
        return;
      }
      if (method === 'GET' && source) {
        attachment(res, 'application/octet-stream', 'Intake_Source_' + source[1] + '.txt', Buffer.from(records.sourceFile(db, account, source[1])));
        return;
      }
      if (method === 'POST' && (target === '/api/lots' || target === '/api/imports' || action)) {
        const input = await requestBody(req);
        const result = records.execute(db, account, req.headers['idempotency-key'], target, input, () => {
          if (target === '/api/lots') return { status: 201, data: records.createLot(db, account, input, now) };
          if (target === '/api/imports') return { status: 201, data: records.importLots(db, account, input, now) };
          return { status: 200, data: records.apply(db, account, action[1], action[2], input, now) };
        });
        respond(res, result.status, result.data);
        return;
      }
      fail(404, 'Route not found.');
    } catch (error) {
      if (res.headersSent || res.destroyed) return;
      if (error instanceof PilotError) respond(res, error.status, { error: error.message });
      else {
        logger.error(error.message);
        respond(res, 500, { error: 'The pilot could not complete this request. Retry using the same request key.' });
      }
    }
  });
  server.on('close', () => db.close());
  return server;
}

if (require.main === module) {
  const port = Number(process.env.LOOP_PILOT_PORT || 3030);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Choose a valid LOOP_PILOT_PORT.');
    process.exitCode = 1;
  } else {
    const previousMode = process.umask(0o077);
    try {
      const server = createPilotServer({
        directory: process.env.LOOP_PILOT_DIR || demoDirectory,
        origin: process.env.LOOP_PILOT_ORIGIN,
        ocrEnabled: process.env.LOOP_NAV_OCR === '1'
      });
      server.on('error', error => {
        console.error(error.message);
        process.exitCode = 1;
      });
      server.listen(port, '127.0.0.1', () => console.log('Loop pilot listening at http://127.0.0.1:' + port));
      const stop = () => {
        server.close();
        server.closeIdleConnections();
      };
      process.once('SIGTERM', stop);
      process.once('SIGINT', stop);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    } finally {
      process.umask(previousMode);
    }
  }
}

module.exports = { createPilotServer };
