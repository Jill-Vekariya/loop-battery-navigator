(function (root) {
  'use strict';

  const { routes } = root.LoopAssessment;
  const readable = value => String(value || '').replaceAll('_', ' ').toLowerCase().replace(/^./, char => char.toUpperCase());
  const format = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  const date = value => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : 'Unrecorded';
  const money = (value, currency) => value == null ? 'Unvalued' : new Intl.NumberFormat('en-IN', { currency, style: 'currency', maximumFractionDigits: 2 }).format(value);
  const textValue = value => value == null || value === '' ? 'Unrecorded' : String(value);
  function h(tag, attributes = {}, ...children) {
    const element = document.createElement(tag);
    for (const [attribute, value] of Object.entries(attributes)) {
      if (value != null && value !== false) element.setAttribute(attribute, value === true ? '' : String(value));
    }
    for (const child of children.flat()) {
      if (child != null && child !== false) element.append(child instanceof Node ? child : String(child));
    }
    return element;
  }

  function tag(label, tone = 'neutral') {
    return h('span', { class: 'tag', 'data-tone': tone }, label);
  }

  function routeTone(route) {
    if (route === 'HOLD_FOR_REVIEW') return 'danger';
    if (route === 'SECOND_LIFE_CANDIDATE') return 'good';
    if (route === 'RECYCLING_REVIEW') return 'info';
    return 'warning';
  }

  function definitions(values) {
    return h('dl', { class: 'definitions' }, values.map(([name, value]) => h('div', {},
      h('dt', {}, name), h('dd', {}, value))));
  }

  function section(title, ...content) {
    return h('section', { class: 'panel' }, h('h2', {}, title), content);
  }

  function detail(title, ...content) {
    return h('details', { class: 'disclosure' }, h('summary', {}, title), content);
  }

  function metricCard(label, metric) {
    return h('div', { class: 'metric' },
      h('span', {}, label), h('strong', {}, metric.value == null ? '—' : format.format(metric.value)),
      h('small', {}, metric.value == null ? metric.explanation || 'Unrecorded' : metric.units));
  }

  function testStatus(value) {
    return tag(readable(value), value === 'PASS' ? 'good' : value === 'FAIL' ? 'danger' : 'warning');
  }

  function application(result) {
    return result.application_results.map(app => {
      const r = app.requirements;
      const f = (value, unit) => value === null ? 'Unestablished' : format.format(value) + ' ' + unit;
      const rows = [
        ['Usable AC energy', f(result.usable_energy.value, 'kWh'), f(r.usableAcKwh, 'kWh'), app.energy],
        ['Continuous AC load', f(app.continuous_power_ac_kw, 'kW'), f(r.continuousAcKw, 'kW'), app.continuous_power],
        ['Peak AC load', f(app.peak_power_ac_kw, 'kW'), f(r.peakAcKw, 'kW'), app.peak_power],
        ['Peak duration', f(app.peak_duration_seconds, 's'), f(r.peakSeconds, 's'), app.peak_duration],
        ['Voltage coverage', app.voltage === 'UNKNOWN' ? 'Unestablished' : 'Review on file', r.dcVoltageMinV + '–' + r.dcVoltageMaxV + ' V DC', app.voltage],
        ['Temperature coverage', app.temperature === 'UNKNOWN' ? 'Unestablished' : 'Review on file', r.temperatureMinC + '–' + r.temperatureMaxC + ' °C', app.temperature],
        ['BMS and inverter', app.bms_inverter === 'UNKNOWN' ? 'Unestablished' : 'Review on file', 'Documented compatibility', app.bms_inverter],
        ['Duty and recharge', app.duty_and_recharge === 'UNKNOWN' ? 'Unestablished' : 'Review on file', format.format(r.dutyCycle * 100) + '% duty · ' + r.rechargeHours + ' h recharge window', app.duty_and_recharge]
      ];
      return section('Application comparison',
        h('div', { class: 'split heading-line' }, h('h3', {}, app.name), testStatus(app.outcome)),
        h('div', { class: 'table-scroll', tabindex: '0', 'aria-label': 'Application requirement comparison' },
          h('table', {}, h('thead', {}, h('tr', {}, ['Check', 'Available', 'Required', 'Result'].map(label => h('th', { scope: 'col' }, label)))),
            h('tbody', {}, rows.map(([label, value, required, status]) => h('tr', {}, h('th', { scope: 'row' }, label),
              h('td', {}, value), h('td', {}, required), h('td', {}, testStatus(status))))))),
        app.illustrative_runtime_hours === null ? h('p', { class: 'muted' }, 'Compatibility must pass before the constant-load runtime estimate is available.') :
          h('p', { class: 'callout' }, 'Estimated runtime at the modeled constant load ', h('strong', {}, format.format(app.illustrative_runtime_hours) + ' hours'),
            '. Actual runtime depends on operating conditions.'));
    });
  }

  function economics(result, link) {
    const value = result.conditional_valuation;
    if (!value) return section('Disposition economics', h('p', { class: 'muted' }, 'Add documented resale, cost and margin assumptions to value a candidate.'));
    const currency = value.currency;
    return section('Disposition economics',
      definitions([
        ['Conditional maximum acquisition price', money(value.maximum_acquisition_price, currency)],
        ['Net recycling alternative', money(value.net_recycling_alternative, currency)],
        ['Basis', currency + ' · ' + value.tax_basis.replaceAll('-', ' ')],
        ['Source', link(value.reference)]
      ]),
      value.missing.length ? h('p', {}, 'Missing assumptions include ' + value.missing.map(readable).join(', ') + '.') : null,
      value.expired.length ? h('p', {}, 'Refresh expired quotations for ' + value.expired.map(readable).join(', ') + '.') : null,
      detail('Quotations and assumptions', h('div', { class: 'quote-list' },
        Object.entries(value.quotes).map(([name, quote]) => h('div', { class: 'quote split' }, h('div', {},
          h('strong', {}, readable(name)), h('small', {}, quote.source_ref + ' · ' + quote.quote_date)),
        h('span', {}, money(quote.amount, currency))))),
      h('p', { class: 'muted' }, 'Maximum acquisition price equals resale proceeds less all listed costs and required contribution.')));
  }

  function assessment(result, { evidenceLink = id => h('a', { href: '#source-' + id }, 'Source record'), demo = false } = {}) {
    const source = id => id ? evidenceLink(id) : 'Procedure and intake record';
    const next = result.next_actions[0];
    const metrics = [result.capacity_retention, result.measured_capacity, result.measured_energy, result.usable_energy,
      result.continuous_power, result.peak_power, result.supported_peak_duration];
    const title = ['Capacity retention', 'Measured capacity', 'Measured DC energy', 'Usable AC energy', 'Continuous AC power', 'Peak AC power', 'Peak duration'];
    return h('div', { class: 'assessment' },
      h('section', { class: 'decision-banner', 'data-tone': routeTone(result.recommendation_code) },
        h('div', {}, h('div', { class: 'badge-row' }, tag(readable(result.identity_status)), tag(readable(result.evidence_status)),
          tag(readable(result.safety_hold_status === 'ACTIVE' ? 'ACTIVE_SAFETY_HOLD' : result.workflow_status), routeTone(result.recommendation_code))),
        h('h2', {}, routes[result.recommendation_code]),
        h('p', {}, demo ? 'Fictional training case. Review the evidence that determines this route.' : next.action),
        h('p', { class: 'owner' }, 'Next owner ', h('strong', {}, next.owner)))),
      h('div', { class: 'metrics', role: 'group', 'aria-label': 'Battery metrics' },
        metricCard(title[0], metrics[0]), metricCard(title[2], metrics[2]), metricCard(title[3], metrics[3]), metricCard(title[5], metrics[5])),
      h('div', { class: 'cards' },
        section('Why this route',
          result.reasons.length ? h('ul', { class: 'text-list' }, result.reasons.map(reason => h('li', {}, reason.text,
            reason.evidence_ids.length ? h('div', { class: 'source-links' }, reason.evidence_ids.map(source)) : null))) :
            h('p', { class: 'muted' }, 'The record has no confirmed evidence supporting a model-specific conclusion.')),
        section('What needs attention', result.missing_information.length ? h('ul', { class: 'text-list' },
          result.missing_information.map(item => h('li', {}, item))) : h('p', {}, 'The core procedure evidence is complete.'),
        result.test_tasks.length ? detail('Procedure tasks', h('ul', { class: 'text-list' },
          result.test_tasks.map(task => h('li', {}, task.action + ' · ' + task.owner + (task.method ? ' · ' + task.method : ''))))) : null,
        h('small', {}, 'Remaining life ', result.remaining_life.explanation))),
      application(result),
      result.module_results.length ? section('Linked modules',
        h('ul', { class: 'text-list' }, result.module_results.map(item => h('li', {}, item.asset_id + ' · ', testStatus(item.outcome || 'UNKNOWN'),
          ' · ' + (item.capacity_retention == null ? 'Retention unestablished' : format.format(item.capacity_retention) + '% retention'))))) : null,
      economics(result, source),
      detail('Calculation details and source references',
        definitions(title.map((label, index) => [label, h('span', {},
          metrics[index].method, metrics[index].value == null ? ' · unestablished' : ' · ' + format.format(metrics[index].value) + ' ' + metrics[index].units,
          metrics[index].reference ? h('span', { class: 'source-links' }, source(metrics[index].reference)) : null)])),
        result.reference_capacity ? definitions([
          ['Reference method', result.reference_capacity.reference],
          ['Documented reference', result.reference_capacity.value + ' Ah'],
          ['Applicable retention minimum', result.reference_capacity.acceptance_min_pct + '%']
        ]) : null,
        result.calculation_assumptions ? definitions(Object.entries(result.calculation_assumptions).map(([key, value]) =>
          [readable(key), typeof value === 'number' ? format.format(value) : value])) : null,
        h('small', {}, 'Procedure ' + (result.rule_version || 'unconfigured') + ' · ' + result.engine_version)));
  }

  function jsonDownload(value, filename) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2) + '\n'], { type: 'application/json' }));
    const anchor = h('a', { href: url, download: filename });
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  root.LoopViews = Object.freeze({ h, tag, readable, textValue, format, date, money, routeTone, definitions, section, detail,
    assessment, jsonDownload, routes });
})(globalThis);
