(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const engine = globalThis.LoopEngine;
  if (!engine) {
    $('decision-title').textContent = 'The demonstration could not load';
    $('next-action').textContent = 'Refresh this page to load the assessment rules.';
    return;
  }
  const storageKey = 'loop-battery-demo-assessments-v1';
  const numericKeys = ['referenceAh','measuredAh','measuredKWh','continuousKw','peakKw','loadKw','loadPeakKw','runtimeHours','inverterKw','inverterPeakKw','usablePct','efficiencyPct','reservePct'];
  const outcomeOptions = [['unknown','Unknown / not recorded'],['pass','Reported pass'],['fail','Reported concern / fail']];
  const fieldGroups = {
    identity: [
      {key:'id', label:'Battery / asset ID', placeholder:'e.g. LOOP-000127'},
      {key:'chemistry', label:'Confirmed chemistry', options:[['unknown','Unknown'],['LFP','LFP'],['NMC','NMC']]},
      {key:'model', label:'Manufacturer and model', placeholder:'Enter the confirmed model', wide:true},
      {key:'evidenceRef', label:'Evidence reference', placeholder:'Test report, record or photo ID', wide:true},
      {key:'testPlan', label:'Applicable test plan and conditions', placeholder:'Approved procedure and relevant test conditions', wide:true, help:'References entered here are not verified by this prototype.'}
    ],
    evidence: [
      {key:'physical',label:'Physical-condition review',options:outcomeOptions},
      {key:'history',label:'History and incident review',options:outcomeOptions},
      {key:'insulation',label:'Insulation assessment',options:outcomeOptions},
      {key:'bms',label:'BMS / protection assessment',options:outcomeOptions},
      {key:'thermal',label:'Thermal assessment',options:outcomeOptions},
      {key:'performance',label:'Performance assessment',options:outcomeOptions},
      {key:'disposition',label:'Requested engineering route',options:[['assess','Assess second-life suitability'],['repair','Review repair feasibility'],['recycle','Review recycling disposition']],wide:true},
      {key:'dispositionRef',label:'Repair / recycling disposition reference',placeholder:'Required for a requested repair or recycling review',wide:true,help:'A route request is separate from approval to act.'}
    ],
    capacity: [
      {key:'referenceAh',label:'Comparable reference capacity (Ah)',placeholder:'100'},
      {key:'measuredAh',label:'Measured capacity (Ah)',placeholder:'80'},
      {key:'comparable',label:'Are capacity conditions comparable?',options:[['unknown','Not confirmed'],['yes','Yes — matching reference conditions'],['no','No — evidence needs reconciliation']],wide:true},
      {key:'measuredKWh',label:'Measured discharge energy (DC kWh)',placeholder:'36',wide:true,help:'Record the applicable measurement window in the test plan.'},
      {key:'continuousKw',label:'Battery continuous power (DC kW)',placeholder:'6'},
      {key:'peakKw',label:'Battery peak power (DC kW)',placeholder:'9'}
    ],
    application: [
      {key:'loadKw',label:'Continuous load (AC kW)',placeholder:'4'},
      {key:'loadPeakKw',label:'Peak load (AC kW)',placeholder:'6'},
      {key:'runtimeHours',label:'Required runtime (hours)',placeholder:'4',wide:true},
      {key:'inverterKw',label:'Inverter continuous power (AC kW)',placeholder:'6'},
      {key:'inverterPeakKw',label:'Inverter peak power (AC kW)',placeholder:'9'},
      {key:'usablePct',label:'Usable energy fraction (%)',placeholder:'80'},
      {key:'efficiencyPct',label:'Planning DC-to-AC efficiency (%)',placeholder:'90',help:'One constant is used for energy and power planning.'},
      {key:'reservePct',label:'Additional energy reserve (%)',placeholder:'10',wide:true}
    ]
  };
  let currentInput = {};
  let currentResult = null;
  let photoUrl = null;
  let promptText = '';
  let promptPromise = null;
  let toastTimer = null;
  let records = [];

  function notify(message, error) {
    clearTimeout(toastTimer);
    $('toast').textContent = message;
    $('toast').className = 'toast' + (error ? ' error' : '');
    $('toast').hidden = false;
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, error ? 7500 : 4500);
  }
  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = String(text);
    return element;
  }
  function createFields() {
    Object.entries(fieldGroups).forEach(([group, fields]) => {
      fields.forEach((field) => {
        const wrapper = node('div', 'field' + (field.wide ? ' wide' : ''));
        const label = node('label', '', field.label);
        label.htmlFor = 'field-' + field.key;
        const input = document.createElement(field.options ? 'select' : 'input');
        input.id = 'field-' + field.key;
        input.name = field.key;
        if (field.options) {
          field.options.forEach(([value, text]) => {
            const option = node('option', '', text);
            option.value = value;
            input.append(option);
          });
        } else {
          input.type = 'text';
          input.autocomplete = 'off';
          input.placeholder = field.placeholder || '';
          input.maxLength = field.key === 'testPlan' ? 2000 : 250;
          if (numericKeys.includes(field.key)) input.inputMode = 'decimal';
        }
        wrapper.append(label, input);
        if (field.help) {
          const help = node('small', '', field.help);
          help.id = 'help-' + field.key;
          input.setAttribute('aria-describedby', help.id);
          wrapper.append(help);
        }
        $(group + '-fields').append(wrapper);
      });
    });
  }
  function selectStep(step) {
    document.querySelectorAll('[data-step]').forEach((button) => {
      const selected = button.dataset.step === step;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-selected', String(selected));
    });
    Object.keys(fieldGroups).forEach((name) => { $('step-' + name).hidden = name !== step; });
  }
  const views = {
    recycler: 'Recycler overview', lots: 'Lot workbench', savings: 'Savings model',
    pilot: 'Pilot & research', assessment: 'Battery assessment', saved: 'Saved assessments',
    build: 'Product blueprint'
  };
  const navTabs = [...document.querySelectorAll('[data-tab]')];

  function showTab(tab, updateHash = true) {
    if (!Object.hasOwn(views, tab)) tab = 'recycler';
    navTabs.forEach((button) => {
      const name = button.dataset.tab;
      $(name).hidden = name !== tab;
      button.classList.toggle('active', name === tab);
      button.setAttribute('aria-selected', String(name === tab));
      button.tabIndex = name === tab ? 0 : -1;
      button.title = views[name];
    });
    $('page-name').textContent = views[tab];
    $('new-assessment').hidden = tab !== 'assessment';
    $('topbar-pilot').hidden = tab === 'assessment' || tab === 'pilot';
    if (tab === 'saved') renderSaved();
    if (tab === 'build') loadPrompt().catch(() => {});
    if (updateHash && location.hash !== '#' + tab) history.pushState(null, '', '#' + tab);
    window.scrollTo({ top: 0 });
  }

  function showLocationTab() {
    showTab(location.hash.slice(1), false);
  }
  function removePhoto() {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = null;
    $('photo-preview').replaceChildren();
    const icon = node('span', '', '+');
    icon.style.fontSize = '30px';
    $('photo-preview').append(icon);
    $('photo-file').value = '';
    $('photo-status').textContent = 'PNG, JPG or WebP · up to 8 MB';
    $('remove-photo').hidden = true;
  }
  function populate(input, sampleKey) {
    const data = Object.assign({}, engine.defaults, input);
    Object.keys(engine.defaults).forEach((key) => {
      const control = $('field-' + key);
      const value = data[key] === null || data[key] === undefined ? '' : String(data[key]);
      if (control.tagName === 'SELECT') {
        control.querySelectorAll('[data-imported]').forEach((option) => option.remove());
        if (![...control.options].some((option) => option.value === value)) {
          const option = node('option', '', value ? 'Unrecognized: ' + value : 'Not provided');
          option.value = value;
          option.dataset.imported = 'true';
          control.append(option);
        }
      }
      control.value = value;
    });
    document.querySelectorAll('[data-sample]').forEach((button) => button.classList.toggle('selected', button.dataset.sample === sampleKey));
    removePhoto();
    assess();
  }
  function readInput() {
    const input = {};
    Object.keys(engine.defaults).forEach((key) => {
      const value = $('field-' + key).value;
      input[key] = numericKeys.includes(key) && value.trim() === '' ? null : value;
    });
    return input;
  }
  function format(value, digits) {
    return Number.isFinite(value) ? value.toLocaleString('en-IN',{maximumFractionDigits:digits === undefined ? 1 : digits}) : '—';
  }
  function metric(id, value, suffix) {
    const element = $(id);
    element.replaceChildren(document.createTextNode(format(value)));
    if (Number.isFinite(value) && suffix) element.append(node('em','',' ' + suffix));
  }
  function fit(id, value) {
    const element = $(id);
    element.textContent = value === true ? 'Fits' : value === false ? 'Does not fit' : 'Unknown';
    element.className = value === true ? 'fits' : value === false ? 'fails' : '';
  }
  function assess() {
    currentInput = readInput();
    currentResult = engine.assess(currentInput);
    const result = currentResult;
    const tones = ['danger','warning','info','success'];
    $('decision-card').className = 'decision-card ' + (tones.includes(result.tone) ? result.tone : 'info');
    $('decision-title').textContent = result.title;
    $('next-action').textContent = result.nextAction;
    $('route-label').textContent = {candidate:'Candidate',safety_hold:'Hold',incomplete:'Incomplete',data_review:'Verify data',application_review:'Review',performance_review:'Review',repair_review:'Review',recycle_review:'Review'}[result.code] || 'Review';
    $('decision-symbol').textContent = {danger:'!',warning:'?',info:'◎',success:'✓'}[result.tone] || '◎';
    $('record-name').textContent = currentInput.id.trim() || 'Assessment inputs';
    metric('capacity-value',result.metrics.capacityRetentionPct,'%');
    metric('energy-value',result.metrics.usableAcKWh,'kWh');
    metric('runtime-value',result.metrics.runtimeHours,'h');
    fit('energy-fit',result.metrics.energyFit);
    fit('continuous-fit',result.metrics.continuousFit);
    fit('peak-fit',result.metrics.peakFit);
    const energy = result.metrics.usableAcKWh;
    const required = result.metrics.requiredKWh;
    const showEnergy = Number.isFinite(energy) && Number.isFinite(required) && Math.max(energy,required) > 0;
    $('energy-comparison').hidden = !showEnergy;
    if (showEnergy) {
      const max = Math.max(energy,required);
      $('available-label').textContent = format(energy,2) + ' kWh';
      $('required-label').textContent = format(required,2) + ' kWh';
      $('available-bar').style.width = Math.max(0,Math.min(100,energy/max*100)) + '%';
      $('required-bar').style.width = Math.max(0,Math.min(100,required/max*100)) + '%';
    }
    $('reason-list').replaceChildren();
    (result.reasons || []).forEach((reason) => $('reason-list').append(node('p','',reason)));
    $('missing-list').replaceChildren();
    (result.missing || []).forEach((reason) => $('missing-list').append(node('li','',reason)));
    $('missing-block').hidden = !(result.missing || []).length;
    $('checklist').replaceChildren();
    (result.checks || []).forEach((check) => {
      const status = ['pass','fail','unknown','review'].includes(check.status) ? check.status : 'unknown';
      const row = node('div','check-row');
      const symbol = node('span','check-icon ' + status,{pass:'✓',fail:'!',unknown:'?',review:'~'}[status]);
      symbol.setAttribute('aria-hidden','true');
      const text = node('div','check-text');
      text.append(node('strong','',check.label));
      if (check.detail) text.append(node('small','',check.detail));
      row.append(symbol,text,node('span','check-status',{pass:'Reported',fail:'Concern',unknown:'Missing',review:'Review'}[status]));
      $('checklist').append(row);
    });
    return result;
  }
  function snapshot() {
    assess();
    return {
      format:'loop-battery-assessment-demo-v1',
      demonstration:true,
      generatedAt:new Date().toISOString(),
      engineVersion:engine.version,
      limitations:'Demonstration from entered or synthetic evidence. No document verification, safety certification, deployment release, hardware control or remaining-life prediction. Photo previews are not included.',
      input:Object.assign({},currentInput),
      result:currentResult
    };
  }
  function download(text, filename, type) {
    const url = URL.createObjectURL(new Blob([text],{type:type || 'application/json'}));
    const link = node('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1500);
  }
  function readRecords() {
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
      records = Array.isArray(stored) ? stored.filter((record) => record && typeof record === 'object' && record.input && typeof record.input === 'object' && !Array.isArray(record.input)).slice(-100) : [];
    } catch (error) { records = []; }
    $('saved-count').textContent = String(records.length);
  }
  function persistRecords(next) {
    try {
      localStorage.setItem(storageKey,JSON.stringify(next));
      records = next;
      $('saved-count').textContent = String(records.length);
      return true;
    } catch (error) {
      notify('This browser could not save the record. Export the JSON report to keep a copy.',true);
      return false;
    }
  }
  function saveAssessment() {
    const record = snapshot();
    if (!record.input.id.trim()) { notify('Enter a battery ID before saving this assessment.',true); selectStep('identity'); $('field-id').focus(); return; }
    record.recordId = globalThis.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2);
    if (records.length >= 100) { notify('The demonstration has reached its 100-record limit. Export and remove old records before saving more.',true); return; }
    if (persistRecords(records.concat(record))) notify('Assessment saved in this browser. Photo previews are not included.');
  }
  function renderSaved() {
    readRecords();
    const container = $('saved-records');
    container.replaceChildren();
    $('clear-saved').hidden = records.length === 0;
    if (!records.length) {
      const empty = node('div','empty-state');
      empty.append(node('h2','','Your workbench is ready.'),node('p','','Explore a sample or enter your own assessment, then save it here to reopen it in this browser.'));
      const action = node('button','button primary','Assess a battery');
      action.type = 'button';
      action.addEventListener('click',() => showTab('assessment'));
      empty.append(action);
      container.append(empty);
      return;
    }
    [...records].reverse().forEach((record) => {
      const card = node('article','panel saved-card');
      const heading = node('div','saved-card-top');
      heading.append(node('h2','',record.input.id || 'Unnamed record'));
      const route = engine.assess(record.input);
      card.append(heading,node('p','saved-model',record.input.model || 'Model not recorded'),node('span','saved-route',route.title));
      const date = new Date(record.generatedAt);
      card.append(node('p','saved-time',(Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString()) + ' · Demonstration record'));
      const actions = node('div','saved-card-actions');
      const open = node('button','button secondary','Open record');
      open.type = 'button';
      open.addEventListener('click',() => { populate(record.input); showTab('assessment'); selectStep('identity'); notify('Local record reopened. The route is recalculated using the current demo rules.'); });
      const del = node('button','button text-button','Delete');
      del.type = 'button';
      del.addEventListener('click',() => {
        if (!window.confirm('Delete this saved demonstration record from this browser?')) return;
        if (persistRecords(records.filter((item) => item.recordId !== record.recordId))) { renderSaved(); notify('Local record deleted.'); }
      });
      actions.append(open,del);
      card.append(actions);
      container.append(card);
    });
  }
  function openImportedInput(data) {
    const imported = Object.assign({}, engine.defaults, data);
    numericKeys.forEach((key) => {
      if (!Object.prototype.hasOwnProperty.call(data, key)) imported[key] = null;
    });
    populate(imported);
    showTab('assessment');
    selectStep('identity');
  }

  async function importFile(file) {
    if (!file) return;
    if (file.size > 1024*1024) { notify('Choose a JSON file smaller than 1 MB.',true); return; }
    try {
      const parsed = JSON.parse(await file.text());
      const data = parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.prototype.hasOwnProperty.call(parsed,'input') ? parsed.input : parsed;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('The file must contain one assessment object.');
      const keys = Object.keys(data);
      if (!keys.length) throw new Error('The file does not contain assessment fields.');
      const unknown = keys.filter((key) => !Object.prototype.hasOwnProperty.call(engine.defaults,key));
      if (unknown.length) throw new Error('Unrecognized fields: ' + unknown.slice(0,5).join(', ') + '. Use a report exported by this demonstration.');
      keys.forEach((key) => {
        const value = data[key];
        if (value !== null && typeof value !== 'string' && typeof value !== 'number') throw new Error('Field ' + key + ' must contain a string, number or null.');
        if (!numericKeys.includes(key) && value !== null && typeof value !== 'string') throw new Error('Field ' + key + ' must contain text.');
        if (typeof value === 'string' && value.length > 2000) throw new Error('Field ' + key + ' is too long.');
      });
      openImportedInput(data);
      notify('JSON imported and assessed. Values are entered evidence, not verified measurements.');
    } catch (error) { notify('Import failed: ' + (error.message || 'Invalid JSON file.'),true); }
  }
  async function loadPrompt() {
    if (promptText) return promptText;
    if (promptPromise) return promptPromise;
    promptPromise = (async () => {
      try {
        const response = await fetch('./master-prompt.txt');
        if (!response.ok) throw new Error('Prompt unavailable');
        promptText = await response.text();
        if (!promptText.trim() || /^\s*<!doctype/i.test(promptText)) throw new Error('Prompt unavailable');
        $('master-prompt').textContent = promptText;
        return promptText;
      } catch (error) {
        $('master-prompt').textContent = 'The prompt could not be loaded. Try the download link or refresh this page.';
        promptPromise = null;
        throw error;
      }
    })();
    return promptPromise;
  }
  async function copyPrompt() {
    try {
      const text = await loadPrompt();
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const area = document.createElement('textarea');
        area.value = text;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.append(area);
        area.select();
        const copied = document.execCommand('copy');
        area.remove();
        if (!copied) throw new Error('Copy not available');
      }
      notify('Master prompt copied. Paste it into your development assistant.');
    } catch (error) { notify('Copy was unavailable. Use Download prompt to get the complete text.',true); }
  }

  createFields();
  readRecords();
  populate(engine.samples.candidate,'candidate');
  $('engine-version').textContent = engine.version + ' · Demonstration only';
  navTabs.forEach((button, index) => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
    button.addEventListener('keydown', (event) => {
      const next = {
        ArrowDown: (index + 1) % navTabs.length,
        ArrowRight: (index + 1) % navTabs.length,
        ArrowUp: (index + navTabs.length - 1) % navTabs.length,
        ArrowLeft: (index + navTabs.length - 1) % navTabs.length,
        Home: 0,
        End: navTabs.length - 1
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      showTab(navTabs[next].dataset.tab);
      navTabs[next].focus();
    });
  });
  document.querySelectorAll('[data-go]').forEach((button) => button.addEventListener('click', () => {
    showTab(button.dataset.go);
    $('tab-' + button.dataset.go).focus({ preventScroll: true });
  }));
  window.addEventListener('loop:open-assessment', (event) => {
    openImportedInput(event.detail);
    notify('Opened a copy of the linked evidence. Export an updated report to revise the lot record before disposition.');
  });
  window.addEventListener('hashchange', showLocationTab);
  window.addEventListener('popstate', showLocationTab);
  showLocationTab();
  document.querySelectorAll('[data-step]').forEach((button) => button.addEventListener('click',() => selectStep(button.dataset.step)));
  document.querySelectorAll('[data-sample]').forEach((button) => button.addEventListener('click',() => { populate(engine.samples[button.dataset.sample],button.dataset.sample); selectStep(button.dataset.sample === 'hold' ? 'evidence' : button.dataset.sample === 'mismatch' ? 'application' : 'identity'); notify('Loaded a synthetic demonstration scenario.'); }));
  $('assessment-form').addEventListener('input',() => { document.querySelectorAll('[data-sample]').forEach((button) => button.classList.remove('selected')); assess(); });
  $('assessment-form').addEventListener('change',assess);
  $('assessment-form').addEventListener('submit',(event) => { event.preventDefault(); assess(); notify('Assessment updated. Engineering review remains required.'); });
  $('new-assessment').addEventListener('click',() => { populate(engine.defaults); selectStep('identity'); showTab('assessment'); $('field-id').focus(); notify('New assessment. All evidence starts as unknown.'); });
  document.querySelector('.brand').addEventListener('click',(event) => { event.preventDefault(); showTab('recycler'); });
  $('photo-button').addEventListener('click',() => $('photo-file').click());
  $('remove-photo').addEventListener('click',removePhoto);
  $('photo-file').addEventListener('change',() => {
    const file = $('photo-file').files[0];
    if (!file) return;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 8*1024*1024) { notify('Choose a PNG, JPG or WebP image up to 8 MB.',true); $('photo-file').value = ''; return; }
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = URL.createObjectURL(file);
    const image = document.createElement('img');
    image.src = photoUrl;
    image.alt = 'Uploaded battery photo preview';
    image.addEventListener('error',() => { removePhoto(); notify('The selected image could not be displayed.',true); });
    $('photo-preview').replaceChildren(image);
    $('photo-status').textContent = file.name + ' · preview only';
    $('remove-photo').hidden = false;
    notify('Photo attached for viewing. No automated identification or health analysis has been performed.');
  });
  $('import-button').addEventListener('click',() => $('import-file').click());
  $('import-file').addEventListener('change',async () => { await importFile($('import-file').files[0]); $('import-file').value = ''; });
  $('save-assessment').addEventListener('click',saveAssessment);
  $('export-report').addEventListener('click',() => { const record = snapshot(); const name = (record.input.id || 'assessment').replace(/[^a-zA-Z0-9_-]/g,'-').slice(0,70); download(JSON.stringify(record,null,2),'Loop_' + name + '_Demo_Report.json'); notify('Demonstration report exported. Photo previews are not included.'); });
  $('print-report').addEventListener('click',() => { assess(); window.print(); });
  $('clear-saved').addEventListener('click',() => { if (!window.confirm('Clear all saved demonstration assessments from this browser? Export any records you want to keep first.')) return; if (persistRecords([])) { renderSaved(); notify('Saved demonstration records cleared from this browser.'); } });
  $('copy-prompt').addEventListener('click',copyPrompt);
  window.addEventListener('storage',(event) => { if (event.key === storageKey) { readRecords(); if (!$('saved').hidden) renderSaved(); } });
})();
