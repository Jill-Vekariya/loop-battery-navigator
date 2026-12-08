(function (root) {
  'use strict';

  var version = 'demo-rules-1.0.0';
  var release = 'Engineering approval required';
  var defaults = Object.freeze({
    id: '', model: '', chemistry: 'unknown', evidenceRef: '', testPlan: '',
    comparable: 'unknown', physical: 'unknown', history: 'unknown',
    insulation: 'unknown', bms: 'unknown', thermal: 'unknown',
    performance: 'unknown', disposition: 'assess', dispositionRef: '',
    referenceAh: null, measuredAh: null, measuredKWh: null,
    continuousKw: null, peakKw: null, loadKw: null, loadPeakKw: null,
    runtimeHours: null, inverterKw: null, inverterPeakKw: null,
    usablePct: 80, efficiencyPct: 90, reservePct: 10
  });
  var safety = [
    ['physical', 'Physical condition'], ['history', 'History review'],
    ['insulation', 'Insulation assessment'], ['bms', 'BMS assessment'],
    ['thermal', 'Thermal assessment']
  ];
  var numberLabels = {
    referenceAh: 'Reference capacity (Ah)', measuredAh: 'Measured capacity (Ah)',
    measuredKWh: 'Measured discharge energy (kWh)',
    continuousKw: 'Battery continuous power (kW DC)', peakKw: 'Battery peak power (kW DC)',
    loadKw: 'Continuous load (kW AC)', loadPeakKw: 'Peak load (kW AC)',
    runtimeHours: 'Required runtime (hours)', inverterKw: 'Inverter continuous power (kW AC)',
    inverterPeakKw: 'Inverter peak power (kW AC)', usablePct: 'Usable energy window (%)',
    efficiencyPct: 'Planning efficiency (%)', reservePct: 'Energy reserve (%)'
  };
  var applicationFields = [
    'measuredKWh', 'continuousKw', 'peakKw', 'loadKw', 'loadPeakKw',
    'runtimeHours', 'inverterKw', 'inverterPeakKw', 'usablePct', 'efficiencyPct', 'reservePct'
  ];
  var decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

  function parseNumber(value) {
    if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
      return { value: null, state: 'missing' };
    }
    if (typeof value !== 'number' && (typeof value !== 'string' || !decimal.test(value.trim()))) {
      return { value: null, state: 'invalid' };
    }
    var parsed = Number(value);
    return Number.isFinite(parsed)
      ? { value: parsed, state: 'valid' }
      : { value: null, state: 'invalid' };
  }

  function display(value) {
    return Number.isFinite(value) ? String(Number(value.toFixed(3))) : 'Unknown';
  }

  function assess(input) {
    // Defaults are an explicit UI starting point. An omitted planning factor in
    // an assessment record stays unknown instead of silently adopting that value.
    var data = Object.assign({}, defaults, { usablePct: null, efficiencyPct: null, reservePct: null });
    var errors = [];
    var coreMissing = [];
    var appMissing = [];
    var checks = [];
    var numbers = {};
    var values = {};
    var invalidInput = !input || typeof input !== 'object' || Array.isArray(input);
    if (invalidInput) {
      errors.push('The assessment input must be a structured battery record.');
    } else {
      Object.keys(defaults).forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(input, key) && input[key] !== undefined) data[key] = input[key];
      });
    }

    ['id', 'model', 'evidenceRef', 'testPlan', 'dispositionRef'].forEach(function (key) {
      if (data[key] === null) data[key] = '';
      if (typeof data[key] !== 'string') {
        errors.push(key + ' must be text.');
        data[key] = '';
      } else data[key] = data[key].trim();
    });
    var enums = {
      chemistry: ['LFP', 'NMC', 'unknown'], comparable: ['yes', 'no', 'unknown'],
      physical: ['pass', 'fail', 'unknown'], history: ['pass', 'fail', 'unknown'],
      insulation: ['pass', 'fail', 'unknown'], bms: ['pass', 'fail', 'unknown'],
      thermal: ['pass', 'fail', 'unknown'], performance: ['pass', 'fail', 'unknown'],
      disposition: ['assess', 'repair', 'recycle']
    };
    Object.keys(enums).forEach(function (key) {
      if (typeof data[key] === 'string') data[key] = data[key].trim();
      if (data[key] === '' || data[key] === null) data[key] = defaults[key];
      if (enums[key].indexOf(data[key]) < 0) {
        errors.push('Unrecognized ' + key + ' value; use one of: ' + enums[key].join(', ') + '.');
        data[key] = defaults[key];
      }
    });

    Object.keys(numberLabels).forEach(function (key) {
      var parsed = parseNumber(data[key]);
      if (parsed.state === 'valid') {
        var permitted = key === 'reservePct'
          ? parsed.value >= 0 && parsed.value < 100
          : key === 'usablePct' || key === 'efficiencyPct'
            ? parsed.value > 0 && parsed.value <= 100
            : parsed.value > 0;
        if (!permitted) parsed.state = 'invalid';
      }
      if (parsed.state === 'invalid') {
        var range = key === 'reservePct' ? 'from 0 to less than 100'
          : key === 'usablePct' || key === 'efficiencyPct' ? 'greater than 0 and no greater than 100'
            : 'greater than 0';
        errors.push(numberLabels[key] + ' must be a finite number ' + range + '.');
      }
      numbers[key] = parsed;
      values[key] = parsed.state === 'valid' ? parsed.value : null;
    });

    function has(keys) {
      return keys.every(function (key) { return numbers[key].state === 'valid'; });
    }
    function conflict(peak, continuous, label) {
      if (has([peak, continuous]) && values[peak] < values[continuous]) {
        errors.push(label + ' peak power cannot be lower than its continuous power; verify the records.');
        return true;
      }
      return false;
    }
    var batteryConflict = conflict('peakKw', 'continuousKw', 'Battery');
    var inverterConflict = conflict('inverterPeakKw', 'inverterKw', 'Inverter');
    var loadConflict = conflict('loadPeakKw', 'loadKw', 'Load');
    var overReference = has(['referenceAh', 'measuredAh']) && values.measuredAh > values.referenceAh;
    if (overReference) errors.push('Measured capacity exceeds the reference capacity. Verify the reference, units, and test conditions; the result has not been clamped.');
    if (data.comparable === 'no') errors.push('The capacity measurements are reported as non-comparable. Resolve the reference and test-condition mismatch.');

    var capacityRetentionPct = data.comparable === 'yes' && has(['referenceAh', 'measuredAh'])
      ? values.measuredAh / values.referenceAh * 100 : null;
    var usableAcKWh = has(['measuredKWh', 'usablePct', 'efficiencyPct', 'reservePct'])
      ? values.measuredKWh * values.usablePct / 100 * values.efficiencyPct / 100 * (1 - values.reservePct / 100)
      : null;
    var requiredKWh = has(['loadKw', 'runtimeHours']) ? values.loadKw * values.runtimeHours : null;
    var estimatedRuntime = usableAcKWh !== null && has(['loadKw']) ? usableAcKWh / values.loadKw : null;
    var continuousFit = has(['loadKw', 'continuousKw', 'inverterKw', 'efficiencyPct']) && !batteryConflict && !inverterConflict && !loadConflict
      ? values.loadKw <= values.continuousKw * values.efficiencyPct / 100 && values.loadKw <= values.inverterKw : null;
    var peakFit = has(['loadPeakKw', 'peakKw', 'inverterPeakKw', 'efficiencyPct']) && !batteryConflict && !inverterConflict && !loadConflict
      ? values.loadPeakKw <= values.peakKw * values.efficiencyPct / 100 && values.loadPeakKw <= values.inverterPeakKw : null;
    var energyFit = usableAcKWh !== null && requiredKWh !== null ? usableAcKWh >= requiredKWh : null;
    var metrics = {
      capacityRetentionPct: capacityRetentionPct, usableAcKWh: usableAcKWh,
      requiredKWh: requiredKWh, runtimeHours: estimatedRuntime,
      energyFit: energyFit, continuousFit: continuousFit, peakFit: peakFit
    };
    Object.keys(metrics).forEach(function (key) {
      if (typeof metrics[key] === 'number' && (!Number.isFinite(metrics[key]) || metrics[key] <= 0)) {
        errors.push('The calculated ' + key + ' is outside the supported positive numeric range; verify the input magnitudes.');
        metrics[key] = null;
      }
    });
    if (metrics.usableAcKWh === null || metrics.requiredKWh === null) metrics.energyFit = null;

    if (!data.id) coreMissing.push('Battery ID');
    if (!data.model) coreMissing.push('Battery model');
    if (data.chemistry === 'unknown') coreMissing.push('Confirmed battery chemistry');
    if (!data.evidenceRef) coreMissing.push('Traceable assessment evidence reference');
    if (!data.testPlan) coreMissing.push('Test plan and compatible measurement-window record');
    if (data.comparable === 'unknown') coreMissing.push('Capacity measurement comparability');
    ['referenceAh', 'measuredAh'].forEach(function (key) {
      if (numbers[key].state === 'missing') coreMissing.push(numberLabels[key]);
    });
    safety.forEach(function (item) {
      if (data[item[0]] === 'unknown') coreMissing.push(item[1] + ' result');
    });
    if (data.performance === 'unknown') coreMissing.push('Performance assessment result');
    if (data.disposition !== 'assess' && !data.dispositionRef) coreMissing.push('Engineering disposition reference');
    if (data.disposition === 'assess') {
      applicationFields.forEach(function (key) {
        if (numbers[key].state === 'missing') appMissing.push(numberLabels[key]);
      });
    }

    checks.push({
      label: 'Identity and traceable evidence',
      status: data.id && data.model && data.chemistry !== 'unknown' && data.evidenceRef && data.testPlan ? 'pass' : 'unknown',
      detail: data.id && data.model && data.chemistry !== 'unknown' && data.evidenceRef && data.testPlan
        ? 'Identity, evidence reference, and test plan were supplied for review.'
        : 'Confirm the battery identity, chemistry, evidence reference, and test plan.'
    });
    safety.concat([['performance', 'Performance assessment']]).forEach(function (item) {
      var status = data[item[0]];
      checks.push({
        label: item[1], status: status,
        detail: status === 'pass' ? 'Reported pass. The underlying evidence requires engineering review.'
          : status === 'fail' ? 'Reported failed assessment. Qualified review is required.'
            : 'No confirmed assessment result was supplied.'
      });
    });
    checks.push({
      label: 'Capacity measurement comparability',
      status: data.comparable === 'yes' ? 'pass' : data.comparable === 'no' ? 'review' : 'unknown',
      detail: data.comparable === 'yes'
        ? 'Compatible Ah measurements were reported; preserve their conditions in the test plan.'
        : data.comparable === 'no' ? 'The capacity measurements are not comparable.'
          : 'Confirm compatible reference and measurement conditions before calculating capacity retention.'
    });
    checks.push({
      label: 'Capacity retention', status: metrics.capacityRetentionPct === null ? 'unknown' : overReference ? 'review' : 'pass',
      detail: metrics.capacityRetentionPct === null ? 'Not calculated without valid, comparable Ah measurements.'
        : display(metrics.capacityRetentionPct) + '% = measured Ah / reference Ah × 100. This metric alone does not determine suitability.'
    });
    if (data.disposition === 'assess') {
      checks.push({ label: 'Application energy', status: metrics.energyFit === null ? 'unknown' : metrics.energyFit ? 'pass' : 'fail',
        detail: metrics.energyFit === null ? 'Supply measured energy and the application planning inputs.'
          : 'Estimated usable AC energy ' + display(metrics.usableAcKWh) + ' kWh; target ' + display(metrics.requiredKWh) + ' kWh.' });
      checks.push({ label: 'Continuous power fit', status: continuousFit === null ? 'unknown' : continuousFit ? 'pass' : 'fail',
        detail: continuousFit === null ? 'Confirm battery DC, inverter AC, and load AC continuous ratings and the planning efficiency.'
          : 'AC load ' + display(values.loadKw) + ' kW; battery DC rating × planning efficiency = ' + display(values.continuousKw * values.efficiencyPct / 100) + ' kW AC; inverter rating ' + display(values.inverterKw) + ' kW AC. Both limits must fit.' });
      checks.push({ label: 'Peak power fit', status: peakFit === null ? 'unknown' : peakFit ? 'pass' : 'fail',
        detail: peakFit === null ? 'Confirm battery DC, inverter AC, and load AC peak ratings and the planning efficiency.'
          : 'AC peak load ' + display(values.loadPeakKw) + ' kW; battery DC peak × planning efficiency = ' + display(values.peakKw * values.efficiencyPct / 100) + ' kW AC; inverter peak ' + display(values.inverterPeakKw) + ' kW AC. The same efficiency is assumed for both power checks; engineering must verify surge duration and conditions.' });
    } else {
      checks.push({ label: 'Referenced engineering disposition', status: data.dispositionRef ? 'pass' : 'unknown',
        detail: data.dispositionRef ? 'Requested ' + data.disposition + ' review; reference: ' + data.dispositionRef
          : 'A traceable engineering disposition reference is required.' });
    }
    checks.push({ label: 'Data consistency', status: errors.length ? 'review' : 'pass',
      detail: errors.length ? errors.join(' ') : 'No numeric or schema conflicts were found in the supplied fields.' });

    var failedSafety = safety.filter(function (item) { return data[item[0]] === 'fail'; });
    var result = {
      code: '', title: '', tone: 'info', nextAction: '', reasons: [],
      missing: coreMissing.concat(appMissing), metrics: metrics, checks: checks,
      release: release, version: version
    };
    function route(code, title, tone, nextAction, reasons) {
      result.code = code; result.title = title; result.tone = tone;
      result.nextAction = nextAction; result.reasons = reasons;
      return result;
    }
    if (failedSafety.length) return route('safety_hold', 'Safety hold', 'danger',
      'Keep the asset on safety hold and refer it to a qualified reviewer under the approved site procedure.',
      failedSafety.map(function (item) { return item[1] + ' has a reported failed result.'; }).concat(errors));
    if (errors.length) return route('data_review', 'Verify assessment data', 'warning',
      'Verify the flagged values, source records, and test conditions, then repeat the assessment.', errors);
    if (coreMissing.length) return route('incomplete', 'Assessment incomplete', 'info',
      'Obtain the missing identity and assessment evidence under the approved test plan, starting with: ' + coreMissing.slice(0, 3).join('; ') + '.',
      ['Required evidence is incomplete. A reuse determination cannot be made from the current record.']);
    if (data.performance === 'fail') return route('performance_review', 'Performance diagnostics required', 'warning',
      'Assign qualified diagnostic review and record a supported engineering disposition.',
      ['The reported performance assessment failed. Further qualified assessment is needed to determine an appropriate route.']);
    if (data.disposition === 'repair') return route('repair_review', 'Repair assessment requested', 'info',
      'Send the referenced proposal to qualified engineering for review of repair feasibility and the approved work procedure.',
      ['A repair assessment was explicitly requested in ' + data.dispositionRef + '.']);
    if (data.disposition === 'recycle') return route('recycle_review', 'Recycling review requested', 'info',
      'Verify the referenced disposition and authorized recycler requirements; obtain engineering approval before handoff.',
      ['A recycling review was explicitly requested in ' + data.dispositionRef + '.']);

    var fitReasons = [];
    if (appMissing.length) fitReasons.push('The application assessment is missing: ' + appMissing.join('; ') + '.');
    if (metrics.energyFit === false) fitReasons.push('Estimated usable AC energy (' + display(metrics.usableAcKWh) + ' kWh) is below the target (' + display(metrics.requiredKWh) + ' kWh).');
    if (continuousFit === false) fitReasons.push('The AC continuous load exceeds the battery continuous capability after the planning DC-to-AC efficiency conversion, or the inverter AC continuous rating.');
    if (peakFit === false) fitReasons.push('The AC peak load exceeds the battery peak capability after the planning DC-to-AC efficiency conversion, or the inverter AC peak rating.');
    if (appMissing.length || metrics.energyFit !== true || continuousFit !== true || peakFit !== true) {
      if (!fitReasons.length) fitReasons.push('The available application evidence does not establish an energy and power match.');
      return route('application_review', 'Application review required', 'warning',
        'Complete or revise the application requirements and have an engineer assess the energy, continuous-power, and peak-power match.', fitReasons);
    }
    return route('candidate', 'Second-life candidate', 'success',
      'Send the evidence and application sizing to a qualified engineer for review of second-life suitability and final system design.',
      ['All required assessment results are reported as passed and supported by supplied references.',
       'The energy estimate and power limits, using the planning DC-to-AC efficiency for battery ratings, meet this application’s reported requirements.',
       'This demo recommendation is a candidate assessment; final system design and engineering approval remain required.']);
  }

  var base = Object.assign({}, defaults, {
    id: 'DEMO-LFP-001', model: 'DEMO reference LFP battery', chemistry: 'LFP',
    evidenceRef: 'DEMO-TEST-REPORT-001',
    testPlan: 'DEMO-PLAN-001: synthetic comparable Ah tests and full reference-window energy; illustrative planning only.',
    comparable: 'yes', physical: 'pass', history: 'pass', insulation: 'pass',
    bms: 'pass', thermal: 'pass', performance: 'pass', referenceAh: 100,
    measuredAh: 80, measuredKWh: 36, continuousKw: 6, peakKw: 9,
    loadKw: 4, loadPeakKw: 6, runtimeHours: 4, inverterKw: 6, inverterPeakKw: 9
  });
  var samples = Object.freeze({
    photo: Object.freeze(Object.assign({}, defaults, {
      id: 'DEMO-PHOTO-001', model: 'Unverified battery label', evidenceRef: 'DEMO-PHOTO-ONLY-001'
    })),
    candidate: Object.freeze(Object.assign({}, base)),
    hold: Object.freeze(Object.assign({}, base, { id: 'DEMO-HOLD-001', physical: 'fail' })),
    mismatch: Object.freeze(Object.assign({}, base, {
      id: 'DEMO-MISMATCH-001', loadKw: 4, loadPeakKw: 10
    })),
    recycle: Object.freeze(Object.assign({}, base, {
      id: 'DEMO-RECYCLE-001', measuredAh: 65, measuredKWh: 29.25,
      disposition: 'recycle', dispositionRef: 'DEMO-ENGINEER-DISPOSITION-RC-001',
      loadKw: null, loadPeakKw: null, runtimeHours: null, inverterKw: null, inverterPeakKw: null
    }))
  });

  var api = Object.freeze({ assess: assess, samples: samples, defaults: defaults, version: version });
  root.LoopEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
