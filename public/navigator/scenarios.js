(function (root) {
  'use strict';

  const engine = typeof module === 'object' && module.exports ? require('./assessment.js') : root.LoopAssessment;
  const profiles = Object.freeze([
    ['Commercial backup', 4, 1.5, 3, 8], ['Solar storage', 5, 1.2, 2, 5],
    ['Industrial storage', 8, 4, 6, 20], ['Telecom backup', 2, 0.8, 1.5, 10],
    ['Microgrid', 6, 2.5, 4.5, 15], ['Residential storage', 5.5, 2, 4, 12],
    ['Agricultural loads', 3.5, 1.5, 5.5, 16], ['Peak shaving', 8, 3, 4, 10]
  ].map(([name, kwh, kw, peak, seconds]) => Object.freeze({name, kwh, kw, peak, seconds})));

  function compare(result, power, base, reservePct, demandPct) {
    if (!Number.isInteger(reservePct) || reservePct < 0 || reservePct > 60 ||
        !Number.isInteger(demandPct) || demandPct < 50 || demandPct > 150) throw new RangeError('Invalid scenario assumptions');
    const retention = result.capacity_retention.value;
    const minimum = result.reference_capacity?.acceptance_min_pct;
    const maximum = result.reference_capacity?.conditions?.maximumRetentionPct;
    const inScope = result.identity_status === 'CONFIRMED' && result.evidence_status === 'COMPLETE' &&
      result.safety_hold_status === 'CLEAR' && retention != null && Number.isFinite(minimum) &&
      Number.isFinite(maximum) && retention >= minimum && retention <= maximum &&
      result.module_results.every(module => module.outcome === 'PASS') &&
      !result.reasons.some(reason => reason.code === 'MODULE_NOT_QUALIFIED');
    const measured = result.measured_energy.value;
    const window = result.calculation_assumptions?.additional_operating_window_fraction;
    const usable = inScope && measured != null && power && window != null ?
      measured * window * power.efficiency * (1 - reservePct / 100) : null;
    const demand = demandPct / 100;
    const rows = profiles.map(profile => {
      const app = { ...base, name: profile.name, usableAcKwh: profile.kwh * demand,
        continuousAcKw: profile.kw * demand, peakAcKw: profile.peak * demand, peakSeconds: profile.seconds };
      if (!inScope || usable === null) return { name: profile.name, status: 'Unavailable' };
      const fit = engine.compareApplication(usable, power, app, null);
      return { name: profile.name, status: fit.outcome, energy: fit.energy, continuous: fit.continuous_power,
        peak: fit.peak_power, surge: fit.peak_duration,
        integration: [fit.voltage, fit.temperature, fit.bms_inverter, fit.duty_and_recharge].join(' / '),
        energyMargin: usable - app.usableAcKwh, requiredKwh: app.usableAcKwh };
    });
    return { usable, rows: rows.sort((a,b) => Number(b.status === 'PASS') - Number(a.status === 'PASS') ||
      ((b.energyMargin ?? 0) - (a.energyMargin ?? 0))) };
  }

  const api = Object.freeze({ compare });
  root.LoopScenarios = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'object' ? globalThis : this);
