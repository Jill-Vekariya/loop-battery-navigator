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

  function show(example) {
    buttons.forEach((button, index) => button.setAttribute('aria-pressed', String(cases[index] === example)));
    const result = LoopFixtures.assessCase(example, now);
    const download = h('button', { class: 'button quiet', type: 'button' }, 'Download assessment JSON');
    download.addEventListener('click', () => V.jsonDownload(result, example.asset.id + '.json'));
    const evidenceLink = id => h('a', { href: '#source-' + id }, 'View ' + (example.evidence.find(doc => doc.id === id)?.kind || 'evidence'));
    record.replaceChildren(
      h('div', { class: 'split' }, h('div', {}, h('p', { class: 'eyebrow' }, example.asset.id), h('h2', {}, example.name)), download),
      V.assessment(result, { evidenceLink, demo: true }),
      V.section('Fictional source records',
        h('div', { class: 'stack' }, example.evidence.map(doc => h('article', { class: 'evidence-card', id: 'source-' + doc.id },
          h('h3', {}, V.readable(doc.kind)), h('small', {}, V.date(doc.observed_at)),
          doc.kind === 'photo' ? h('img', { src: './fictional-label.png', alt: 'Fictional battery nameplate used for intake training', loading: 'lazy' }) : null,
          V.detail('View captured fields', h('pre', {}, JSON.stringify(doc.data, null, 2))))))));
  }

  show(cases[1]);
})();
