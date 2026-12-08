'use strict';

const path = require('node:path');
const { readFileSync } = require('node:fs');
const { fail } = require('../pilot/workflow.cjs');
const transactions = require('../pilot/records.cjs');
const store = require('./store.cjs');
const evidence = require('./evidence.cjs');
const workflow = require('./workflow.cjs');
const { assetColumns, dischargeColumns } = require('./inputs.cjs');

const staticFiles = new Map([
  ['/navigator', ['navigator/web/index.html', 'text/html; charset=utf-8']],
  ['/navigator.css', ['public/navigator/studio.css', 'text/css; charset=utf-8']],
  ['/navigator-app.js', ['navigator/web/app.js', 'text/javascript; charset=utf-8']],
  ['/navigator-forms.js', ['navigator/web/forms.js', 'text/javascript; charset=utf-8']],
  ['/navigator-views.js', ['public/navigator/views.js', 'text/javascript; charset=utf-8']],
  ['/navigator-assessment.js', ['public/navigator/assessment.js', 'text/javascript; charset=utf-8']]
].map(([url, [file, mime]]) => [url, [path.resolve(__dirname, '..', file), mime]]));

function staticPage(target) {
  const entry = staticFiles.get(target);
  return entry ? { bytes: readFileSync(entry[0]), mime: entry[1] } : null;
}

const uuid = '([a-f0-9-]{36})';
const assetPath = '/api/navigator/assets/([A-Za-z0-9_.-]{3,48})';
const assetRoute = new RegExp('^' + assetPath + '$');
const docRoute = new RegExp('^' + assetPath + '/evidence/' + uuid + '(?:/(preview|normalized|ocr))?$');
const assetAction = new RegExp('^' + assetPath + '/(correct|evidence|resolve-evidence|assessment|decision|hold-release|passport|brief)$');
const archiveRoute = new RegExp('^/api/navigator/imports/' + uuid + '$');
const ruleRoute = /^\/api\/navigator\/procedures\/([A-Za-z0-9_.-]{3,64})\/(review|activate)$/;
const templates = {
  '/api/navigator/templates/intake': ['intake-v1.csv', assetColumns.join(',') + '\r\n', 'text/csv; charset=utf-8'],
  '/api/navigator/templates/discharge': ['discharge-v1.csv', dischargeColumns.join(',') + '\r\n', 'text/csv; charset=utf-8'],
  '/api/navigator/templates/bms': ['bms-v1.json', JSON.stringify({
    schema_version: 'loop-bms-1', asset_id: '', measurement_level: 'pack', observed_at: '',
    device_id: '', source_ref: '', reported_soh_pct: null, reported_soc_pct: null, reported_capacity_ah: null
  }, null, 2) + '\n', 'application/json; charset=utf-8']
};

async function route({ db, account, url, req, res, now, respond, attachment, requestBody, ocrEnabled }) {
  store.access(account);
  const target = url.pathname;
  const asset = assetRoute.exec(target);
  const action = assetAction.exec(target);
  const doc = docRoute.exec(target);
  const rule = ruleRoute.exec(target);
  const archive = archiveRoute.exec(target);
  if (req.method === 'GET') {
    if (Object.hasOwn(templates, target)) {
      const [filename, bytes, mime] = templates[target];
      return attachment(res, mime, filename, Buffer.from(bytes));
    }
    if (target === '/api/navigator/session') {
      return respond(res, 200, { username: account.username, role: account.role, role_name: store.roles[account.role],
        organization: account.organization_id, site: account.site_id, csrf: account.csrf, local_ocr: ocrEnabled });
    }
    if (target === '/api/navigator/assets') return respond(res, 200, workflow.list(db, account, url.searchParams, now));
    if (target === '/api/navigator/configuration') return respond(res, 200, store.configuration(db, account));
    if (asset) return respond(res, 200, workflow.detail(db, account, asset[1].toUpperCase(), now));
    if (doc && doc[3] !== 'ocr') {
      const file = evidence.file(db, account, doc[1].toUpperCase(), doc[2]);
      if (doc[3] === 'preview') {
        if (file.kind !== 'photo') fail(404, 'Photo preview not found.');
        return respond(res, 200, file.bytes, file.mime);
      }
      if (doc[3] === 'normalized') {
        return attachment(res, 'application/json; charset=utf-8', doc[2] + '_normalized.json', Buffer.from(file.normalized));
      }
      return attachment(res, 'application/octet-stream', file.filename, file.bytes);
    }
    if (action?.[2] === 'passport') {
      return attachment(res, 'application/json; charset=utf-8', 'Loop_' + action[1].toUpperCase() + '_passport.json',
        Buffer.from(JSON.stringify(workflow.passport(db, account, action[1].toUpperCase(), now), null, 2) + '\n'));
    }
    if (action?.[2] === 'brief') {
      const { result, revision } = workflow.detail(db, account, action[1].toUpperCase(), now);
      return respond(res, 200, {
        version: 'loop-evidence-brief-v1', asset_id: result.asset_id, revision, assessment_id: result.assessment_id,
        rule_version: result.rule_version, recommendation: result.recommendation_code, safety: result.safety_hold_status,
        reasons: result.reasons, missing_information: result.missing_information, next_actions: result.next_actions
      });
    }
    if (archive) {
      return attachment(res, 'application/octet-stream', 'intake_' + archive[1] + '_original.csv',
        Buffer.from(store.importFile(db, account, archive[1])));
    }
  }

  if (req.method === 'POST') {
    if (doc?.[3] === 'ocr') {
      store.access(account, 'intake', 'engineer');
      if (!ocrEnabled) fail(503, 'Local OCR is disabled. Transcribe the label or decode a barcode.');
      const file = evidence.file(db, account, doc[1].toUpperCase(), doc[2]);
      if (file.kind !== 'photo') fail(422, 'Choose a label photo.');
      await requestBody(req);
      const result = await evidence.ocr(file.bytes);
      return respond(res, 200, { ...result, source_id: doc[2], source_ref: file.filename });
    }
    const writers = {
      '/api/navigator/assets': () => store.createAsset(db, account, input, now),
      '/api/navigator/imports': () => store.importAssets(db, account, input, now),
      '/api/navigator/procedures': () => store.addRule(db, account, input, now),
      '/api/navigator/users': () => store.manageUser(db, account, input, now)
    };
    if (!Object.hasOwn(writers, target) && (!action || ['passport', 'brief'].includes(action[2])) && !rule) fail(404, 'Navigator route not found.');
    const input = await requestBody(req, action?.[2] === 'evidence' ? 768 * 1024 : undefined);
    const result = transactions.execute(db, account, req.headers['idempotency-key'], target, input, () => {
      if (Object.hasOwn(writers, target)) return writers[target]();
      if (rule) return store.ruleAction(db, account, rule[2], rule[1], input, now);
      return workflow.action(db, account, action[1].toUpperCase(), action[2], input, now);
    });
    return respond(res, 200, result);
  }
  fail(404, 'Navigator route not found.');
}

module.exports = { staticPage, route };
