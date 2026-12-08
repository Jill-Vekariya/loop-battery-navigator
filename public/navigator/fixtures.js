(function (root) {
  'use strict';

  const core = typeof module === 'object' && module.exports ? require('./assessment.js') : root.LoopAssessment;
  const model = 'LP-100 Training Pack';
  const manufacturer = 'Fictional Loop Test Lab';
  const names = {
    'CASE-101': 'Photo-only intake',
    'CASE-102': 'Complete second-life candidate',
    'CASE-103': 'Strong capacity with safety hold',
    'CASE-104': 'Conflicting label extractions',
    'CASE-105': 'Stale discharge test',
    'CASE-106': 'Adequate energy, insufficient surge',
    'CASE-107': 'Recycling alternative favored',
    'CASE-108': 'One module fails the procedure'
  };

  const rule = {
    version: 'LFP-STATIONARY-DEMO-v1',
    source: 'Fictional LP-100 fixture procedure, FP-01 rev 1',
    manufacturer, model, chemistry: 'LFP',
    references: {
      pack: { capacityAh: 100, method: 'FP-01', temperatureMinC: 22, temperatureMaxC: 28, cRate: 1,
        cRateTolerance: 0.05, minVoltageV: 80, maxVoltageV: 116, windowToleranceV: 0.1, minimumRetentionPct: 72, maximumRetentionPct: 105, maxGapSeconds: 120 },
      module: { capacityAh: 100, method: 'FP-01-M', temperatureMinC: 22, temperatureMaxC: 28, cRate: 1,
        cRateTolerance: 0.05, minVoltageV: 40, maxVoltageV: 58, windowToleranceV: 0.1, minimumRetentionPct: 75, maximumRetentionPct: 105, maxGapSeconds: 120 }
    },
    maxAgeDays: { safety: 21, discharge: 30, power: 30, configuration: 30, valuation: 30 },
    application: {
      id: 'stationary-workshop-backup', name: 'Workshop critical-load backup', loadProfile: 'constant',
      usableAcKwh: 5.5, continuousAcKw: 2, peakAcKw: 3.5, peakSeconds: 10, dutyCycle: 0.75, rechargeHours: 8,
      temperatureMinC: 18, temperatureMaxC: 33, dcVoltageMinV: 80, dcVoltageMaxV: 116,
      additionalWindowFraction: 1, availableFraction: 0.90,
      windowBasis: 'Fixture trace already covers the modeled DC window. No further window adjustment.'
    }
  };

  const power = {
    batteryContinuousDcKw: 4.5, bmsContinuousDcKw: 4.6, thermalContinuousDcKw: 4.2, inverterContinuousAcKw: 4,
    batteryPeakDcKw: 6.4, bmsPeakDcKw: 6, thermalPeakDcKw: 5.5, inverterPeakAcKw: 5,
    batteryPeakSeconds: 24, bmsPeakSeconds: 18, thermalPeakSeconds: 16, inverterPeakSeconds: 20,
    dcVoltageMinV: 78, dcVoltageMaxV: 120, temperatureMinC: 15, temperatureMaxC: 35,
    dutyCycle: 0.85, rechargeHours: 6, efficiency: 0.92, compatibility: 'confirmed',
    source_ref: 'Fictional system capability review SYS-01'
  };

  function dayBefore(now, days) {
    return new Date(Date.parse(now) - days * 86400000).toISOString();
  }

  function asset(id, values = {}) {
    return {
      id, level: 'pack', manufacturer, model, serial: 'FICT-' + id, chemistry: 'LFP',
      nominal_voltage_v: 100, rated_capacity_ah: 100, rated_energy_kwh: 10,
      provenance: 'Fictional vehicle fleet take-back batch 04', authorization_ref: 'Fictitious authorization OWN-04',
      parent_id: null, expected_modules: 0, damage: 'unknown', exposure: 'unknown', history: 'unknown',
      service_notes: null, hold: null, ...values
    };
  }

  function traceSamples(retention, level) {
    const duration = retention * 36;
    const count = Math.ceil(duration / 60) + 1;
    const ratio = level === 'module' ? 0.5 : 1;
    return Array.from({ length: count }, (_, index) => ({
      seconds: index * duration / (count - 1),
      volts: (116 - index * 36 / (count - 1)) * ratio,
      amps: 100
    }));
  }

  function discharge(asset, now, retention) {
    const ref = rule.references[asset.level];
    const samples = traceSamples(retention, asset.level);
    const maxGapSeconds = samples.slice(1).reduce((max, sample, i) => Math.max(max, sample.seconds - samples[i].seconds), 0);
    return {
      schema_version: 'loop-discharge-1', asset_id: asset.id, measurement_level: asset.level, instrument_id: 'FICT-CYCLER-01',
      method: ref.method, performed_at: now, temperatureC: 25, cRate: ref.cRate,
      minVoltageV: ref.minVoltageV, maxVoltageV: ref.maxVoltageV, startVoltageV: samples[0].volts, endVoltageV: samples.at(-1).volts,
      maxGapSeconds, peakCurrentA: 100, meanCurrentA: 100,
      ...core.integrate(samples, ref.maxGapSeconds)
    };
  }

  function makeDocs(record, now, retention, powerOverride = {}) {
    const doc = (kind, data, date = now) => ({
      id: record.id + '-' + kind, kind, observed_at: date, current: true, data,
      reviewer: 'Fictional test engineer', source_ref: 'Fictional fixture ' + record.id + '/' + kind
    });
    return [
      doc('identity', { fields: Object.fromEntries(core.identityFields.map(field => [field, record[field]])),
        considered_labels: [], source_ref: 'Fictional vehicle retirement manifest' }),
      doc('safety', { status: 'clear', damage: 'absent', exposure: 'absent', history: 'documented', source_ref: 'Fictional inspection SAF-01' }),
      doc('discharge', discharge(record, now, retention)),
      ...(record.level === 'pack' ? [doc('power', { ...power, ...powerOverride })] : [])
    ];
  }

  function commercial(now, favorable) {
    const amounts = { resale: favorable ? 65000 : 30000, testing: 3500, refurbishment: 3000, integration: 8000,
      logistics: 2500, compliance: 1000, warranty: 4500, overhead: 2000, contingency: 3500,
      contribution: 8000, recycling: 18000 };
    return { currency: 'INR', tax_basis: 'excludes-tax',
      quotes: Object.fromEntries(Object.entries(amounts).map(([key, amount]) => [key, {
        amount, source_ref: 'Fictional quotation Q-' + key.toUpperCase(), quote_date: now.slice(0, 10)
      }])) };
  }

  function cases(asOf) {
    const recent = dayBefore(asOf, 1);
    const supplies = (id, percent, options = {}) => {
      const record = asset(id, options.asset);
      return { asset: record, evidence: makeDocs(record, recent, percent, options.power), children: [], expected: options.expected };
    };
    const photoOnly = asset('CASE-101', { manufacturer: null, model: null, serial: null, chemistry: null,
      rated_capacity_ah: null, rated_energy_kwh: null, nominal_voltage_v: null, provenance: null, authorization_ref: null });
    const noTest = supplies('CASE-105', 86);
    noTest.evidence.find(doc => doc.kind === 'discharge').observed_at = dayBefore(asOf, 45);
    const held = supplies('CASE-103', 94, { asset: { damage: 'present', hold: { reason: 'Fictional receiving inspection reported visible damage.', evidence_id: null } } });
    const conflict = asset('CASE-104');
    const modulePack = supplies('CASE-108', 88, { asset: { expected_modules: 2 } });
    const childA = supplies('CASE-108-A', 87, { asset: { level: 'module', parent_id: 'CASE-108', nominal_voltage_v: 50, rated_energy_kwh: 5 } });
    const childB = supplies('CASE-108-B', 65, { asset: { level: 'module', parent_id: 'CASE-108', nominal_voltage_v: 50, rated_energy_kwh: 5 } });
    modulePack.children = [childA, childB];
    modulePack.evidence.push({ id: 'CASE-108-configuration', kind: 'configuration', observed_at: recent, current: true,
      data: { compatible: true, module_ids: ['CASE-108-A', 'CASE-108-B'], source_ref: 'Fictional pack assembly review' } });
    const candidate = supplies('CASE-102', 78);
    candidate.evidence.push({ id: 'CASE-102-valuation', kind: 'valuation', observed_at: recent, current: true, data: commercial(recent, true) });
    const recycle = supplies('CASE-107', 84);
    recycle.evidence.push({ id: 'CASE-107-valuation', kind: 'valuation', observed_at: recent, current: true, data: commercial(recent, false) });
    return [
      { asset: photoOnly, evidence: [{ id: 'CASE-101-photo', kind: 'photo', observed_at: recent, current: true,
        data: { source_ref: 'Synthetic intake photo' } }], children: [] },
      candidate, held,
      { asset: conflict, children: [], evidence: [
        { id: 'CASE-104-label-a', kind: 'label', observed_at: recent, current: true, data: {
          fields: { serial: 'FICT-CASE-104', model }, method: 'simulated-ocr', location: 'Label lines 1–2', confidence: null
        } },
        { id: 'CASE-104-label-b', kind: 'label', observed_at: recent, current: true, data: {
          fields: { serial: 'FICT-CASE-140', chemistry: 'NMC' }, method: 'simulated-ocr', location: 'Second label lines 1–2', confidence: null
        } }
      ] },
      noTest,
      supplies('CASE-106', 80, { power: { inverterPeakAcKw: 3.1, inverterPeakSeconds: 5, inverterContinuousAcKw: 2.8 } }),
      recycle,
      modulePack
    ].map(record => ({ ...record, name: names[record.asset.id] }));
  }

  function assessCase(record, now) {
    return core.assess({ ...record, rule, now, children: record.children.map(child => assessCase(child, now)) });
  }

  const api = Object.freeze({ rule, power, cases, assessCase, asset, discharge, traceSamples, commercial });
  root.LoopFixtures = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'object' ? globalThis : this);
