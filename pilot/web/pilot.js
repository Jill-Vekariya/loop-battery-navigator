'use strict';

const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 });
const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const stages = ['review', 'handoff', 'processing', 'settlement', 'closed'];
const stageLabels = { intake: 'Intake', review: 'Review', handoff: 'Custody', processing: 'Processing', settlement: 'Settlement', closed: 'Closed', reconfigured: 'Reconfigured' };
let session;
let selected;
let offset = 0;
let requestSequence = 0;
let lotSequence = 0;

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (typeof text === 'string') element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(label, fn, style = 'outline') {
  const item = node('button', label, 'button ' + style);
  item.type = 'button';
  item.addEventListener('click', fn);
  return item;
}

function link(label, href, style = '') {
  const item = node('a', label, style);
  item.href = href;
  return item;
}

function message(element, text = '', error = false) {
  element.textContent = text;
  element.classList.toggle('error', error);
}

async function api(endpoint, { input, key } = {}) {
  const headers = {};
  if (input !== undefined) {
    headers['Content-Type'] = 'application/json';
    if (key) headers['Idempotency-Key'] = key;
    if (session) headers['X-Loop-CSRF'] = session.csrf;
  }
  let response;
  try {
    response = await fetch(endpoint, { method: input === undefined ? 'GET' : 'POST', headers, body: JSON.stringify(input) });
  } catch {
    throw new Error('Connection lost. Your draft stays in this form. Retry when connected.');
  }
  const result = await response.json();
  if (response.ok) return result;
  const error = new Error(result.error || 'The pilot could not save this step.');
  error.status = response.status;
  throw error;
}

function showLogin() {
  session = null;
  selected = null;
  requestSequence++;
  lotSequence++;
  $('workspace').hidden = true;
  $('detail').replaceChildren();
  $('lot-list').replaceChildren();
  $('register-filter').reset();
  $('signout').hidden = true;
  $('site').textContent = 'Private recycler pilot';
  $('login').hidden = false;
  $('startup').hidden = true;
}

async function showWorkspace(account) {
  session = account;
  offset = 0;
  $('login').hidden = true;
  $('workspace').hidden = false;
  $('startup').hidden = true;
  $('site').textContent = account.siteName;
  $('role-name').textContent = account.roleName;
  $('site-scope').textContent = 'Synthetic pilot · ' + account.organization + ' / ' + account.site;
  $('signout').hidden = false;
  const canReceive = account.role === 'intake';
  $('new-lot').hidden = !canReceive;
  $('import-lots').hidden = !canReceive;
  $('download-template').hidden = !canReceive;
  $('export-register').hidden = !account.canExport;
  $('settlement-review').hidden = !account.canReadFinancial;
  $('detail').replaceChildren(node('h2', 'Select a lot'), node('p', 'Open a lot to review its evidence, current owner and next action.', 'secondary'));
  await loadRegister();
}

$('login-form').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const submit = form.querySelector('button');
  submit.disabled = true;
  message($('login-message'));
  try {
    const account = await api('/api/login', { input: Object.fromEntries(new FormData(form)) });
    form.reset();
    await showWorkspace(account);
  } catch (error) {
    form.elements.password.value = '';
    message(session ? $('workspace-message') : $('login-message'), error.message, true);
  } finally { submit.disabled = false; }
});

$('signout').addEventListener('click', async () => {
  $('signout').disabled = true;
  try {
    await api('/api/logout', { input: {} });
    showLogin();
  } catch (error) {
    if (error.status === 401) showLogin();
    else message($('workspace-message'), error.message, true);
  } finally { $('signout').disabled = false; }
});

async function loadRegister() {
  const sequence = ++requestSequence;
  const params = new URLSearchParams(new FormData($('register-filter')));
  params.set('offset', offset);
  const result = await api('/api/lots?' + params);
  if (sequence !== requestSequence) return;
  const count = result.total === 1 ? '1 lot' : result.total
    ? (result.offset + 1) + '–' + (result.offset + result.lots.length) + ' of ' + result.total + ' lots'
    : 'No matching lots';
  $('register-count').textContent = count;
  $('previous').hidden = offset === 0;
  $('next').hidden = offset + 50 >= result.total;
  const links = result.lots.map(lot => {
    const item = button('', () => openLot(lot.id));
    item.className = 'lot-link';
    item.setAttribute('aria-current', String(lot.id === selected));
    item.append(node('strong', lot.id + ' · ' + lot.name), node('small', lot.gate.code === 'hold' ? lot.gate.label : stageLabels[lot.stage]));
    return item;
  });
  $('lot-list').replaceChildren(...links);
}

function refreshRegister() {
  loadRegister().catch(error => message($('workspace-message'), error.message, true));
}

$('register-filter').addEventListener('submit', event => {
  event.preventDefault();
  offset = 0;
  refreshRegister();
});
$('previous').addEventListener('click', () => { offset = Math.max(offset - 50, 0); refreshRegister(); });
$('next').addEventListener('click', () => { offset += 50; refreshRegister(); });

async function openLot(id) {
  const sequence = ++lotSequence;
  try {
    const lot = await api('/api/lots/' + encodeURIComponent(id));
    if (sequence !== lotSequence || !session) return;
    selected = id;
    drawLot(lot);
    await loadRegister();
  } catch (error) {
    if (sequence === lotSequence) message($('workspace-message'), error.message, true);
  }
}

function box(title, items) {
  const section = node('section', undefined, 'record-box');
  section.append(node('h3', title));
  const list = node('dl');
  for (const [label, value] of items) list.append(node('dt', label), node('dd', value ?? 'Pending'));
  section.append(list);
  return section;
}

function kilos(value) {
  return value == null ? 'Unrecorded' : number.format(value) + ' kg';
}

function rupees(value) {
  return value == null ? 'Unrecorded' : currency.format(value);
}

const settlementLabels = { awaiting: 'Awaiting Finance', partial: 'Partial', disputed: 'Disputed', final: 'Final' };
const taxLabels = { 'excludes-tax': 'excluding tax', 'includes-tax': 'including tax',
  'excluding-tax': 'excluding tax', 'including-tax': 'including tax' };

function recordedMoney(value, unit) {
  if (value == null) return '—';
  return unit === 'INR' ? rupees(value) : (unit ? unit + ' ' : '') + number.format(value);
}

function settlementTable(rows) {
  const region = node('div', undefined, 'review-table');
  region.tabIndex = 0;
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', 'Settlement review lots');
  const table = node('table');
  const headings = table.createTHead().insertRow();
  for (const label of ['Lot', 'Status', 'Accepted', 'Open age', 'Final net', 'Quote variance', 'Contribution']) {
    const heading = node('th', label);
    heading.scope = 'col';
    headings.append(heading);
  }
  const body = table.createTBody();
  for (const lot of rows) {
    const row = body.insertRow();
    const name = node('th');
    name.scope = 'row';
    name.append(button(lot.id, () => openLot(lot.id)), node('small', lot.supplier));
    row.append(name);
    const status = row.insertCell();
    status.append(node('strong', settlementLabels[lot.status]));
    if (lot.correctionPending) status.append(node('small', 'Correction review'));
    if (lot.finalizedAt) status.append(node('small', lot.finalizedAt.slice(0, 10) + ' UTC'));
    const weight = row.insertCell();
    weight.textContent = kilos(lot.acceptedKg);
    if (lot.weightDifferenceKg) weight.append(node('small', kilos(lot.weightDifferenceKg) + ' below dispatch'));
    row.insertCell().textContent = lot.daysOpen == null ? '—' : lot.daysOpen + ' d';
    row.insertCell().textContent = recordedMoney(lot.finalNet, lot.currency);
    row.insertCell().textContent = recordedMoney(lot.variance, lot.currency);
    row.insertCell().textContent = recordedMoney(lot.contribution, lot.currency);
  }
  region.append(table);
  return region;
}

function trialEvaluationForm() {
  const details = node('details', undefined, 'history');
  details.append(node('summary', 'Evaluate a paired trial'),
    node('p', 'Choose an approved study JSON file up to 320 KB. The evaluator uses the supplied measurements and returns a report without saving the upload.', 'secondary'));
  const form = node('form', undefined, 'date-filter');
  const label = node('label', 'Paired study JSON');
  const input = node('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.required = true;
  label.append(input);
  const submit = node('button', 'Evaluate study', 'button outline');
  submit.type = 'submit';
  form.append(label, submit);
  const status = node('p', '', 'notice');
  status.setAttribute('role', 'status');
  const results = node('div');
  details.append(form, status, results);
  input.addEventListener('change', () => {
    results.replaceChildren();
    message(status);
  });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = input.disabled = true;
    results.replaceChildren();
    message(status, 'Evaluating study…');
    try {
      const file = input.files[0];
      if (!file?.size || file.size > 320 * 1024) throw new Error('Choose a paired study JSON file up to 320 KB.');
      let study;
      try { study = JSON.parse(await file.text()); }
      catch { throw new Error('The study file must contain valid JSON.'); }
      if (!details.isConnected) return;
      const result = await api('/api/trial-evaluation', { input: study });
      const states = {
        STOP_FOR_SAFETY_REVIEW: 'Stop for safety review', PAUSE_FOR_ENGINEERING_REVIEW: 'Pause for engineering review',
        MORE_EVIDENCE_REQUIRED: 'More evidence required', TARGETS_NOT_MET: 'Targets unmet',
        TARGETS_MET_FOR_SPONSOR_REVIEW: 'Targets met for sponsor review'
      };
      const pct = value => value == null ? 'Incomplete' : number.format(value) + '%';
      message(status, states[result.status], result.status.startsWith('STOP') || result.status.startsWith('PAUSE'));
      results.append(box(result.mode === 'synthetic' ? 'Fictional study results' : 'Shadow trial results', [
        ['Study', result.study], ['Matched lots', result.pairedLots],
        ['Timed / priced pairs', result.timedPairs + ' / ' + result.pricedPairs],
        ['Median active time reduction', pct(result.timeReductionPct)],
        ['Evidence completeness', pct(result.evidenceCompletenessPct)], ['Reviewer agreement', pct(result.reviewerAgreementPct)],
        ['Observed hold blocks / bypasses', result.observedHoldBlocks + ' / ' + result.observedHoldBypasses],
        ['Net direct cash after program costs', rupees(result.cashNetOfProgramCostINR)]
      ]), button('Download study results', () => {
        const url = URL.createObjectURL(new Blob([JSON.stringify(result, null, 2) + '\n'], { type: 'application/json' }));
        const download = link('', url);
        download.download = 'Loop_Paired_Trial_Result.json';
        download.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }));
    } catch (error) { message(status, error.message, true); }
    finally { submit.disabled = input.disabled = false; }
  });
  return details;
}

function showSettlementReview() {
  lotSequence++;
  selected = null;
  for (const item of $('lot-list').children) item.setAttribute('aria-current', 'false');
  const form = node('form', undefined, 'date-filter');
  for (const [key, text] of [['from', 'Received from (UTC)'], ['through', 'Received through (UTC)']]) {
    const label = node('label', text);
    const input = node('input');
    input.name = key;
    input.type = 'date';
    label.append(input);
    form.append(label);
  }
  const submit = node('button', 'Apply dates', 'button outline');
  submit.type = 'submit';
  form.append(submit);
  const status = node('p', '', 'notice');
  status.setAttribute('role', 'status');
  const results = node('div');
  $('detail').replaceChildren(node('h2', 'Settlement review'),
    node('p', 'Current positions for lots that reached settlement. Open age starts at the accepted-weight timestamp.', 'secondary'),
    form, status, results, trialEvaluationForm());

  async function load(pageOffset = 0) {
    if (submit.disabled) return;
    submit.disabled = true;
    results.replaceChildren();
    message(status, 'Loading settlement review…');
    const dates = new URLSearchParams(new FormData(form));
    const query = new URLSearchParams(dates);
    query.set('offset', pageOffset);
    try {
      const report = await api('/api/settlement-review?' + query);
      const { totals, totalLots } = report;
      message(status, totalLots ? 'Current position as of ' + report.generatedAt.slice(0, 16).replace('T', ' ') + ' UTC' : 'No matching lots have reached settlement.');
      if (!totalLots) return;
      const figures = node('div', undefined, 'record-grid');
      figures.append(box('Settlement queue', [
        ['Awaiting Finance', totals.awaiting], ['Partial', totals.partial], ['Disputed', totals.disputed],
        ['Final', totals.final], ['Pending processing corrections', totals.pendingCorrections],
        ['Finals without a same-basis quote', totals.missingComparableQuote]
      ]));
      for (const group of report.financialByBasis) {
        const basis = [group.currency, taxLabels[group.taxBasis] ?? group.taxBasis].filter(Boolean).join(' · ');
        figures.append(box(basis, [
          ['Final net · ' + group.finalLots + ' lots', recordedMoney(group.finalNet, group.currency)],
          ['Quote variance · ' + group.comparableLots + ' of ' + group.finalLots, recordedMoney(group.comparableVariance, group.currency)],
          ['Recorded contribution · ' + group.costedLots + ' of ' + group.finalLots, recordedMoney(group.recordedContribution, group.currency)]
        ]));
      }
      const controls = node('div', undefined, 'button-row');
      controls.append(link('Download filtered CSV', '/api/settlement-review.csv?' + dates, 'button outline'));
      if (report.offset) controls.append(button('Previous', () => load(Math.max(0, report.offset - report.pageSize))));
      if (report.offset + report.pageSize < totalLots) controls.append(button('Next', () => load(report.offset + report.pageSize)));
      results.append(figures, node('p', report.rows.length
        ? (report.offset + 1) + '–' + (report.offset + report.rows.length) + ' of ' + totalLots + ' lots'
        : 'No lots on this page. Apply the receiving dates to return to the first page.', 'secondary'),
      settlementTable(report.rows), controls);
    } catch (error) { message(status, error.message, true); }
    finally { submit.disabled = false; }
  }
  form.addEventListener('submit', event => { event.preventDefault(); void load(); });
  void load();
}

$('settlement-review').addEventListener('click', showSettlementReview);

function drawLot(lot) {
  const panel = $('detail');
  const header = node('div', undefined, 'detail-head');
  const names = node('div');
  names.append(node('p', lot.id + ' · Revision ' + lot.revision, 'eyebrow'), node('h2', lot.name),
    node('p', [lot.supplier, lot.chemistry, kilos(lot.receivedKg)].join(' · '), 'lot-meta'));
  header.append(names);
  if (session.canExport) header.append(link('Export lot', '/api/lots/' + lot.id + '/export', 'button outline'));
  const timeline = node('ol', undefined, 'workflow');
  timeline.setAttribute('aria-label', 'Workflow progress');
  for (const step of ['intake', 'review', 'handoff', 'processing', 'settlement']) {
    const done = step === 'intake' || stages.indexOf(step) < stages.indexOf(lot.stage);
    const part = node('li', (done ? '✓ ' : '') + stageLabels[step], done ? 'done' : '');
    if (step === lot.stage) part.setAttribute('aria-current', 'step');
    timeline.append(part);
  }
  const gate = node('div', undefined, 'gate ' + lot.gate.code);
  gate.append(node('strong', lot.next.owner + ' · ' + lot.next.label),
    node('p', lot.stage === 'closed' ? 'The finance reference and custody record are available in the activity history.' : lot.gate.detail));
  const boxes = node('div', undefined, 'record-grid');
  if (lot.lineage || lot.supersededBy) {
    const family = node('section', undefined, 'record-box');
    family.append(node('h3', 'Lot lineage'));
    for (const [heading, record, ids] of [
      ['Source lots', lot.lineage, lot.lineage?.parents],
      ['Resulting lots', lot.supersededBy, lot.supersededBy?.children]
    ]) {
      if (!record) continue;
      const actions = node('div', undefined, 'button-row');
      for (const id of ids) actions.append(button(id, () => openLot(id)));
      family.append(node('p', heading + ' · ' + record.reference), actions);
    }
    if (lot.supersededBy) family.append(node('p', 'Weights on this historical record are retained for audit.'));
    boxes.append(family);
  }
  if (lot.processingCorrection) {
    const { proposal, previous, reference, reason, requestedBy } = lot.processingCorrection;
    boxes.append(box('Pending processing correction', [
      ['Requested by', requestedBy], ['Source record', reference], ['Reason', reason],
      ['Accepted weight', kilos(previous.acceptedKg) + ' → ' + kilos(proposal.acceptedKg)],
      ['Reported output', kilos(previous.outputKg) + ' → ' + kilos(proposal.outputKg)],
      ['Recovered product', kilos(previous.massBalance?.recoveredKg) + ' → ' + kilos(proposal.massBalance?.recoveredKg)],
      ['Separate residue', kilos(previous.massBalance?.residueKg) + ' → ' + kilos(proposal.massBalance?.residueKg)]
    ]));
  }
  const receiving = box('Receiving and evidence', [
    ['Receiving record', lot.receivingReference], ['Contract', lot.intake.contractRef],
    ['Expected packs', String(lot.expected)], ['Linked reports', String(lot.reports.length)],
    ['Received weight', kilos(lot.receivedKg)], ['Site safety reference', lot.safety?.ref]
  ]);
  if (lot.intake.source && ['intake', 'audit'].includes(session.role)) {
    receiving.append(link('Original intake CSV', '/api/imports/' + lot.intake.source.batchId, 'record-link'));
  }
  boxes.append(
    receiving,
    box('Disposition and custody', [
      ['Disposition reference', lot.approval?.ref], ['Approved by', lot.approval?.by],
      ['Custody reference', lot.transfer?.transferRef], ['Destination', lot.transfer?.destination],
      ['Dispatched', kilos(lot.transfer?.dispatchKg)], ['Accepted', kilos(lot.processing?.acceptedKg)],
      ['Dispatch less accepted', kilos(lot.weightDifferenceKg)], ['Output', kilos(lot.processing?.outputKg)],
      ['Processing batch', lot.processing?.batchRef],
      ...(lot.processing?.massBalance ? [
        ['Recovered product', kilos(lot.processing.massBalance.recoveredKg)],
        ['Separate residue', kilos(lot.processing.massBalance.residueKg)],
        ['Unaccounted mass', kilos(lot.processing.massBalance.unaccountedKg)],
        ['Recovered mass / accepted mass', lot.processing.massBalance.recoveryPct + '%'],
        ['Mass-balance reference', lot.processing.massBalance.reference]
      ] : [])
    ])
  );
  if (session.canReadFinancial) {
    const finance = lot.finance;
    const lines = [
      ['Quote', lot.quote?.quoteRef], ['Quoted net', rupees(lot.quote?.quoteNet)],
      ['Settlement reference', finance?.settlementRef], ['Settlement status', finance?.status],
      ['Net settlement', rupees(finance?.actualNet)], ['Settlement variance', rupees(finance?.variance)],
      ['Actual contribution', rupees(finance?.actualContribution)]
    ];
    if (finance?.status === 'partial' || finance?.status === 'disputed') lines.push(['Open item owner', finance.owner]);
    const settlement = box('Quote and settlement', lines);
    if (finance?.note) settlement.append(node('p', finance.note, 'reconciliation-note'));
    boxes.append(settlement);
  }
  if (lot.reports.length && session.canReadEvidence) {
    const evidence = node('section', undefined, 'record-box');
    evidence.append(node('h3', 'Evidence files'));
    const files = node('ul');
    for (const report of lot.reports) {
      const row = node('li');
      row.append(link(report.assetId + ' · ' + report.filename, '/api/lots/' + lot.id + '/evidence/' + report.evidenceId));
      files.append(row);
    }
    evidence.append(files);
    boxes.append(evidence);
  }
  if (lot.navigatorLinks.length && session.canReadEvidence) {
    const linked = node('section', undefined, 'record-box');
    linked.append(node('h3', 'Signed Navigator records'));
    const links = node('ul');
    for (const entry of lot.navigatorLinks) {
      const row = node('li');
      row.append(link(entry.assetId + ' · ' + entry.decision, '/navigator?asset=' + encodeURIComponent(entry.assetId)));
      links.append(row);
    }
    linked.append(links);
    boxes.append(linked);
  }
  panel.replaceChildren(header, timeline, gate, boxes, drawActions(lot), drawHistory(lot));
}

function drawHistory(lot) {
  const history = node('details', undefined, 'history');
  history.append(node('summary', 'Activity history · ' + lot.events.length + ' records'));
  const timeline = node('ol');
  for (const event of lot.events) {
    const item = node('li');
    const at = new Date(event.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
    item.append(node('strong', event.reason), node('p', [at, event.actor, event.previousStage && stageLabels[event.previousStage] + ' to ' + stageLabels[event.stage]]
      .filter(Boolean).join(' · ')));
    const evidence = event.details?.report;
    if (evidence?.evidenceId) item.append(link('Evidence · ' + evidence.assetId, '/api/lots/' + lot.id + '/evidence/' + evidence.evidenceId));
    if (event.details?.approvalInvalidated) item.append(node('p', 'Returned approval to review · ' + event.details.approvalInvalidated));
    timeline.append(item);
  }
  history.append(timeline);
  return history;
}

const modes = {
  'correct-intake': 'Correct receiving',
  'link-evidence': 'Link assessment file',
  'link-navigator': 'Link signed Navigator record',
  'split-lot': 'Split lot',
  'merge-lots': 'Merge with another lot',
  safety: 'Record site safety decision',
  quote: 'Record quote version',
  approve: 'Record site disposition',
  handoff: 'Record custody transfer',
  processing: 'Record accepted weight',
  'request-processing-correction': 'Request processing correction',
  'review-processing-correction': 'Review processing correction',
  settlement: 'Record settlement',
  refer: 'Record engineering referral'
};

function drawActions(lot) {
  const section = node('section', undefined, 'actions');
  const choices = [];
  const beforeTransfer = lot.stage === 'review' || lot.stage === 'handoff';
  const role = session.role;
  if (role === 'intake' && beforeTransfer) choices.push('correct-intake');
  if (role === 'engineer' && beforeTransfer) choices.push('link-evidence', 'link-navigator');
  if (role === 'engineer' && lot.stage === 'review' && lot.gate.code === 'engineering') choices.push('refer');
  if (role === 'ehs' && !['closed', 'reconfigured'].includes(lot.stage) && lot.safety?.status !== 'hold') choices.push('safety');
  if (role === 'finance' && lot.stage === 'review') choices.push('quote');
  if (role === 'reviewer' && lot.stage === 'review' && lot.gate.code === 'ready' && lot.quote?.contractRef === lot.intake.contractRef) choices.push('approve');
  if (role === 'reviewer' && beforeTransfer && lot.gate.code !== 'hold' && lot.packIds.length === lot.expected) {
    if (lot.packIds.length > 1) choices.push('split-lot');
    choices.push('merge-lots');
  }
  if (role === 'dispatch' && lot.stage === 'handoff' && lot.gate.code === 'ready') choices.push('handoff');
  if (role === 'processing' && lot.stage === 'processing' && lot.gate.code === 'ready') choices.push('processing');
  if (role === 'processing' && lot.stage === 'settlement' && !lot.processingCorrection) choices.push('request-processing-correction');
  if (role === 'reviewer' && lot.processingCorrection) choices.push('review-processing-correction');
  if (role === 'finance' && lot.stage === 'settlement' && lot.gate.code === 'ready' && !lot.processingCorrection) choices.push('settlement');
  const bar = node('div', undefined, 'button-row');
  const area = node('div');
  for (const action of choices) {
    bar.append(button(modes[action], () => {
      showOperation(area, action, lot);
      area.querySelector('input, select')?.focus();
    }, 'primary'));
  }
  bar.append(button('Refresh lot', () => openLot(lot.id)));
  section.append(node('h3', 'Lot actions'), bar, area);
  return section;
}

function inputField([name, label, type = 'text', value, options, optional]) {
  const wrapper = node('div', undefined, 'field' + (type === 'textarea' || type === 'file' ? ' wide' : ''));
  const input = node(options ? 'select' : type === 'textarea' ? 'textarea' : 'input');
  input.id = 'operation-' + name;
  input.name = name;
  const caption = node('label', label);
  caption.htmlFor = input.id;
  input.required = !optional;
  if (options) {
    for (const [key, title] of options) {
      const option = node('option', title);
      option.value = key;
      input.append(option);
    }
  } else if (type !== 'textarea') {
    input.type = type;
    if (type === 'number') input.step = 'any';
    if (type === 'file') input.accept = name === 'csv' ? '.csv,text/csv' : '.json,application/json';
  }
  if (type === 'text' || type === 'textarea') input.maxLength = type === 'textarea' ? 400 : 120;
  if (value !== undefined) input.value = value;
  wrapper.append(caption, input);
  return wrapper;
}

const currentTime = () => new Date().toISOString();
const currentDate = () => currentTime().slice(0, 10);
const optional = (name, label, type = 'text', value) => [name, label, type, value, null, true];

function receivingFields(lot) {
  return [
    ...(lot ? [] : [['id', 'Lot ID'], ['name', 'Lot name'], ['supplier', 'Supplier reference']]),
    ['contractRef', 'Contract reference', 'text', lot?.intake.contractRef],
    ['chemistry', 'Confirmed or declared chemistry', 'select', lot?.chemistry ?? 'Unknown', [['Unknown', 'Unknown'], ['LFP', 'LFP'], ['NMC', 'NMC']]],
    ['receivedKg', 'Received net weight (kg)', 'number', lot?.receivedKg],
    ['receivedAt', 'Receiving time (ISO with time zone)', 'text', lot?.intake.receivedAt ?? currentTime()],
    ['expectedAssets', 'Expected packs', 'number', lot?.expected ?? 1],
    optional('packIds', 'Pack IDs, separated with commas', 'textarea', lot?.packIds.join(', ')),
    ['intakeRef', 'Receiving record', 'text', lot?.receivingReference],
    optional('segregationRef', 'Lot-wide review reference', 'text', lot?.lotReviewReference),
    ...(lot ? [['reason', 'Correction reason', 'textarea']] : [])
  ];
}

function actionFields(action, lot) {
  switch (action) {
    case 'split-lot': return [
      ['firstId', 'First resulting lot ID'], ['firstName', 'First lot name'], ['firstKg', 'First allocated weight (kg)', 'number'],
      ['firstPacks', 'First lot pack IDs', 'textarea', lot.packIds[0]],
      ['secondId', 'Second resulting lot ID'], ['secondName', 'Second lot name'], ['secondKg', 'Second allocated weight (kg)', 'number'],
      ['secondPacks', 'Second lot pack IDs', 'textarea', lot.packIds.slice(1).join(', ')],
      ['reference', 'Approved allocation record'], ['reason', 'Allocation reason', 'textarea']
    ];
    case 'merge-lots': return [
      ['otherId', 'Other source lot ID'], ['otherRevision', 'Other source revision', 'number'],
      ['mergedId', 'Resulting lot ID'], ['mergedName', 'Resulting lot name'],
      ['reference', 'Approved allocation record'], ['reason', 'Allocation reason', 'textarea']
    ];
    case 'correct-intake': return receivingFields(lot);
    case 'link-navigator': return [
      ['assetId', 'Received pack identifier', 'select', undefined, lot.packIds.map(id => [id, id])],
      ['reason', 'Engineering linkage reason', 'textarea']
    ];
    case 'link-evidence': return [
      ['assessment', 'Battery Navigator JSON', 'file'], ['identityRef', 'Label or identity confirmation reference'],
      ['instrumentRef', 'Instrument or approved source reference'], ['conditions', 'Test conditions reference'],
      ['testedAt', 'Test time (ISO with time zone)', 'text', currentTime()], ['reason', 'Evidence review reason', 'textarea']
    ];
    case 'safety': return [
      ['status', 'Site safety decision', 'select', undefined,
        [...(lot.stage === 'review' && lot.gate.code !== 'hold' ? [['cleared', 'Documented site review']] : []), ['hold', 'Safety hold']]],
      ['reference', 'Site safety record reference'], ['reason', 'Safety decision reason', 'textarea']
    ];
    case 'quote': return [
      ['quoteRef', 'Quote reference', 'text', lot.quote?.quoteRef], ['quoteDate', 'Quoted date', 'date', currentDate()],
      ['quoteNet', 'Net quoted amount (₹)', 'number', lot.quote?.quoteNet],
      optional('acquisitionCost', 'Planned acquisition cost (₹)', 'number', lot.quote?.acquisitionCost ?? undefined),
      optional('additionalCost', 'Planned additional cost (₹)', 'number', lot.quote?.additionalCost ?? undefined)
    ];
    case 'approve': return [['reviewRef', 'Existing site disposition reference'], ['reason', 'Reason for approved recycling route', 'textarea']];
    case 'handoff': return [
      ['from', 'Releasing party'], ['to', 'Receiving party'], ['destination', 'Destination'],
      ['destinationRef', 'Verified destination reference'], ['transferRef', 'Custody transfer reference'],
      ['dispatchKg', 'Dispatched net weight (kg)', 'number', lot.receivedKg],
      ['dispatchedAt', 'Dispatch time (ISO with time zone)', 'text', currentTime()]
    ];
    case 'processing': return processingFields();
    case 'request-processing-correction': return [
      ...processingFields(lot.processing), ['reference', 'Source correction record'], ['reason', 'Why the record changed', 'textarea']
    ];
    case 'review-processing-correction': return [
      ['decision', 'Correction review outcome', 'select', 'reject', [['reject', 'Reject correction'], ['approve', 'Approve correction']]],
      ['decisionRef', 'Independent review record'], ['reason', 'Review reason', 'textarea']
    ];
    case 'settlement': return [
      ['status', 'Settlement status', 'select', 'partial', [['partial', 'Partial'], ['disputed', 'Disputed'], ['final', 'Final']]],
      ['settlementRef', 'Invoice or settlement reference'], ['credit', 'Gross credit (₹)', 'number'],
      ['fees', 'Recorded deductions (₹)', 'number'], optional('adjustment', 'Signed adjustment (₹)', 'number'),
      optional('adjustmentRef', 'Adjustment source reference'), optional('acquisitionCost', 'Actual acquisition cost (₹)', 'number'),
      optional('additionalCost', 'Actual additional cost (₹)', 'number'), optional('note', 'Reconciliation explanation', 'textarea')
    ];
    case 'refer': return [['reference', 'Site engineering referral'], ['reason', 'Reason for referral', 'textarea']];
  }
}

function processingFields(record) {
  return [
    ['acceptedRef', 'Recipient acknowledgement reference', 'text', record?.acceptedRef],
    ['batchRef', 'Processing batch reference', 'text', record?.batchRef],
    ['acceptedKg', 'Accepted net weight (kg)', 'number', record?.acceptedKg],
    optional('outputKg', 'Reported output weight (kg)', 'number', record?.outputKg),
    optional('outputRef', 'Output source record', 'text', record?.outputRef),
    optional('recoveredKg', 'Recovered product within reported output (kg)', 'number', record?.massBalance?.recoveredKg),
    optional('residueKg', 'Separate weighed residue outside reported output (kg)', 'number', record?.massBalance?.residueKg),
    optional('balanceRef', 'Mass-balance source record', 'text', record?.massBalance?.reference),
    ['acceptedAt', 'Acceptance time (ISO with time zone)', 'text', record?.acceptedAt ?? currentTime()]
  ];
}

async function encodeFile(file) {
  if (!file?.name || !file.size || file.size > 256 * 1024) throw new Error('Choose a nonempty assessment JSON file up to 256 KB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 8192) {
    binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return { filename: file.name, content: btoa(binary) };
}

function actionForm(target, heading, fields, configure, onSaved) {
  const form = node('form', undefined, 'action-form');
  const grid = node('div', undefined, 'field-grid');
  grid.append(...fields.map(inputField));
  const submit = node('button', 'Save record', 'button primary');
  submit.type = 'submit';
  const notice = node('p', '', 'notice');
  notice.setAttribute('role', 'status');
  let key;
  let lastInput;

  form.append(node('h3', heading), grid, submit, notice);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    message(notice, 'Saving…');
    try {
      const input = await configure(Object.fromEntries(new FormData(form)));
      const signature = JSON.stringify(input);
      if (signature !== lastInput) {
        key = crypto.randomUUID();
        lastInput = signature;
      }
      const result = await api(target, { input, key });
      message(notice, 'Saved.');
      await onSaved(result);
    } catch (error) {
      message(notice, error.message, true);
    } finally { submit.disabled = false; }
  });
  return form;
}

function showOperation(area, action, lot) {
  const allocating = ['split-lot', 'merge-lots'].includes(action);
  area.replaceChildren(actionForm('/api/lots/' + lot.id + '/' + (allocating ? 'reconfigure' : action), modes[action], actionFields(action, lot), async values => {
    const { assessment, ...ordinary } = values;
    const { weightBasis, currency, taxBasis, revision: procedure } = session.policy;
    if (allocating) {
      const sources = [{ id: lot.id, revision: lot.revision }];
      const { reference, reason } = values;
      if (action === 'merge-lots') {
        sources.push({ id: values.otherId, revision: Number(values.otherRevision) });
        return { kind: 'merge', sources, reference, reason, procedure, outputs: [{ id: values.mergedId, name: values.mergedName }] };
      }
      const outputs = ['first', 'second'].map(key => ({ id: values[key + 'Id'], name: values[key + 'Name'],
        receivedKg: values[key + 'Kg'], packIds: values[key + 'Packs'].split(/[|,\n]/).map(pack => pack.trim()).filter(Boolean) }));
      return { kind: 'split', sources, reference, reason, procedure, outputs };
    }
    const base = { ...ordinary, revision: lot.revision, weightBasis, currency, taxBasis, procedure };
    return assessment ? { ...base, ...await encodeFile(assessment) } : base;
  }, result => openLot(result.id)));
}

$('new-lot').addEventListener('click', () => {
  lotSequence++;
  selected = null;
  const form = actionForm('/api/lots', 'Record receiving', receivingFields(), values => ({ ...values, weightBasis: session.policy.weightBasis }),
    result => openLot(result.id));
  $('detail').replaceChildren(node('h2', 'New battery lot'), form);
  form.querySelector('input')?.focus();
});

$('import-lots').addEventListener('click', () => {
  lotSequence++;
  selected = null;
  const resultArea = node('div');
  const form = actionForm('/api/imports', 'Read receiving records', [['csv', 'Intake CSV', 'file']], async values => {
    const file = values.csv;
    if (!file?.name || !file.size || file.size > 256 * 1024) throw new Error('Choose an intake CSV up to 256 KB.');
    return { csv: await file.text() };
  }, async result => {
    const list = node('ul', undefined, 'results');
    for (const item of result.rows) {
      list.append(node('li', 'Row ' + item.row + ' · ' + (item.id || item.error), item.error ? 'error' : ''));
    }
    resultArea.replaceChildren(node('h3', result.accepted + ' of ' + result.rows.length + ' lots received'), list,
      link('Original import file', '/api/imports/' + result.batchId));
    await loadRegister();
  });
  $('detail').replaceChildren(node('h2', 'Import lots'), link('Download the intake CSV template', '/api/intake-template'), form, resultArea);
  form.querySelector('input')?.focus();
});

api('/api/session').then(showWorkspace).catch(error => {
  showLogin();
  if (error.status !== 401) message($('login-message'), error.message, true);
});
