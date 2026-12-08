'use strict';

const { randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { object, required, fail } = require('../pilot/workflow.cjs');
const { sha256 } = require('../pilot/security.cjs');
const core = require('../public/navigator/assessment.js');
const store = require('./store.cjs');
const inputs = require('./inputs.cjs');

const kinds = Object.freeze({
  photo: ['intake', 'engineer'], source: ['intake', 'engineer'], label: ['intake', 'engineer'],
  identity: ['engineer'], safety: ['engineer'], discharge: ['engineer'], power: ['engineer'],
  bms: ['engineer'], valuation: ['engineer', 'reviewer'], configuration: ['engineer'],
  custody: ['intake'], partner: ['engineer', 'reviewer'], outcome: ['engineer', 'reviewer']
});
const singleKinds = new Set(['identity', 'safety', 'discharge', 'power', 'valuation', 'configuration']);
const nonAssessmentKinds = new Set(['custody', 'outcome', 'partner', 'bms']);
const imageMime = { png: 'image/png', jpg: 'image/jpeg' };
const photoLimit = 512 * 1024;

function list(db, actor, assetId) {
  return db.prepare(`SELECT d.document_id AS id,d.kind,d.filename,d.mime,d.sha256,d.observed_at,d.added_at,d.username,d.supersedes,d.normalized,
      r.retained_id AS reconciled_to,r.event_id AS resolution_event_id,
      r.excluded_id IS NULL AND NOT EXISTS(
        SELECT 1 FROM nav_documents n WHERE n.organization_id=d.organization_id AND n.site_id=d.site_id AND n.asset_id=d.asset_id AND n.supersedes=d.document_id
      ) AS current
      FROM nav_documents d LEFT JOIN nav_evidence_resolutions r
        ON r.organization_id=d.organization_id AND r.site_id=d.site_id AND r.asset_id=d.asset_id AND r.excluded_id=d.document_id
      WHERE d.organization_id=? AND d.site_id=? AND d.asset_id=? ORDER BY d.added_at,d.document_id`)
    .all(...store.scope(actor), assetId).map(({ normalized, current, ...entry }) => {
      const { samples, ...data } = JSON.parse(normalized);
      return { ...entry, current: !!current, data };
    });
}

function file(db, actor, assetId, id) {
  const match = db.prepare('SELECT * FROM nav_documents WHERE organization_id=? AND site_id=? AND asset_id=? AND document_id=?')
    .get(...store.scope(actor), assetId, id);
  if (!match) fail(404, 'Evidence file not found.');
  return { ...match, bytes: Buffer.from(match.bytes) };
}

function photoType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) &&
      bytes.subarray(12, 16).toString('ascii') === 'IHDR') {
    return { ext: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length < 12 || bytes.readUInt16BE(0) !== 0xffd8) return null;
  for (let p = 2; p + 9 < bytes.length;) {
    if (bytes[p] !== 0xff) return null;
    while (bytes[p] === 0xff) p++;
    const marker = bytes[p++];
    if (p + 8 >= bytes.length) return null;
    const segment = bytes.readUInt16BE(p);
    if (segment < 2 || p + segment > bytes.length) return null;
    if (marker === 0xc0 || marker === 0xc2) return { ext: 'jpg', width: bytes.readUInt16BE(p + 5), height: bytes.readUInt16BE(p + 3) };
    if (marker === 0xda || marker === 0xd9) return null;
    p += segment;
  }
  return null;
}

function photo(bytes) {
  const dimensions = photoType(bytes);
  if (!dimensions || !dimensions.height || !dimensions.width || dimensions.width * dimensions.height > 16000000) {
    fail(422, 'Upload a supported PNG or JPEG photo, at most 16 megapixels and 512 KB.');
  }
  return { ...dimensions, mime: imageMime[dimensions.ext] };
}

function label(input, docs) {
  const method = inputs.choice(input.method, ['manual-transcription', 'local-ocr', 'barcode-decoder', 'simulated-ocr'], 'label extraction method');
  const fields = inputs.identityFields(input.fields);
  if (Object.values(fields).every(value => value === null)) fail(422, 'Record at least one observed label field.');
  const source_id = inputs.optional(input.source_id, 'source document ID');
  if (source_id && !docs.some(doc => doc.id === source_id && ['photo', 'source'].includes(doc.kind))) fail(422, 'Choose a source file attached to this asset.');
  if (method === 'local-ocr' && !source_id) fail(422, 'Link the original label photo to an OCR suggestion.');
  const confidence = input.confidence == null ? null : inputs.number(input.confidence, 0, 100, 'provider confidence percentage');
  return { method, fields, source_id, confidence, location: required(input.location, 'location in the source'),
    source_ref: required(input.source_ref, 'source reference'), status: 'UNCONFIRMED' };
}

function identity(input, docs, asset) {
  const labels = docs.filter(doc => doc.current && doc.kind === 'label');
  const declared = Object.fromEntries(core.identityFields.map(field => [field, asset[field] ?? null]));
  return {
    fields: inputs.identityFields(input.fields, true), recorded_intake_fields: declared,
    considered_labels: labels.map(doc => doc.id), source_ref: required(input.source_ref, 'verified label or provenance source'),
    resolution: required(input.resolution, 'engineer confirmation and resolution notes', 500)
  };
}

function configuration(input, childIds) {
  if (!Array.isArray(input.module_ids) || typeof input.compatible !== 'boolean') fail(422, 'Specify reviewed module IDs and an explicit compatibility finding.');
  const ids = input.module_ids.map(inputs.assetId);
  if (ids.length !== childIds.length || new Set(ids).size !== ids.length || ids.some(id => !childIds.includes(id))) {
    fail(422, 'List every currently linked module exactly once.');
  }
  return { module_ids: ids, compatible: input.compatible, source_ref: required(input.source_ref, 'pack configuration review reference') };
}

function bms(input, asset) {
  if (input.schema_version !== 'loop-bms-1' || input.asset_id !== asset.id || input.measurement_level !== asset.level) {
    fail(422, 'Match the BMS schema, asset ID and measurement level.');
  }
  return {
    schema_version: 'loop-bms-1', asset_id: asset.id, measurement_level: asset.level, status: 'REPORTED_ESTIMATE',
    device_id: required(input.device_id, 'BMS device identifier'), source_ref: required(input.source_ref, 'BMS export reference'),
    reported_soh_pct: inputs.optionalNumber(input.reported_soh_pct, 0, 150, 'BMS-reported SOH in percent'),
    reported_soc_pct: inputs.optionalNumber(input.reported_soc_pct, 0, 100, 'BMS-reported SOC in percent'),
    reported_capacity_ah: inputs.optionalNumber(input.reported_capacity_ah, 0, 100000, 'BMS-reported capacity in Ah')
  };
}

function custody(input) {
  return {
    from: required(input.from, 'previous custodian'), to: required(input.to, 'receiving custodian'),
    location: required(input.location, 'receiving location'), source_ref: required(input.source_ref, 'custody record reference')
  };
}

function partner(input, now) {
  return {
    name: required(input.name, 'partner name'), role: inputs.choice(input.role, ['recycler', 'refurbisher'], 'partner role'),
    jurisdiction: required(input.jurisdiction, 'registration jurisdiction'),
    registration_ref: required(input.registration_ref, 'registration evidence or registry reference'),
    verified_on: inputs.day(input.verified_on, now), verification_ref: required(input.verification_ref, 'documented verification reference'),
    verified_by: 'recorded by signed-in reviewer'
  };
}

function outcome(input, ctx) {
  const decisionId = required(input.assessment_id, 'reviewed assessment ID');
  const found = ctx.db.prepare('SELECT 1 FROM nav_decisions WHERE organization_id=? AND site_id=? AND asset_id=? AND assessment_id=?')
    .get(...store.scope(ctx.actor), ctx.asset.id, decisionId);
  if (!found) fail(422, 'Link an existing reviewed decision for this asset.');
  return {
    assessment_id: decisionId,
    result: inputs.choice(input.result, ['field-performance', 'rework', 'returned', 'recycled'], 'observed outcome'),
    observed: required(input.observed, 'observed result', 500), uncertainty: required(input.uncertainty, 'known limitations or uncertainty', 500),
    source_ref: required(input.source_ref, 'field, rework, return or recycler evidence reference')
  };
}

function normalized(kind, doc, ctx) {
  const handlers = {
    label: () => label(doc, ctx.docs),
    identity: () => identity(doc, ctx.docs, ctx.asset),
    safety: () => inputs.safety(doc),
    power: () => inputs.power(doc),
    valuation: () => inputs.valuation(doc, ctx.now),
    configuration: () => configuration(doc, ctx.childIds),
    bms: () => bms(doc, ctx.asset),
    custody: () => custody(doc),
    partner: () => partner(doc, ctx.now),
    outcome: () => outcome(doc, ctx)
  };
  return handlers[kind]();
}

function insert(db, actor, assetId, kind, data, bytes, extension, mime, observedAt, now, supersedes = null, id = randomUUID()) {
  const filename = kind + '_' + id + '.' + extension;
  const digest = sha256(bytes);
  db.prepare('INSERT INTO nav_documents VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(...store.scope(actor), assetId, id, kind, filename, mime, digest, bytes, JSON.stringify(data), observedAt, now, actor.username, supersedes);
  store.event(db, actor, assetId, 'evidence-recorded', { id, kind, observed_at: observedAt, sha256: digest, supersedes }, now);
  return { id, kind, sha256: digest };
}

function capture(db, actor, row, asset, input, active, now) {
  const kind = input.kind;
  if (!Object.hasOwn(kinds, kind)) fail(422, 'Choose a supported evidence type.');
  store.access(actor, ...kinds[kind]);
  const docs = list(db, actor, asset.id);
  const childIds = db.prepare('SELECT asset_id FROM nav_assets WHERE organization_id=? AND site_id=? AND parent_id=? ORDER BY asset_id')
    .all(...store.scope(actor), asset.id).map(record => record.asset_id);
  const supersedes = inputs.optional(input.supersedes, 'superseded evidence ID');
  if (supersedes && (!singleKinds.has(kind) || !docs.some(doc => doc.current && doc.kind === kind && supersedes === doc.id))) {
    fail(422, 'Select a current evidence version of the same type to correct.');
  }
  const hasRequiredSourceTime = ['safety', 'power', 'configuration', 'valuation'].includes(kind);
  let observedAt = input.observed_at || hasRequiredSourceTime ? inputs.instant(input.observed_at, now) : now;
  const document = input.document == null ? {} : object(input.document);
  let bytes;
  let data;
  let mime;
  let ext;
  if (kind === 'photo') {
    bytes = inputs.bytesOf(input.file, photoLimit);
    const shape = photo(bytes);
    ({ mime, ext } = shape);
    data = { source_ref: required(document.source_ref, 'photo source'), width: shape.width, height: shape.height };
  } else if (kind === 'source') {
    bytes = inputs.bytesOf(input.file, photoLimit);
    const isPdf = bytes.length > 8 && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
    data = { source_ref: required(document.source_ref, 'document reference'), type: isPdf ? 'PDF' : 'UTF-8 text' };
    ext = isPdf ? 'pdf' : 'txt';
    mime = 'application/octet-stream';
    if (!isPdf) inputs.decodeText(bytes);
  } else if (kind === 'discharge') {
    bytes = inputs.bytesOf(input.file, 245760);
    data = inputs.trace(bytes, asset, active.rule?.references[asset.level], now);
    observedAt = data.performed_at;
    mime = 'text/csv';
    ext = 'csv';
  } else {
    bytes = input.file ? inputs.bytesOf(input.file, 65536) : Buffer.from(JSON.stringify(document), 'utf8');
    let source = document;
    if (input.file) {
      let parsed;
      try { parsed = JSON.parse(inputs.decodeText(bytes)); }
      catch { fail(422, 'Use a valid UTF-8 JSON evidence document.'); }
      source = object(parsed);
    }
    if (bytes.length > 65536) fail(422, 'The evidence record exceeds 64 KB.');
    if (kind === 'bms') observedAt = inputs.instant(source.observed_at, now);
    data = normalized(kind, source, { db, actor, asset, docs, childIds, now });
    mime = 'application/json';
    ext = 'json';
  }
  const added = insert(db, actor, asset.id, kind, data, bytes, ext, mime, observedAt, now, supersedes);
  if (kind === 'safety' && (data.status === 'hold' || data.damage === 'present' || data.exposure === 'present')) {
    asset.hold = { reason: data.notes, opened_at: now, evidence_id: added.id };
    store.event(db, actor, asset.id, 'hold-opened', asset.hold, now);
  }
  return { ...added, ...store.saveAsset(db, actor, row, asset, now) };
}

function reconcile(db, actor, row, asset, input, active, now) {
  store.access(actor, 'engineer');
  if (!singleKinds.has(input.kind)) fail(422, 'Choose a supported conflicting evidence type.');
  const candidates = list(db, actor, asset.id).filter(doc => doc.current && doc.kind === input.kind);
  const retained = candidates.find(doc => doc.id === input.retained_id);
  if (candidates.length < 2 || !retained) fail(409, 'Choose one of the current sources in an unresolved conflict.');
  const reason = required(input.reason, 'documented evidence reconciliation basis', 500);
  const excluded = candidates.filter(doc => doc !== retained);
  const reference = doc => ({ id: doc.id, sha256: doc.sha256, observed_at: doc.observed_at });
  const eventId = store.event(db, actor, asset.id, 'evidence-reconciled', {
    kind: input.kind, retained: reference(retained), excluded: excluded.map(reference),
    reason, rule_version: active.rule?.version ?? null
  }, now);
  const insertResolution = db.prepare('INSERT INTO nav_evidence_resolutions VALUES (?,?,?,?,?,?)');
  for (const doc of excluded) insertResolution.run(...store.scope(actor), asset.id, doc.id, retained.id, eventId);
  return { retained_id: retained.id, event_id: eventId, ...store.saveAsset(db, actor, row, asset, now) };
}

let ocrBusy = false;
async function ocr(bytes) {
  if (ocrBusy) fail(429, 'The local label reader is busy. Try again shortly.');
  photo(bytes);
  ocrBusy = true;
  try {
    const output = await new Promise((resolve, reject) => {
      const process = execFile('tesseract', ['stdin', 'stdout', '-l', 'eng', '--psm', '6'],
        { encoding: 'utf8', timeout: 8000, maxBuffer: 32768 }, (error, stdout) => error ? reject(error) : resolve(stdout));
      process.stdin.on('error', () => {});
      process.stdin.end(bytes);
    });
    const fields = {};
    const locations = [];
    output.split(/\r?\n/).forEach((line, position) => {
      const match = /^(manufacturer|model|serial|chemistry)\s*[:=]\s*([^\x00-\x1f]{1,120})$/i.exec(line.trim());
      if (!match) return;
      fields[match[1].toLowerCase()] = match[2].trim();
      locations.push(position + 1);
    });
    return { fields, location: locations.length ? 'OCR output lines ' + locations.join(', ') : 'Label crop',
      method: 'local-ocr', confidence: null, extracted_text: output.slice(0, 8000) };
  } catch (error) {
    if (error.code === 'ENOENT') fail(503, 'Install Tesseract with its English language data to enable local OCR.');
    fail(422, 'The local reader could not extract this image. Try a clearer crop or transcribe the label.');
  } finally {
    ocrBusy = false;
  }
}

module.exports = { list, file, capture, reconcile, insert, ocr, singleKinds, nonAssessmentKinds };
