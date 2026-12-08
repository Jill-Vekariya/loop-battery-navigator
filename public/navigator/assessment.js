(function (root) {
  'use strict';

  const version = 'navigator-1.0.0';
  const day = 86400000;
  const identityFields = ['manufacturer', 'model', 'serial', 'chemistry'];
  const costKeys = ['testing', 'refurbishment', 'integration', 'logistics', 'compliance', 'warranty', 'overhead', 'contingency', 'contribution'];
  const routes = Object.freeze({
    NEEDS_EVIDENCE: 'Needs evidence',
    HOLD_FOR_REVIEW: 'Safety hold',
    TEST_PENDING: 'Test or validation pending',
    SECOND_LIFE_CANDIDATE: 'Second-life candidate',
    REFURBISHMENT_REVIEW: 'Engineering review',
    RECYCLING_REVIEW: 'Recycling review'
  });

  function metric(value, units, method, reference = null, explanation = null) {
    return { value, units, method, reference, explanation };
  }

  function integrate(samples, maxGapSeconds) {
    if (!Array.isArray(samples) || samples.length < 2 || samples[0]?.seconds !== 0) {
      throw new Error('Supply at least two normalized samples starting at zero seconds.');
    }
    let ampSeconds = 0;
    let wattSeconds = 0;
    for (let index = 0; index < samples.length; index++) {
      const sample = samples[index];
      if (!sample || !Number.isFinite(sample.seconds) || !Number.isFinite(sample.volts) ||
          !Number.isFinite(sample.amps) || sample.volts < 0 || sample.amps < 0) {
        throw new Error('Use finite voltage and discharge-positive current in the normalized samples.');
      }
      if (index === 0) continue;
      const previous = samples[index - 1];
      const gap = sample.seconds - previous.seconds;
      if (gap <= 0) throw new Error('Sample times must be strictly increasing without duplicates.');
      if (gap > maxGapSeconds) throw new Error('A sample gap exceeds the procedure limit of ' + maxGapSeconds + ' seconds.');
      ampSeconds += (sample.amps + previous.amps) * gap / 2;
      wattSeconds += (sample.amps * sample.volts + previous.amps * previous.volts) * gap / 2;
    }
    const capacityAh = ampSeconds / 3600;
    const energyKwh = wattSeconds / 3600000;
    if (!Number.isFinite(capacityAh) || !Number.isFinite(energyKwh) || capacityAh <= 0 || energyKwh <= 0) {
      throw new Error('The trace must contain finite positive discharge capacity and energy.');
    }
    return { capacityAh, energyKwh, testDurationSeconds: samples.at(-1).seconds, sampleCount: samples.length };
  }

  function conditionsMatch(test, reference) {
    return test.method === reference.method &&
      test.temperatureC >= reference.temperatureMinC && test.temperatureC <= reference.temperatureMaxC &&
      Math.abs(test.cRate - reference.cRate) <= reference.cRateTolerance &&
      test.minVoltageV === reference.minVoltageV && test.maxVoltageV === reference.maxVoltageV &&
      Math.abs(test.startVoltageV - reference.maxVoltageV) <= reference.windowToleranceV &&
      Math.abs(test.endVoltageV - reference.minVoltageV) <= reference.windowToleranceV &&
      test.maxGapSeconds <= reference.maxGapSeconds &&
      test.peakCurrentA <= reference.capacityAh * (reference.cRate + reference.cRateTolerance) + 1e-8 &&
      test.meanCurrentA >= reference.capacityAh * (reference.cRate - reference.cRateTolerance) - 1e-8;
  }

  function compareApplication(energy, power, application, powerId) {
    const continuous = power ? Math.min(power.batteryContinuousDcKw * power.efficiency,
      power.bmsContinuousDcKw * power.efficiency, power.thermalContinuousDcKw * power.efficiency, power.inverterContinuousAcKw) : null;
    const peak = power ? Math.min(power.batteryPeakDcKw * power.efficiency, power.bmsPeakDcKw * power.efficiency,
      power.thermalPeakDcKw * power.efficiency, power.inverterPeakAcKw) : null;
    const duration = power ? Math.min(power.batteryPeakSeconds, power.bmsPeakSeconds, power.thermalPeakSeconds, power.inverterPeakSeconds) : null;
    const suppliesContinuousLoad = continuous === null ? null : continuous >= application.continuousAcKw;
    const suppliesPeakLoad = peak === null ? null : peak >= application.peakAcKw;
    const suppliesPeakDuration = duration === null ? null : duration >= application.peakSeconds;
    const fit = {
      application_id: application.id, name: application.name, requirements: application,
      energy: energy === null ? 'UNKNOWN' : energy >= application.usableAcKwh ? 'PASS' : 'FAIL',
      continuous_power: state(suppliesContinuousLoad), peak_power: state(suppliesPeakLoad), peak_duration: state(suppliesPeakDuration),
      voltage: state(power && power.dcVoltageMinV <= application.dcVoltageMinV && power.dcVoltageMaxV >= application.dcVoltageMaxV),
      temperature: state(power && power.temperatureMinC <= application.temperatureMinC && power.temperatureMaxC >= application.temperatureMaxC),
      bms_inverter: state(!power || power.compatibility === 'unknown' ? null : power.compatibility === 'confirmed'),
      duty_and_recharge: state(power && power.dutyCycle >= application.dutyCycle && power.rechargeHours <= application.rechargeHours),
      continuous_power_ac_kw: continuous, peak_power_ac_kw: peak, peak_duration_seconds: duration, reference: powerId
    };
    const checks = [fit.energy, fit.continuous_power, fit.peak_power, fit.peak_duration, fit.voltage, fit.temperature, fit.bms_inverter, fit.duty_and_recharge];
    fit.outcome = checks.includes('FAIL') ? 'FAIL' : checks.includes('UNKNOWN') ? 'UNKNOWN' : 'PASS';
    fit.illustrative_runtime_hours = fit.outcome === 'PASS' && application.loadProfile === 'constant' ? energy / application.continuousAcKw : null;
    return fit;
  }

  function state(value) {
    return value === null ? 'UNKNOWN' : value ? 'PASS' : 'FAIL';
  }

  function valuation(doc, now, maxAgeDays) {
    if (!doc) return null;
    const { quotes, currency, tax_basis } = doc.data;
    const cents = key => Math.round(quotes[key].amount * 100);
    const required = ['resale'].concat(costKeys);
    const missing = required.filter(key => !quotes[key]);
    const expired = Object.keys(quotes).filter(key => (Date.parse(now.slice(0, 10)) - Date.parse(quotes[key].quote_date)) / day > maxAgeDays);
    const complete = missing.length === 0 && required.every(key => !expired.includes(key));
    const costs = costKeys.filter(key => quotes[key]).reduce((sum, key) => sum + cents(key), 0);
    return {
      currency, tax_basis, reference: doc.id, quotes, missing, expired,
      maximum_acquisition_price: complete ? (cents('resale') - costs) / 100 : null,
      net_reuse_before_acquisition_and_contribution: complete ? (cents('resale') - costs + cents('contribution')) / 100 : null,
      net_recycling_alternative: expired.includes('recycling') ? null : quotes.recycling?.amount ?? null
    };
  }

  function inspectIdentity(asset, labels, confirmation) {
    const variants = field => new Set([asset[field], ...labels.map(label => label.data.fields[field])].filter(Boolean));
    const disputes = identityFields.filter(field => variants(field).size > 1);
    const reviewedIntake = confirmation?.data.recorded_intake_fields;
    const intakeMatches = !reviewedIntake || identityFields.every(field => (asset[field] ?? null) === reviewedIntake[field]);
    const covered = confirmation && intakeMatches && labels.every(label => confirmation.data.considered_labels.includes(label.id));
    if (covered) return { status: 'CONFIRMED', data: confirmation.data.fields, disputes: [], reference: confirmation.id };
    return { status: disputes.length ? 'CONFLICTING' : 'POSSIBLE_MATCH', data: null, disputes, reference: null };
  }

  function assess({ asset, evidence, rule, children = [], now, assessmentId = null }) {
    const timestamp = new Date(now).toISOString();
    const reference = rule?.references[asset.level] || null;
    const missing = [];
    const reasons = [];
    let conflicting = false;
    let stale = false;
    const current = evidence.filter(doc => doc.current);
    const labels = current.filter(doc => doc.kind === 'label');
    const reason = (code, text, refs = []) => reasons.push({ code, text, evidence_ids: refs, rule_id: rule?.version ?? null });
    const singleton = (kind, title, verifyAge = false, mandatory = true) => {
      const matches = current.filter(doc => doc.kind === kind);
      if (matches.length > 1) {
        if (mandatory) conflicting = true;
        reason('CONFLICTING_' + kind.toUpperCase(), 'Resolve the competing ' + title + ' records. Open each source to compare.', matches.map(doc => doc.id));
        if (mandatory) missing.push('Resolve ' + title + ' versions');
        return null;
      }
      const doc = matches[0];
      if (!doc) return null;
      if (verifyAge && rule && Date.parse(now) - Date.parse(doc.observed_at) > rule.maxAgeDays[kind] * day) {
        if (mandatory) stale = true;
        reason('STALE_' + kind.toUpperCase(), title + ' is older than the procedure allows.', [doc.id]);
        if (mandatory) missing.push('Refresh ' + title);
        return null;
      }
      return doc;
    };

    const confirmation = singleton('identity', 'identity review');
    const identity = inspectIdentity(asset, labels, confirmation);
    if (identity.status !== 'CONFIRMED') missing.push('Confirm manufacturer, model, serial and chemistry against original evidence');
    if (identity.disputes.length) {
      conflicting = true;
      reason('IDENTITY_CONFLICT', 'Source values disagree on ' + identity.disputes.join(', ') + '.', labels.map(label => label.id));
    }
    const supported = !!(reference && identity.data && identity.data.manufacturer === rule.manufacturer &&
      identity.data.model === rule.model && identity.data.chemistry === rule.chemistry);
    if (identity.data && !supported) reason('OUTSIDE_PROCEDURE', 'The confirmed model, chemistry or measurement level is outside the configured procedure.', [confirmation.id]);
    if (!asset.provenance || !asset.authorization_ref) missing.push('Record provenance and owner authorization');
    if (!rule) missing.push('Activate an engineer-reviewed procedure');

    const safety = singleton('safety', 'safety review', true);
    const discharge = singleton('discharge', 'discharge trace', true);
    const power = asset.level === 'pack' ? singleton('power', 'power and integration review', true) : null;
    const commercial = singleton('valuation', 'commercial worksheet', true, false);
    if (!safety) missing.push('Review damage, exposure and service history under the site procedure');
    if (!discharge) missing.push('Import a reviewed comparable discharge trace');
    if (asset.level === 'pack' && !power) missing.push('Record battery, BMS, inverter and thermal capability');
    const safetyIncomplete = safety?.data.status !== 'clear';
    if (safety && safetyIncomplete) missing.push('Resolve the documented safety findings');

    const childHold = children.some(child => child.safety_hold_status === 'ACTIVE');
    const held = !!asset.hold || childHold;
    if (asset.hold) reason('ACTIVE_HOLD', asset.hold.reason, asset.hold.evidence_id ? [asset.hold.evidence_id] : []);
    if (childHold) reason('MODULE_HOLD', 'A linked module has an active safety hold.');
    const multiModule = asset.level === 'pack' && asset.expected_modules > 0;
    const configuration = multiModule ? singleton('configuration', 'module configuration review', true) : null;
    const modulesPending = multiModule && (children.length !== asset.expected_modules ||
      children.some(child => child.evidence_status !== 'COMPLETE' || child.safety_hold_status !== 'CLEAR'));
    const modulesPass = !multiModule || (!modulesPending && configuration?.data.compatible === true &&
      children.every(child => child.component_outcome === 'PASS') &&
      children.every(child => configuration.data.module_ids.includes(child.asset_id)));
    if (multiModule && (modulesPending || !configuration)) missing.push('Review evidence for every declared module and the pack configuration');
    if (multiModule && !modulesPass) reason('MODULE_NOT_QUALIFIED', 'At least one declared module or the assembly review has an unresolved or failed check.', configuration ? [configuration.id] : []);

    const comparable = !!(supported && discharge && conditionsMatch(discharge.data, reference));
    const capacity = comparable ? discharge.data.capacityAh / reference.capacityAh * 100 : null;
    if (discharge && !comparable) {
      reason('CAPACITY_METHOD_MISMATCH', 'A comparable capacity result requires a confirmed model and matching method, temperature, rate, sample gaps and voltage window.', [discharge.id]);
      missing.push('Resolve the discharge method or reference mismatch');
    }
    if (capacity !== null && capacity > reference.maximumRetentionPct) {
      reason('CAPACITY_OUTLIER', 'Measured retention exceeds the range reviewed for this procedure. Check the trace and reference.', [discharge.id]);
      missing.push('Resolve the capacity outlier');
    }
    const acceptableCapacity = capacity !== null && capacity + 1e-9 >= reference.minimumRetentionPct && capacity <= reference.maximumRetentionPct + 1e-9;
    const measured = discharge?.data.energyKwh ?? null;
    const powered = power?.data ?? null;
    const factors = (powered && rule && asset.level === 'pack') ? {
      additional_operating_window_fraction: rule.application.additionalWindowFraction,
      dc_to_ac_efficiency: powered.efficiency,
      available_fraction_after_reserve: rule.application.availableFraction,
      window_basis: rule.application.windowBasis
    } : null;
    const usable = measured !== null && factors
      ? measured * factors.additional_operating_window_fraction * factors.dc_to_ac_efficiency * factors.available_fraction_after_reserve : null;
    const fit = rule && asset.level === 'pack' ? compareApplication(usable, powered, rule.application, power?.id ?? null) : null;
    const financial = valuation(commercial, timestamp, rule?.maxAgeDays.valuation ?? 0);
    const financiallyUnattractive = financial?.maximum_acquisition_price != null &&
      (financial.maximum_acquisition_price < 0 ||
        (financial.net_recycling_alternative !== null && financial.net_recycling_alternative >= financial.net_reuse_before_acquisition_and_contribution));
    const evidenceStatus = conflicting ? 'CONFLICTING' : stale ? 'STALE' : missing.length ? 'INCOMPLETE' : 'COMPLETE';
    let recommendation;
    let owner;
    let next;
    if (held) {
      recommendation = 'HOLD_FOR_REVIEW';
      owner = 'Approver';
      next = 'Review the documented hold and supporting clearance evidence';
    } else if (!supported || conflicting || !asset.provenance || !asset.authorization_ref) {
      recommendation = 'NEEDS_EVIDENCE';
      owner = identity.status === 'POSSIBLE_MATCH' && !labels.length ? 'Intake operator' : 'Test engineer';
      next = 'Resolve the identity, source and procedure requirements';
    } else if (evidenceStatus !== 'COMPLETE' || safetyIncomplete || fit?.outcome === 'UNKNOWN') {
      recommendation = 'TEST_PENDING';
      owner = 'Test engineer';
      next = 'Complete the pending procedure evidence';
    } else if (!acceptableCapacity || !modulesPass || fit?.outcome === 'FAIL' || asset.level !== 'pack') {
      recommendation = 'REFURBISHMENT_REVIEW';
      owner = 'Test engineer';
      next = 'Review the measured limitations and record the justified referral';
      if (!acceptableCapacity) reason('CAPACITY_LIMIT', 'Capacity retention is below this model and measurement level’s procedure criterion.', [discharge.id]);
      if (fit?.outcome === 'FAIL') reason('APPLICATION_LIMIT', 'At least one energy, power or integration requirement failed.', [discharge.id, power.id]);
    } else if (financiallyUnattractive) {
      recommendation = 'RECYCLING_REVIEW';
      owner = 'Approver';
      next = 'Review the documented recycling alternative and commercial basis';
      reason('COMMERCIAL_LIMIT', 'The commercial comparison favors recycling review while technical fit is retained.', [commercial.id]);
    } else {
      recommendation = 'SECOND_LIFE_CANDIDATE';
      owner = 'Approver';
      next = 'Review the current evidence snapshot and record the scoped decision';
      reason('APPLICATION_FIT', 'The current evidence meets the configured stationary application checks.', [safety.id, discharge.id, power.id]);
    }

    const testTasks = supported && !held ? [
      safetyIncomplete ? { id: 'safety-review', action: 'Complete the approved safety review' } : null,
      !comparable ? { id: 'discharge-trace', action: 'Supply a comparable discharge record', method: reference.method, conditions: reference } : null,
      asset.level === 'pack' && (!power || fit?.outcome === 'UNKNOWN') ?
        { id: 'system-capability', action: 'Verify power, duration and integration against the application requirements' } : null,
      multiModule && (modulesPending || !configuration) ?
        { id: 'module-evidence', action: 'Review each declared module and the configuration' } : null
    ].filter(Boolean).map(task => ({ ...task, owner: 'Test engineer', rule_version: rule.version })) : [];

    return {
      asset_id: asset.id, assessment_id: assessmentId, assessment_timestamp: timestamp,
      identity_status: identity.status, supported_model: supported ? rule.model : null, confirmed_identity: identity.data,
      workflow_status: 'ASSESSMENT_PREVIEW', safety_hold_status: held ? 'ACTIVE' : safetyIncomplete ? 'UNRESOLVED' : 'CLEAR',
      evidence_status: evidenceStatus, recommendation_code: recommendation, reasons,
      capacity_retention: metric(capacity, '%', 'Measured discharge Ah ÷ comparable reference Ah × 100', discharge?.id ?? null,
        capacity === null ? 'A verified trace and comparable reference are required.' : null),
      reference_capacity: supported ? { value: reference.capacityAh, units: 'Ah', acceptance_min_pct: reference.minimumRetentionPct,
        reference: rule.source, conditions: reference } : null,
      measured_capacity: metric(discharge?.data.capacityAh ?? null, 'Ah', 'Trapezoidal integral of current divided by 3,600', discharge?.id ?? null,
        discharge ? null : 'No current validated discharge trace.'),
      measured_energy: metric(measured, 'kWh DC', 'Trapezoidal integral of voltage × current divided by 3,600,000', discharge?.id ?? null,
        measured === null ? 'No current validated discharge trace.' : null),
      usable_energy: metric(usable, 'kWh AC', 'Measured DC energy × additional window × conversion efficiency × available fraction', power?.id ?? null,
        usable === null ? 'Discharge evidence, conversion efficiency and operating assumptions are required.' : null),
      calculation_assumptions: factors,
      continuous_power: metric(fit?.continuous_power_ac_kw ?? null, 'kW AC', 'Minimum of AC-equivalent battery, BMS, thermal and inverter limits', power?.id ?? null,
        power ? null : 'Continuous capability has not been established.'),
      peak_power: metric(fit?.peak_power_ac_kw ?? null, 'kW AC', 'Minimum of AC-equivalent battery, BMS, thermal and inverter limits', power?.id ?? null,
        power ? null : 'Peak capability has not been established.'),
      supported_peak_duration: metric(fit?.peak_duration_seconds ?? null, 's', 'Most restrictive documented peak duration', power?.id ?? null,
        power ? null : 'Peak duration has not been established.'),
      application_results: fit ? [fit] : [],
      missing_information: [...new Set(missing)], next_actions: [{ owner, action: next }], test_tasks: testTasks,
      component_outcome: asset.level !== 'module' ? null : held || (evidenceStatus === 'COMPLETE' && !acceptableCapacity) ? 'FAIL' :
        evidenceStatus === 'COMPLETE' && supported && !safetyIncomplete ? 'PASS' : 'UNKNOWN',
      module_results: children.map(child => ({
        asset_id: child.asset_id, outcome: child.component_outcome, safety: child.safety_hold_status,
        evidence: child.evidence_status, capacity_retention: child.capacity_retention.value
      })),
      conditional_valuation: financial, remaining_life: { value: null, explanation: 'Not estimated. No validated lifetime model is configured.' },
      reviewer_status: 'NOT_REVIEWED', rule_version: rule?.version ?? null, model_version: null, engine_version: version
    };
  }

  const api = Object.freeze({ version, routes, identityFields, costKeys, integrate, compareApplication, assess });
  root.LoopAssessment = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis === 'object' ? globalThis : this);
