(function () {
  'use strict';

  const V = LoopViews;
  const { h } = V;
  const now = new Date().toISOString();
  const cases = LoopFixtures.cases(now);
  const scenarios = document.getElementById('scenarios');
  const record = document.getElementById('case');

  const buttons = cases.map(example => {
    const button = h('button', { type: 'button', class: 'scenario', 'aria-pressed': 'false' },
      h('small', {}, example.asset.id), example.name);
    button.addEventListener('click', () => show(example));
    scenarios.append(button);
    return button;
  });

  function scenarioPanel(example, result) {
    const rule = LoopFixtures.rule;
    const power = example.evidence.find(doc => doc.kind === 'power')?.data ?? null;
    const makeInput = (name, value, min, max) => {
      const input = h('input', { type: 'number', value, min, max, step: 1 });
      return [h('label', {}, name, input), input];
    };
    const [reserveLabel, reserve] = makeInput('Energy reserve (%)', 10, 0, 60);
    const [demandLabel, demand] = makeInput('Demand (% of example profile)', 100, 50, 150);
    const output = h('div', {});
    function render() {
      if (reserve.value === '' || demand.value === '' || !reserve.validity.valid || !demand.validity.valid) {
        output.replaceChildren(h('p', { role: 'status' }, 'Enter a reserve from 0 to 60 and demand from 50 to 150.'));
        return;
      }
      const resultSet = LoopScenarios.compare(result, power, rule.application, reserve.valueAsNumber, demand.valueAsNumber);
      const columns = ['Example profile','Result','Energy','Continuous','Peak','Surge','Integration'];
      const rows = resultSet.rows.map(row => h('tr', {}, [row.name,row.status,row.energy,row.continuous,row.peak,row.surge,row.integration]
        .map((value, index) => index === 0 ? h('th', { scope: 'row' }, value) : h('td', {}, value ?? '—'))));
      output.replaceChildren(h('p', { role: 'status' }, resultSet.usable === null ?
        'Comparison unavailable. Resolve the required evidence, module checks and safety status first.' :
        'Illustrative usable energy ' + V.format.format(resultSet.usable) + ' kWh AC. Passing profiles appear first, ordered by energy margin.'),
      h('div', { class: 'table-scroll', tabindex: '0', 'aria-label': 'Application scenarios' },
        h('table', {}, h('thead', {}, h('tr', {}, columns.map(name => h('th', { scope: 'col' }, name)))), h('tbody', {}, rows))));
    }
    reserve.addEventListener('input', render);
    demand.addEventListener('input', render);
    render();
    return V.section('Compare operating scenarios', h('p', { class: 'muted' },
      'Fictional demand profiles share the example voltage, temperature, duty cycle and recharge assumptions. Integration shows those checks with BMS compatibility. Changes affect this comparison only.'),
      h('div', { class: 'cards' }, reserveLabel, demandLabel), output);
  }

  function show(example) {
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(cases[index] === example)));
    const result = LoopFixtures.assessCase(example, now);
    const download = h('button', { class: 'button quiet', type: 'button' }, 'Download assessment JSON');
    download.addEventListener('click', () => V.jsonDownload(result, example.asset.id + '.json'));
    const evidenceLink = id => h('a', { href: '#source-' + id }, 'View ' + (example.evidence.find(doc => doc.id === id)?.kind || 'evidence'));
    record.replaceChildren(
      h('div', { class: 'split' }, h('div', {}, h('p', { class: 'eyebrow' }, example.asset.id), h('h2', {}, example.name)), download),
      V.assessment(result, { evidenceLink, demo: true }),
      scenarioPanel(example, result),
      V.section('Fictional source records',
        h('div', { class: 'stack' }, example.evidence.map(doc => h('article', { class: 'evidence-card', id: 'source-' + doc.id },
          h('h3', {}, V.readable(doc.kind)), h('small', {}, V.date(doc.observed_at)),
          doc.kind === 'photo' ? h('img', { src: './fictional-label.png', alt: 'Fictional battery nameplate used for intake training', loading: 'lazy' }) : null,
          V.detail('View captured fields', h('pre', {}, JSON.stringify(doc.data, null, 2))))))));
  }

  show(cases[1]);
})();
