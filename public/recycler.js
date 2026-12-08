(function () {
  'use strict';

  const engine = globalThis.LoopRecyclerEngine;
  const $ = (id) => document.getElementById(id);
  if (!engine) {
    $('lot-message').textContent = 'Refresh the page to load the lot workflow.';
    return;
  }

  const lots = new Map(engine.sampleLots.map(({ id }) => [id, engine.createLot(id)]));
  let selectedLot = engine.sampleLots[0].id;
  let database = null;
  const pending = new Set();
  const intake = globalThis.LoopRecyclerImport;
  const storage = globalThis.LoopRecyclerStore;
  let savingsResult = null;
  const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });
  const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
  const stageNames = { intake: 'Intake', review: 'Review', handoff: 'Handoff', processing: 'Process', settlement: 'Settle', closed: 'Reconciled' };
  const savingsGroups = [
    ['Volume and staff time', ['lotsPerMonth', 'hourlyRate', 'adminBefore', 'adminAfter']],
    ['Avoidable repeat testing', ['repeatBeforePct', 'repeatAfterPct', 'repeatCost']],
    ['Avoidable extra pickups', ['pickupBeforePct', 'pickupAfterPct', 'pickupCost']],
    ['Operating and setup costs', ['recurringMonthly', 'setupCost']]
  ];

  function item(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function button(label, appearance, onClick) {
    const element = item('button', 'recycler-button ' + appearance, label);
    element.type = 'button';
    if (onClick) element.addEventListener('click', onClick);
    return element;
  }

  function field(prefix, key, label, options = {}) {
    const wrapper = item('div', 'recycler-field');
    const input = item(options.choices ? 'select' : 'input');
    input.id = prefix + '-' + key;
    input.name = key;
    input.required = options.required !== false;
    input.autocomplete = 'off';
    if (options.choices) {
      for (const choice of options.choices) {
        const [value, title] = Array.isArray(choice) ? choice : [choice, choice];
        const option = item('option', '', title);
        option.value = value;
        option.defaultSelected = value === options.value;
        input.append(option);
      }
    } else if (options.min !== undefined) {
      input.type = 'number';
      input.min = options.min;
      input.max = options.max;
      input.step = options.step ?? 0.01;
      input.inputMode = Number(input.step) === 1 ? 'numeric' : 'decimal';
    } else {
      input.maxLength = 120;
      input.type = 'text';
    }
    if (!options.choices) input.defaultValue = options.value ?? '';
    input.value = options.value ?? '';
    const text = item('label', '', label);
    text.htmlFor = input.id;
    wrapper.append(text, input);
    return wrapper;
  }

  function download(text, filename, type) {
    const link = item('a');
    const url = URL.createObjectURL(new Blob([text], { type }));
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function feedback(id, message = '', error = false) {
    const element = $(id);
    element.textContent = message;
    element.classList.toggle('error', error);
  }

  function lotFields(lot) {
    const stage = lot.stage;
    const f = (key, label, options) => field('lot', key, label, options);
    if (stage === 'intake') return [
      f('receivedKg', 'Received weight (kg)', { value: lot.receivedKg, min: 0.01, max: 1000000 }),
      f('intakeRef', 'Receiving record reference', { value: lot.intakeRef }),
      f('segregationRef', 'Lot-wide review reference', { value: lot.segregationRef, required: false })
    ];
    if (stage === 'review') return [
      f('reviewRef', 'Reviewer decision reference', { value: lot.sample ? 'DEMO-DISPOSITION-1042' : '' }),
      f('quoteRef', 'Recycler quote reference', { value: lot.sample ? 'DEMO-QUOTE-1042-R1' : '' }),
      f('quoteNet', 'Quoted net proceeds (₹)', { value: lot.sample ? 21600 : '', min: -100000000, max: 100000000 }),
      f('acquisitionCost', 'Planned acquisition cost (₹)', { value: lot.sample ? 12500 : '', min: 0, max: 100000000, required: false }),
      f('additionalCost', 'Planned costs outside the quote (₹)', { value: lot.sample ? 2600 : '', min: 0, max: 100000000, required: false })
    ];
    if (stage === 'handoff') return [
      f('destination', 'Destination recorded by dispatch', { value: lot.sample ? 'Demo plant recovery line' : '' }),
      f('transferRef', 'Custody transfer reference', { value: lot.sample ? 'DEMO-CUSTODY-1042' : '' }),
      f('dispatchKg', 'Dispatched weight (kg)', { value: lot.intake.receivedKg, min: 0.01, max: lot.intake.receivedKg })
    ];
    if (stage === 'processing') return [
      f('batchRef', 'Processing batch reference', { value: lot.sample ? 'DEMO-BATCH-1042' : '' }),
      f('acceptedKg', 'Accepted weight (kg)', { value: lot.sample ? Math.min(228, lot.handoff.dispatchKg) : '', min: 0.01, max: lot.handoff.dispatchKg }),
      f('outputKg', 'Reported output mass (kg)', { value: lot.sample ? Math.min(96, lot.handoff.dispatchKg) : '', min: 0, max: lot.handoff.dispatchKg })
    ];
    return [
      f('settlementRef', 'Settlement reference', { value: lot.sample ? 'DEMO-SETTLEMENT-1042' : '' }),
      f('credit', 'Gross credited amount (₹)', { value: lot.sample ? 24500 : '', min: 0, max: 100000000 }),
      f('fees', 'Settlement deductions (₹)', { value: lot.sample ? 3600 : '', min: 0, max: 100000000 }),
      f('acquisitionCost', 'Actual acquisition cost (₹)', { value: lot.sample ? 12500 : '', min: 0, max: 100000000, required: false }),
      f('additionalCost', 'Actual costs outside settlement (₹)', { value: lot.sample ? 2800 : '', min: 0, max: 100000000, required: false })
    ];
  }

  const stageCopy = {
    intake: ['Record the intake', 'Check the received weight and add the receiving and lot-wide review references.', 'Record demo intake'],
    review: ['Record the disposition', 'Capture the reviewer’s recycling decision and the quoted net amount for the lot.', 'Record simulated review'],
    handoff: ['Record the custody handoff', 'Link the approved route to a destination, dispatch weight and custody record.', 'Record demo handoff'],
    processing: ['Record what the line received and produced', 'Link the plant batch or partner report to the accepted weight and reported output mass.', 'Record demo processing'],
    settlement: ['Reconcile the settlement', 'Enter the commercial credit and deductions. Loop compares the net amount with the quoted figure on the same basis.', 'Reconcile demo settlement'],
    closed: ['Settlement reconciled', 'The variance stays visible for Finance to review against the contract and weigh records.']
  };

  function matchesStatus(lot, filter, gate) {
    switch (filter) {
      case 'intake': return lot.stage === 'intake';
      case 'exception': return lot.stage !== 'closed' && gate.code !== 'ready';
      case 'active': return lot.stage !== 'intake' && lot.stage !== 'closed' && gate.code === 'ready';
      case 'closed': return lot.stage === 'closed';
      default: return true;
    }
  }

  function renderQueue() {
    const list = $('lot-list');
    const query = $('lot-search').value.trim().toLowerCase();
    const filter = $('lot-filter').value;
    list.replaceChildren();
    let visible = 0;
    const displayLots = [...lots.values()].sort((a, b) => Number(!!a.sample) - Number(!!b.sample));
    for (const lot of displayLots) {
      const selected = lot.id === selectedLot;
      const gate = engine.reviewGate(lot);
      const details = [lot.id, lot.name, lot.supplier, lot.chemistry].join(' ').toLowerCase();
      if (!details.includes(query) || !matchesStatus(lot, filter, gate)) continue;
      visible++;
      const status = gate.code === 'ready' ? stageNames[lot.stage] : gate.label;
      const option = item('button', 'lot-option');
      option.type = 'button';
      option.setAttribute('aria-pressed', String(selected));
      option.append(item('span', 'lot-id-line', lot.id), item('strong', '', lot.name), item('small', '', lot.chemistry + ' · ' + status));
      option.addEventListener('click', () => {
        selectedLot = lot.id;
        renderLot();
        $('lot-list').querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
      });
      list.append(option);
    }
    $('lot-count').textContent = visible + ' of ' + lots.size + ' lots';
    if (!visible) list.append(item('p', 'lot-secondary', 'No lots match the current filters.'));
  }

  function renderMetrics() {
    const saved = [...lots.values()].filter(lot => !lot.sample);
    const recorded = saved.filter(lot => lot.intake);
    const closed = saved.filter(lot => lot.stage === 'closed');
    $('metric-lots').textContent = number.format(saved.length);
    $('metric-exceptions').textContent = number.format(recorded.filter(lot => lot.stage !== 'closed' && engine.reviewGate(lot).code !== 'ready').length);
    $('metric-received').textContent = number.format(recorded.reduce((total, lot) => total + lot.intake.receivedKg, 0)) + ' kg';
    $('metric-settled').textContent = closed.length ? money.format(closed.reduce((total, lot) => total + lot.settlement.actualNet, 0)) : '—';
  }

  function showSettlement(lot, panel) {
    const s = lot.settlement;
    const totals = item('dl', 'lot-totals');
    const metrics = [
      ['Quoted net', money.format(lot.review.quoteNet)],
      ['Actual net', money.format(s.actualNet)],
      ['Actual less quote', money.format(s.variance)],
      ['Dispatched', number.format(lot.handoff.dispatchKg) + ' kg'],
      ['Accepted', number.format(lot.processing.acceptedKg) + ' kg'],
      ['Dispatch weight less accepted', number.format(lot.processing.weightDifferenceKg) + ' kg']
    ];
    for (const [label, value] of metrics) {
      const metric = item('div');
      metric.append(item('dt', '', label), item('dd', '', value));
      totals.append(metric);
    }
    panel.append(totals);
    const contribution = item('div', 'lot-cost-result');
    contribution.append(item('h4', '', 'Lot contribution after additional costs'));
    if (s.actualContribution === null) {
      contribution.append(item('p', 'lot-secondary', 'Enter both actual cost figures at settlement to calculate contribution. Zero is a recorded value.'));
    } else {
      const comparison = item('dl', 'lot-totals');
      for (const [label, value] of [
        ['Quoted contribution', lot.review.quoteContribution],
        ['Actual contribution', s.actualContribution],
        ['Actual less quote', s.contributionVariance]
      ]) {
        const metric = item('div');
        metric.append(item('dt', '', label), item('dd', '', value === null ? '—' : money.format(value)));
        comparison.append(metric);
      }
      contribution.append(comparison);
    }
    panel.append(contribution);
  }

  function renderHistory(lot) {
    const history = $('lot-history-body');
    history.replaceChildren();
    if (!lot.events.length) {
      history.append(item('p', '', 'No activity recorded in this session.'));
      return;
    }
    const references = {
      intake: [lot.intake?.intakeRef, lot.intake?.segregationRef],
      review: [lot.review?.reviewRef, lot.review?.quoteRef],
      handoff: [lot.handoff?.transferRef, lot.handoff?.destination],
      processing: [lot.processing?.batchRef, lot.processing && number.format(lot.processing.outputKg) + ' kg reported output'],
      settlement: [lot.settlement?.settlementRef]
    };
    const events = item('ol');
    for (const event of lot.events) {
      const entry = item('li');
      const date = new Date(event.timestamp).toLocaleString('en-IN');
      entry.append(item('strong', '', event.summary), item('div', '', [event.actor, date, event.reference, ...(references[event.stage] || [])].filter(Boolean).join(' · ')));
      events.append(entry);
    }
    history.append(events);
  }

  async function persist(lot, previousRevision) {
    if (pending.has(lot.id)) throw new Error('Wait for this lot to finish saving.');
    pending.add(lot.id);
    try {
      await storageReady;
      if (database && !lot.sample) await storage.save(database, lot, previousRevision);
      lots.set(lot.id, lot);
    } finally {
      pending.delete(lot.id);
    }
  }

  async function saveEdit(previous, next, message) {
    if (lots.get(previous.id) !== previous) throw new Error('This lot changed. Open its current record and try again.');
    await persist(next, previous.revision);
    renderLot();
    if (next.id === selectedLot) feedback('lot-message', message);
  }

  function openAssessment(input) {
    window.dispatchEvent(new CustomEvent('loop:open-assessment', { detail: input }));
  }

  async function linkReports(lot, files) {
    if (files.length > 20) throw new Error('Choose up to 20 assessment JSON files at once.');
    let current = lot;
    const errors = [];
    for (const file of files) {
      try {
        if (file.size > 1024 * 1024) throw new Error('Use files under 1 MB.');
        const bytes = await file.arrayBuffer();
        const report = JSON.parse(new TextDecoder().decode(bytes));
        const hash = globalThis.crypto?.subtle ? await crypto.subtle.digest('SHA-256', bytes) : null;
        const sha256 = hash ? Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join('') : null;
        current = engine.linkAssessment(current, report, file.name, sha256);
      } catch (error) {
        errors.push(file.name + ' — ' + error.message);
      }
    }
    const added = current.revision - lot.revision;
    const message = added + ' assessment file' + (added === 1 ? '' : 's') + ' linked.' + (errors.length ? ' ' + errors.join(' · ') : '');
    if (added) await saveEdit(lot, current, message);
    if (errors.length && lot.id === selectedLot) feedback('lot-message', message, true);
  }

  function renderEvidence(lot, gate, panel) {
    const block = item('section', 'evidence-panel');
    block.append(item('h4', '', 'Battery evidence and lot safety'));
    block.append(item('p', 'lot-secondary', lot.assessments.length + ' of ' + lot.expectedAssets + ' expected battery records linked.'));
    if (lot.assessments.length) {
      const list = item('ul', 'evidence-list');
      lot.assessments.forEach((assessment, i) => {
        const row = item('li');
        const text = item('span');
        const route = gate.assessments[i];
        text.append(item('strong', '', assessment.input.id + ' · ' + route.title), item('small', '', assessment.filename + (assessment.checksum ? ' · SHA-256 stored' : '')));
        const open = item('button', 'quiet-button', 'Open assessment');
        open.type = 'button';
        open.addEventListener('click', () => openAssessment(assessment.input));
        row.append(text, open);
        if (lot.stage === 'review' && route.code !== 'safety_hold') {
          const remove = item('button', 'quiet-button', 'Unlink ' + assessment.input.id);
          remove.type = 'button';
          remove.addEventListener('click', async () => {
            try {
              await saveEdit(lot, engine.unlinkAssessment(lot, assessment.input.id), 'Assessment unlinked.');
            } catch (error) { feedback('lot-message', error.message, true); }
          });
          row.append(remove);
        }
        list.append(row);
      });
      block.append(list);
    }

    if (lot.stage === 'review') {
      const edit = item('details', 'recycler-details inline-lot-form');
      edit.append(item('summary', '', 'Correct intake before disposition'));
      const form = item('form', 'lot-form');
      form.append(
        field('correct', 'chemistry', 'Confirmed lot chemistry', { choices: ['Unknown', 'LFP', 'NMC'], value: lot.chemistry }),
        field('correct', 'expectedAssets', 'Battery records expected', { value: lot.expectedAssets, min: 1, max: 100, step: 1 }),
        field('correct', 'receivedKg', 'Received weight (kg)', { value: lot.intake.receivedKg, min: 0.01, max: 1000000 }),
        field('correct', 'intakeRef', 'Receiving record reference', { value: lot.intake.intakeRef }),
        field('correct', 'segregationRef', 'Lot-wide review reference', { value: lot.intake.segregationRef, required: false })
      );
      const actions = item('div', 'lot-form-actions form-wide');
      const submit = button('Save intake correction', 'outline');
      submit.type = 'submit';
      actions.append(submit);
      form.append(actions);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        try {
          await saveEdit(lot, engine.amendIntake(lot, Object.fromEntries(new FormData(form))), 'Intake correction recorded.');
        } catch (error) { feedback('lot-message', error.message, true); }
      });
      edit.append(form);
      block.append(edit);

      const upload = item('input');
      upload.type = 'file';
      upload.multiple = true;
      upload.accept = '.json,application/json';
      upload.hidden = true;
      upload.addEventListener('change', async () => {
        if (!upload.files.length) return;
        try {
          await linkReports(lot, [...upload.files]);
        } catch (error) { feedback('lot-message', error.message, true); }
        upload.value = '';
      });
      block.append(button('Link assessment JSON', 'outline', () => upload.click()), upload);
    }

    if (lot.safety) block.append(item('p', 'lot-secondary', 'Safety record · ' + lot.safety.ref));
    if (lot.safety?.status !== 'hold' && lot.stage !== 'closed') {
      const form = item('form', 'lot-form');
      const labels = lot.stage === 'review'
        ? [['', 'Choose a status'], ['cleared', 'Site review documented'], ['hold', 'Safety hold']]
        : [['hold', 'Safety hold']];
      form.append(
        field('evidence', 'status', 'Record safety decision', { choices: labels, value: labels[0][0] }),
        field('evidence', 'reference', 'Site safety record reference')
      );
      const actions = item('div', 'lot-form-actions form-wide');
      const submit = button('Record safety reference', 'outline');
      submit.type = 'submit';
      actions.append(submit);
      form.append(actions);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const data = new FormData(form);
        try {
          await saveEdit(lot, engine.recordSafety(lot, data.get('status'), data.get('reference')), 'Safety reference recorded.');
        } catch (error) { feedback('lot-message', error.message, true); }
      });
      block.append(form);
    }
    panel.append(block);
  }

  function renderLot() {
    renderQueue();
    renderMetrics();
    feedback('lot-message');
    const lot = lots.get(selectedLot);
    const stage = lot.stage;
    const gate = engine.reviewGate(lot);
    $('active-lot-id').textContent = lot.id;
    $('active-lot-title').textContent = lot.name;
    $('active-lot-meta').textContent = [lot.supplier, lot.chemistry, number.format(lot.intake?.receivedKg ?? lot.receivedKg) + ' kg'].join(' · ');
    $('lot-tag').className = 'lot-tag ' + gate.code;
    $('lot-tag').textContent = stage === 'closed' ? stageNames.closed : gate.code === 'ready' ? stageNames[stage] : gate.label;

    const trail = $('lot-stage-list');
    trail.replaceChildren();
    engine.stages.slice(0, -1).forEach((step, index) => {
      const isDone = index < engine.stages.indexOf(stage);
      const entry = item('li', isDone ? 'complete' : '', (isDone ? '✓ ' : '') + stageNames[step]);
      if (step === stage) entry.setAttribute('aria-current', 'step');
      trail.append(entry);
    });

    const panel = $('lot-panel');
    panel.replaceChildren();
    const intro = item('div', 'lot-panel-intro');
    const [title, instruction, action] = stageCopy[stage];
    const blocked = stage !== 'intake' && gate.code !== 'ready';
    intro.append(item('h3', '', blocked ? gate.label : title));
    if (!blocked) intro.append(item('p', '', instruction));
    panel.append(intro);

    if (stage === 'intake' || blocked || stage === 'review') {
      const notice = item('div', 'lot-notice ' + gate.code);
      const owner = stage === 'intake' && gate.code === 'ready' ? 'Intake operator' : gate.owner;
      notice.append(item('strong', '', 'Next owner · ' + owner), item('p', '', gate.detail));
      panel.append(notice);
    }

    if (!lot.sample && stage !== 'intake') renderEvidence(lot, gate, panel);
    if (stage === 'closed') {
      showSettlement(lot, panel);
    } else if (!blocked) {
      const form = item('form', 'lot-form');
      form.append(...lotFields(lot));
      if (stage === 'review' || stage === 'settlement') {
        form.append(item('p', 'lot-financial-note', 'Optional contribution uses both cost fields. Exclude costs already deducted from net proceeds.'));
      }
      const actions = item('div', 'lot-form-actions form-wide');
      const realLabels = { intake: 'Record intake', review: 'Record reviewed disposition', handoff: 'Record handoff', processing: 'Record processing', settlement: 'Reconcile settlement' };
      const submit = button(lot.sample ? action : realLabels[stage], 'dark');
      submit.type = 'submit';
      actions.append(submit);
      form.append(actions);
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        submit.disabled = true;
        try {
          const next = engine.advanceLot(lot, stage, Object.fromEntries(new FormData(form)));
          await saveEdit(lot, next, next.events.at(-1).summary + '.');
          if (lot.id === selectedLot) $('active-lot-title').focus({ preventScroll: true });
        } catch (error) {
          feedback('lot-message', error.message, true);
        } finally {
          submit.disabled = false;
        }
      });
      panel.append(form);
    }

    const tools = item('div', 'lot-tools');
    if (lot.sample) tools.append(button('Open linked battery assessment', 'outline', () => {
      $('tab-assessment').click();
      document.querySelector('[data-sample="' + lot.sample + '"]').click();
    }));
    tools.append(button('Export lot record', 'outline', () => exportLot(lot)));
    if (lot.sample && stage !== 'intake') {
      tools.append(button('Reset sample lot', 'outline', () => {
        lots.set(lot.id, engine.createLot(lot.id));
        renderLot();
        $('active-lot-title').focus({ preventScroll: true });
        feedback('lot-message', 'Sample lot reset.');
      }));
    }
    panel.append(tools);
    renderHistory(lot);
  }

  function savingsMetric(label, value) {
    const metric = item('div');
    metric.append(item('dt', '', label), item('dd', '', value));
    return metric;
  }

  function readSavingsValues() {
    return Object.fromEntries(new FormData($('savings-form')));
  }

  function renderSavings() {
    const includeTime = $('savings-include-time').checked;
    savingsResult = engine.calculateSavings(readSavingsValues(), includeTime);
    const { invalid, totals } = savingsResult;
    const current = $('savings-net');
    const bars = $('savings-bars');
    const details = $('savings-details');
    bars.replaceChildren();
    details.replaceChildren();
    current.textContent = totals ? money.format(totals.yearOneNet) : '—';
    current.classList.toggle('negative', !!totals && totals.yearOneNet < 0);
    $('savings-summary-label').textContent = includeTime ? 'Includes the value of staff time · illustrative' : 'Direct costs only · illustrative';
    $('export-savings').disabled = !totals;
    for (const field of Object.keys(engine.savingsFields)) {
      $('saving-' + field).setAttribute('aria-invalid', String(invalid.includes(field)));
    }
    if (!totals) {
      feedback('savings-message', 'Enter a valid value in each highlighted field. Rates must be 0–100 and monthly lots must be a positive whole number.', true);
      return;
    }

    feedback('savings-message');
    const categories = [
      ...(includeTime ? [['Staff time', totals.staffValue]] : []),
      ['Repeat tests avoided', totals.repeatValue],
      ['Extra pickups avoided', totals.pickupValue]
    ];
    const largest = Math.max(1, ...categories.map(([, value]) => Math.abs(value)));
    for (const [label, value] of categories) {
      const row = item('div', 'savings-bar');
      const track = item('div', 'savings-bar-track');
      track.setAttribute('aria-hidden', 'true');
      const fill = item('i', value < 0 ? 'loss' : '');
      fill.style.width = 100 * Math.abs(value) / largest + '%';
      track.append(fill);
      row.append(item('span', '', label), item('strong', '', money.format(value)), track);
      bars.append(row);
    }
    details.append(
      savingsMetric('Gross operating value / year', money.format(totals.grossValue)),
      savingsMetric('Recurring + setup / year one', money.format(totals.firstYearCost)),
      savingsMetric('Direct-cost net / year one', money.format(totals.directYearOneNet)),
      savingsMetric('Steady-state net / year', money.format(totals.steadyNet)),
      savingsMetric('Payback after setup', totals.paybackMonths === null ? 'No payback' : number.format(totals.paybackMonths) + ' months'),
      savingsMetric('Year-one break-even volume', totals.breakEvenLots === null ? 'Not reached' : number.format(totals.breakEvenLots) + ' lots/month')
    );
  }

  function setSavingsPreset(preset) {
    const values = preset === 'base' ? engine.baseSavings : engine.conservativeSavings;
    for (const [key, value] of Object.entries(values)) $('saving-' + key).value = value;
    document.querySelectorAll('[data-savings-preset]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.savingsPreset === preset));
    });
    renderSavings();
  }

  for (const [title, names] of savingsGroups) {
    const group = item('fieldset', 'savings-group');
    group.append(item('legend', '', title));
    const fields = item('div', 'recycler-form-grid');
    for (const key of names) {
      const spec = engine.savingsFields[key];
      fields.append(field('saving', key, spec.label, spec));
    }
    group.append(fields);
    $('savings-fields').append(group);
  }

  $('savings-form').addEventListener('input', (event) => {
    if (event.target.id !== 'savings-include-time') {
      document.querySelectorAll('[data-savings-preset]').forEach((button) => button.setAttribute('aria-pressed', 'false'));
    }
    renderSavings();
  });
  $('savings-form').addEventListener('submit', (event) => event.preventDefault());
  document.querySelectorAll('[data-savings-preset]').forEach((button) => {
    button.addEventListener('click', () => setSavingsPreset(button.dataset.savingsPreset));
  });
  $('export-savings').addEventListener('click', () => {
    if (!savingsResult?.totals) return;
    const { values, totals, includeTime } = savingsResult;
    const rows = [
      ['Scenario', 'Illustrative and unverified'],
      ['Currency', 'INR'],
      ['Staff time included', includeTime ? 'Yes' : 'No'],
      ...Object.entries(values),
      ...Object.entries(totals).map(([key, value]) => [key, value ?? 'Unavailable'])
    ];
    const csv = [['Item', 'Value'], ...rows].map((row) => row.map((cell) => '"' + String(cell).replaceAll('"', '""') + '"').join(',')).join('\r\n');
    download(csv + '\r\n', 'Loop_Savings_Scenario.csv', 'text/csv;charset=utf-8');
    feedback('savings-message', 'Scenario exported.');
  });
  function exportLot(lot) {
    const gate = engine.reviewGate(lot);
    const record = {
      demonstration: !!lot.sample,
      scope: 'Local pilot record',
      version: engine.version,
      openReview: gate.code,
      technicalAssessments: gate.assessments.map(result => ({ code: result.code, ruleVersion: result.version })),
      exportedAt: new Date().toISOString(),
      lot
    };
    download(JSON.stringify(record, null, 2) + '\n', 'Loop_' + lot.id + '_Record.json', 'application/json');
    feedback('lot-message', 'Lot record exported.');
  }

  function openNewLot() {
    $('new-lot-form').reset();
    feedback('new-lot-error');
    $('new-lot-dialog').showModal();
    $('new-id').focus();
  }

  $('new-lot-fields').append(
    field('new', 'id', 'Lot ID'),
    field('new', 'name', 'Lot name'),
    field('new', 'supplier', 'Supplier reference'),
    field('new', 'chemistry', 'Lot chemistry', { choices: ['Unknown', 'LFP', 'NMC'], value: 'Unknown' }),
    field('new', 'receivedKg', 'Received weight (kg)', { min: 0.01, max: 1000000 }),
    field('new', 'expectedAssets', 'Battery records expected', { min: 1, max: 100, step: 1, value: 1 }),
    field('new', 'intakeRef', 'Receiving record reference'),
    field('new', 'segregationRef', 'Lot-wide review reference', { required: false })
  );
  $('new-lot').addEventListener('click', openNewLot);
  $('close-lot-dialog').addEventListener('click', () => $('new-lot-dialog').close());
  $('new-lot-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = event.submitter;
    if (submit) submit.disabled = true;
    try {
      const formData = Object.fromEntries(new FormData(event.currentTarget));
      await storageReady;
      const lot = engine.newLot(formData);
      if (lots.has(lot.id)) throw new Error('Lot ' + lot.id + ' already exists.');
      await persist(lot, null);
      selectedLot = lot.id;
      $('lot-search').value = '';
      $('lot-filter').value = 'all';
      $('new-lot-dialog').close();
      renderLot();
      $('active-lot-title').focus({ preventScroll: true });
      feedback('lot-message', 'Lot created and ready for intake.');
    } catch (error) { feedback('new-lot-error', error.message, true); }
    finally { if (submit) submit.disabled = false; }
  });

  $('import-lots').addEventListener('click', () => $('lot-csv-file').click());
  $('lot-csv-file').addEventListener('change', async (event) => {
    const input = event.target;
    const file = input.files[0];
    if (!file) return;
    input.value = '';
    $('import-lots').disabled = true;
    const rows = $('intake-result-list');
    rows.replaceChildren();
    let success = 0;
    let firstLot = null;
    try {
      await storageReady;
      if (file.size > 512 * 1024) throw new Error('Use a CSV smaller than 512 KB.');
      const records = intake.parseIntakeCsv(await file.text());
      for (const record of records) {
        try {
          if (record.error) throw new Error(record.error);
          const lot = engine.newLot(record.values);
          if (lots.has(lot.id)) throw new Error('Lot ' + lot.id + ' already exists.');
          await persist(lot, null);
          firstLot ??= lot.id;
          success++;
          rows.append(item('li', '', 'Row ' + record.row + ' · ' + lot.id + ' imported for intake.'));
        } catch (error) {
          rows.append(item('li', 'error', 'Row ' + record.row + ' · ' + error.message));
        }
      }
    } catch (error) {
      rows.append(item('li', 'error', error.message));
    } finally {
      if (firstLot) {
        selectedLot = firstLot;
        $('lot-search').value = '';
        $('lot-filter').value = 'all';
      }
      const issues = rows.children.length - success;
      $('intake-result-title').textContent = 'Import result · ' + success + ' added, ' + issues + (issues === 1 ? ' issue' : ' issues');
      $('intake-results').hidden = false;
      $('intake-results').open = true;
      $('import-lots').disabled = false;
      renderLot();
    }
  });

  $('download-lot-template').addEventListener('click', () => {
    const example = 'PILOT-001,Fleet battery returns,PARTNER-A,LFP,240,2,WEIGH-001,' + String.fromCharCode(13, 10);
    download(intake.template + example, 'Loop_Lot_Intake_Template.csv', 'text/csv;charset=utf-8');
  });
  $('export-lot-register').addEventListener('click', () => {
    const rows = [['lot_id', 'name', 'supplier', 'chemistry', 'stage', 'review_status', 'received_kg', 'dispatched_kg', 'accepted_kg', 'reported_output_kg', 'quote_net_inr', 'settled_net_inr', 'actual_contribution_inr']];
    for (const lot of lots.values()) {
      if (lot.sample) continue;
      rows.push([lot.id, lot.name, lot.supplier, lot.chemistry, lot.stage, engine.reviewGate(lot).label,
        lot.intake?.receivedKg ?? null, lot.handoff?.dispatchKg, lot.processing?.acceptedKg, lot.processing?.outputKg,
        lot.review?.quoteNet, lot.settlement?.actualNet, lot.settlement?.actualContribution]);
    }
    if (rows.length === 1) {
      feedback('lot-message', 'Create a pilot lot to export your register.');
      return;
    }
    download(intake.csv(rows), 'Loop_Pilot_Lot_Register.csv', 'text/csv;charset=utf-8');
    feedback('lot-message', 'Pilot lot register exported.');
  });
  $('lot-search').addEventListener('input', renderQueue);
  $('lot-filter').addEventListener('change', renderQueue);

  const storageReady = (async () => {
    try {
      const opened = await storage.open();
      const saved = await storage.load(opened);
      for (const lot of saved) {
        if (!lots.has(lot.id) && !lot.sample && Array.isArray(lot.assessments) && engine.stages.includes(lot.stage)) {
          lots.set(lot.id, lot);
        }
      }
      if (saved.length) selectedLot = saved.find(lot => lots.has(lot.id))?.id ?? selectedLot;
      database = opened;
      $('workspace-storage-status').textContent = 'Pilot lots save in this browser.';
    } catch (error) {
      $('workspace-storage-status').textContent = error.message + ' This session still works. Export records before closing it.';
    }
    renderLot();
  })();

  setSavingsPreset('base');
  renderLot();
})();
