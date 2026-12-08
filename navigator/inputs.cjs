'use strict';

const core = require('../public/navigator/assessment.js');
const { parseRows } = require('../public/recycler-import.js');
const { fail, required, object } = require('../pilot/workflow.cjs');

const levels = ['pack', 'module', 'cell'];
const observations = ['unknown', 'absent', 'present'];
const assetColumns = [
  'asset_id', 'level', 'manufacturer', 'model', 'serial', 'chemistry', 'nominal_voltage_v', 'rated_capacity_ah',
  'rated_energy_kwh', 'provenance', 'authorization_ref', 'parent_id', 'expected_modules', 'damage', 'exposure', 'history', 'service_notes'
];
const dischargeColumns = [
  'schema_version', 'asset_id', 'measurement_level', 'instrument_id', 'method', 'performed_at', 'temperature_c', 'c_rate',
  'min_voltage_v', 'max_voltage_v', 'elapsed_s', 'voltage', 'voltage_unit', 'current', 'current_unit', 'current_sign'
];

function optional(value, label, length = 160) {
  return value === undefined || value === null || value === '' ? null : required(value, label, length);
}

function choice(value, choices, label) {
  if (!choices.includes(value)) fail(422, 'Choose a supported ' + label + '.');
  return value;
}

function number(value, min, max, label) {
  const raw = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : '';
  if (!/^-?\d+(\.\d{1,9})?$/.test(raw)) fail(422, 'Enter a numeric ' + label + '.');
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) fail(422, 'The ' + label + ' is out of range.');
  return parsed;
}

function optionalNumber(value, min, max, label) {
  return value === '' || value === null || value === undefined ? null : number(value, min, max, label);
}

function integer(value, min, max, label) {
  const parsed = number(value, min, max, label);
  if (!Number.isInteger(parsed)) fail(422, 'Enter a whole number for ' + label + '.');
  return parsed;
}

function day(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value || value > now.slice(0, 10)) fail(422, 'Enter a valid date on or before today.');
  return value;
}

function instant(value, now) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    fail(422, 'Use an ISO timestamp with seconds and a time zone.');
  }
  day(value.slice(0, 10), '9999-12-31');
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed > Date.parse(now)) fail(422, 'The timestamp must be at or before the current time.');
  return new Date(parsed).toISOString();
}

function assetId(value) {
  const id = required(value, 'asset ID', 48).toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_.-]{2,47}$/.test(id)) fail(422, 'Use 3–48 letters, digits, periods, hyphens or underscores for the asset ID.');
  return id;
}

function identityFields(input, complete = false) {
  const values = object(input);
  return Object.fromEntries(core.identityFields.map(field => [field, complete ? required(values[field], field) : optional(values[field], field)]));
}

function intake(input) {
  const level = choice(input.level, levels, 'measurement level');
  const parentId = input.parent_id ? assetId(input.parent_id) : null;
  const count = input.expected_modules == null || input.expected_modules === '' ? 0 : integer(input.expected_modules, 0, 24, 'declared module count');
  if (level !== 'pack' && count) fail(422, 'Only a pack can declare modules.');
  if (level !== 'module' && parentId) fail(422, 'Only modules can link to a parent pack in this pilot.');
  return {
    id: assetId(input.id || input.asset_id), level, ...identityFields(input), parent_id: parentId, expected_modules: count,
    nominal_voltage_v: optionalNumber(input.nominal_voltage_v, 0.001, 2000, 'rated voltage in V'),
    rated_capacity_ah: optionalNumber(input.rated_capacity_ah, 0.001, 1000000, 'rated capacity in Ah'),
    rated_energy_kwh: optionalNumber(input.rated_energy_kwh, 0.001, 1000000, 'rated energy in kWh'),
    provenance: optional(input.provenance, 'provenance'), authorization_ref: optional(input.authorization_ref, 'owner authorization reference'),
    damage: choice(input.damage || 'unknown', observations, 'damage observation'),
    exposure: choice(input.exposure || 'unknown', observations, 'exposure observation'),
    history: choice(input.history || 'unknown', ['unknown', 'documented'], 'service history status'),
    service_notes: optional(input.service_notes, 'service or observation notes', 400)
  };
}

function table(source, columns, maximum) {
  let rawRows;
  try { rawRows = parseRows(source, maximum); }
  catch (error) { fail(422, error.message); }
  const [header = [], ...rows] = rawRows;
  const keys = header.map(cell => cell.trim());
  if (keys.length !== columns.length || new Set(keys).size !== keys.length || keys.some(key => !columns.includes(key))) {
    fail(422, 'CSV header does not match the current downloadable schema.');
  }
  if (!rows.length) fail(422, 'The CSV has no data rows.');
  return rows.map((row, index) => ({
    row: index + 2,
    values: row.length === keys.length ? Object.fromEntries(keys.map((name, i) => [name, row[i].trim()])) : null
  }));
}

function decodeText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes); }
  catch { fail(422, 'Use UTF-8 text for this upload.'); }
}

function bytesOf(encoded, ceiling) {
  if (typeof encoded !== 'string' || encoded.length > Math.ceil(ceiling / 3) * 4 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
    fail(422, 'The file is empty, exceeds the size limit or has invalid encoding.');
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > ceiling) fail(422, 'The file is empty or exceeds the size limit.');
  return bytes;
}

function trace(bytes, asset, reference, now) {
  if (!reference) fail(422, 'Activate a procedure for this measurement level before importing discharge data.');
  const rows = table(decodeText(bytes), dischargeColumns, 2500);
  const first = rows[0].values;
  if (!first) fail(422, 'The first sample row does not match the CSV header.');
  const metadata = dischargeColumns.slice(0, 10).concat('current_sign');
  if (first.schema_version !== 'loop-discharge-1' || first.asset_id !== asset.id ||
      first.measurement_level !== asset.level || first.current_sign !== 'discharge-positive') {
    fail(422, 'Match the file schema, asset ID, measurement level and discharge-positive current convention.');
  }
  const performedAt = instant(first.performed_at, now);
  const minVoltageV = number(first.min_voltage_v, 0.001, 2000, 'lower test voltage in V');
  const maxVoltageV = number(first.max_voltage_v, 0.001, 2000, 'upper test voltage in V');
  if (maxVoltageV <= minVoltageV) fail(422, 'The upper voltage window must exceed the lower window.');
  const currents = { A: 1, mA: 0.001 };
  const voltages = { V: 1, mV: 0.001 };
  const samples = rows.map(({ row, values }) => {
    if (!values || metadata.some(key => values[key] !== first[key])) fail(422, 'Inconsistent sample metadata at data row ' + row + '.');
    if (!Object.hasOwn(voltages, values.voltage_unit) || !Object.hasOwn(currents, values.current_unit)) {
      fail(422, 'Use voltage units V or mV and current units A or mA. Ah and kWh are different quantities.');
    }
    const volts = number(values.voltage, 0, 2000000, 'sample voltage') * voltages[values.voltage_unit];
    const amps = number(values.current, 0, 5000000, 'discharge current') * currents[values.current_unit];
    if (volts < minVoltageV - 1e-8 || volts > maxVoltageV + 1e-8 || amps > 5000) {
      fail(422, 'A normalized reading at row ' + row + ' is outside the declared voltage window or import range.');
    }
    return { seconds: number(values.elapsed_s, 0, 86400, 'elapsed seconds'), volts, amps };
  });
  let totals;
  try { totals = core.integrate(samples, reference.maxGapSeconds); }
  catch (error) { fail(422, error.message); }
  return {
    schema_version: first.schema_version, asset_id: asset.id, measurement_level: asset.level,
    instrument_id: required(first.instrument_id, 'instrument identifier'), method: required(first.method, 'test method'),
    performed_at: performedAt, temperatureC: number(first.temperature_c, -60, 110, 'temperature in °C'),
    cRate: number(first.c_rate, 0.001, 20, 'recorded C-rate'),
    minVoltageV, maxVoltageV, startVoltageV: samples[0].volts, endVoltageV: samples.at(-1).volts, ...totals,
    maxGapSeconds: samples.slice(1).reduce((max, entry, i) => Math.max(max, entry.seconds - samples[i].seconds), 0),
    peakCurrentA: samples.reduce((max, entry) => Math.max(max, entry.amps), 0),
    meanCurrentA: totals.capacityAh * 3600 / totals.testDurationSeconds,
    samples
  };
}

function finiteFields(input, limits) {
  return Object.fromEntries(Object.entries(limits).map(([name, [min, max]]) => [name, number(input[name], min, max, name)]));
}

function safety(input) {
  const result = {
    status: choice(input.status, ['clear', 'unresolved', 'hold'], 'safety review result'),
    damage: choice(input.damage, observations, 'damage observation'),
    exposure: choice(input.exposure, observations, 'exposure observation'),
    history: choice(input.history, ['unknown', 'documented'], 'reviewed service history'),
    source_ref: required(input.source_ref, 'site safety review reference'),
    notes: required(input.notes, 'review finding', 500)
  };
  if (result.status === 'clear' && (result.damage !== 'absent' || result.exposure !== 'absent' || result.history !== 'documented')) {
    fail(422, 'A clear finding requires reviewed observations and documented service history.');
  }
  return result;
}

const powerLimits = {};
for (const device of ['battery', 'bms', 'thermal', 'inverter']) {
  const basis = device === 'inverter' ? 'Ac' : 'Dc';
  powerLimits[device + 'Continuous' + basis + 'Kw'] = [0, 2000];
  powerLimits[device + 'Peak' + basis + 'Kw'] = [0, 2000];
  powerLimits[device + 'PeakSeconds'] = [0, 3600];
}

function power(input) {
  const result = {
    ...finiteFields(input, { ...powerLimits, dcVoltageMinV: [0.001, 2000], dcVoltageMaxV: [0.001, 2000],
      temperatureMinC: [-60, 110], temperatureMaxC: [-60, 110], dutyCycle: [0, 1], rechargeHours: [0, 168], efficiency: [0.01, 1] }),
    compatibility: choice(input.compatibility, ['confirmed', 'failed', 'unknown'], 'BMS and inverter review result'),
    source_ref: required(input.source_ref, 'capability test or approved review reference')
  };
  if (result.dcVoltageMaxV <= result.dcVoltageMinV || result.temperatureMaxC < result.temperatureMinC) {
    fail(422, 'The verified voltage or temperature range is invalid.');
  }
  for (const device of ['battery', 'bms', 'thermal', 'inverter']) {
    const basis = device === 'inverter' ? 'Ac' : 'Dc';
    if (result[device + 'Peak' + basis + 'Kw'] < result[device + 'Continuous' + basis + 'Kw']) {
      fail(422, 'Resolve the ' + device + ' peak rating below its continuous rating.');
    }
  }
  return result;
}

function valuation(input, now) {
  const currency = choice(input.currency, ['INR'], 'currency');
  const tax_basis = choice(input.tax_basis, ['excludes-tax', 'includes-tax'], 'tax basis');
  const sources = object(input.quotes);
  const quotes = {};
  for (const key of ['resale', ...core.costKeys, 'recycling']) {
    if (!Object.hasOwn(sources, key)) continue;
    const q = object(sources[key]);
    const amount = number(q.amount, key === 'recycling' ? -100000000 : 0, 100000000, key + ' amount');
    if (Math.abs(Math.round(amount * 100) - amount * 100) > 1e-5) fail(422, 'Use at most two decimal places for financial amounts.');
    quotes[key] = { amount, source_ref: required(q.source_ref, 'quotation or basis for ' + key), quote_date: day(q.quote_date, now) };
  }
  return { currency, tax_basis, quotes };
}

function normalizeRule(input, basis) {
  const application = object(input.application);
  const maxAgeDays = {};
  for (const kind of Object.keys(basis.maxAgeDays)) maxAgeDays[kind] = integer(input.maxAgeDays?.[kind], 1, 365, kind + ' validity days');
  const references = {};
  for (const level of Object.keys(basis.references)) {
    const raw = object(input.references?.[level]);
    const r = {
      method: required(raw.method, 'comparison method'),
      ...finiteFields(raw, { capacityAh: [0.001, 1000000], temperatureMinC: [-60, 110], temperatureMaxC: [-60, 110],
        cRate: [0.001, 20], cRateTolerance: [0, 5], minVoltageV: [0.001, 2000], maxVoltageV: [0.001, 2000],
        windowToleranceV: [0, 20], minimumRetentionPct: [1, 100], maximumRetentionPct: [100, 200], maxGapSeconds: [1, 2400] })
    };
    if (r.temperatureMaxC < r.temperatureMinC || r.maxVoltageV <= r.minVoltageV || r.cRateTolerance >= r.cRate ||
        r.windowToleranceV * 2 >= r.maxVoltageV - r.minVoltageV) {
      fail(422, 'Check the ' + level + ' temperature, voltage or C-rate criteria.');
    }
    references[level] = r;
  }
  const nextApplication = {
    id: basis.application.id, name: basis.application.name,
    loadProfile: choice(application.loadProfile, ['constant', 'variable'], 'load profile'),
    ...finiteFields(application, { usableAcKwh: [0.001, 100000], continuousAcKw: [0.001, 2000], peakAcKw: [0.001, 2000],
      peakSeconds: [0, 3600], dutyCycle: [0.01, 1], rechargeHours: [0, 168], temperatureMinC: [-60, 110], temperatureMaxC: [-60, 110],
      dcVoltageMinV: [0.001, 2000], dcVoltageMaxV: [0.001, 2000], additionalWindowFraction: [0.01, 1], availableFraction: [0.01, 1] }),
    windowBasis: required(application.windowBasis, 'additional window adjustment basis', 300)
  };
  if (nextApplication.peakAcKw < nextApplication.continuousAcKw || nextApplication.dcVoltageMaxV <= nextApplication.dcVoltageMinV ||
      nextApplication.temperatureMaxC < nextApplication.temperatureMinC) fail(422, 'Check the application power, voltage and temperature ranges.');
  const ruleVersion = required(input.version, 'procedure version', 64);
  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$/.test(ruleVersion)) fail(422, 'Use a distinct procedure version without spaces.');
  return { version: ruleVersion, source: required(input.source, 'versioned procedure source', 240),
    manufacturer: basis.manufacturer, model: basis.model, chemistry: basis.chemistry, references, maxAgeDays, application: nextApplication };
}

module.exports = {
  assetColumns, dischargeColumns, levels, observations, optional, choice, number, optionalNumber, integer, day, instant, assetId,
  identityFields, intake, table, decodeText, bytesOf, trace, safety, power, valuation, normalizeRule
};
