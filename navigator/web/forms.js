(function () {
  'use strict';

  const { h, readable } = LoopViews;
  let fieldSequence = 0;

  function field(name, label, spec = {}) {
    const { options, type = 'text', value, wide, placeholder, required, hint, ...attributes } = spec;
    let control;
    if (options) {
      control = h('select', { name, required, ...attributes }, options.map(option => {
        const [key, text] = Array.isArray(option) ? option : [option, readable(option)];
        return h('option', { value: key, selected: key === value }, text);
      }));
    } else if (type === 'textarea') {
      control = h('textarea', { name, required, placeholder, ...attributes }, value ?? '');
    } else {
      control = h('input', { name, type, value, placeholder, required, ...attributes });
    }
    const labelId = 'field-label-' + (++fieldSequence);
    const hintId = labelId + '-hint';
    control.setAttribute('aria-labelledby', labelId);
    if (hint) control.setAttribute('aria-describedby', hintId);
    return h('label', { class: wide ? 'wide' : null }, h('span', { id: labelId }, label), control,
      hint ? h('small', { id: hintId }, hint) : null);
  }

  const grid = (...controls) => h('div', { class: 'form-grid' }, controls);
  const values = form => Object.fromEntries(new FormData(form));
  const button = (label, fn, tone = 'secondary') => {
    const action = h('button', { type: 'button', class: 'button ' + tone }, label);
    action.addEventListener('click', fn);
    return action;
  };

  function formOf(label, fields, submit) {
    const form = h('form', { class: 'stack' }, fields);
    const output = h('p', { class: 'notice', role: 'status', hidden: true });
    const control = h('button', { type: 'submit', class: 'button' }, label);
    form.append(h('div', { class: 'actions' }, control), output);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (control.disabled) return;
      control.disabled = true;
      output.hidden = false;
      output.classList.remove('error');
      output.textContent = 'Saving…';
      try {
        await submit(values(form), output);
        if (output.textContent === 'Saving…') output.textContent = 'Saved.';
      } catch (error) {
        output.textContent = error.message;
        output.classList.add('error');
      } finally {
        control.disabled = false;
      }
    });
    return form;
  }

  async function encode(file) {
    if (!(file instanceof File) || !file.size) throw new Error('Choose a nonempty file.');
    if (file.size > 512 * 1024) throw new Error('Use a file no larger than 512 KB.');
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('Could not read this file.'));
      reader.readAsDataURL(file);
    });
  }

  function assetFields(asset = {}) {
    const ident = LoopAssessment.identityFields.map(key => field(key, readable(key), { value: asset[key], maxlength: 120 }));
    const observations = ['unknown', 'absent', 'present'];
    const section = (label, controls) => h('fieldset', {}, h('legend', {}, label), grid(...controls));
    return h('div', { class: 'stack' },
      section('Asset identity', [
        ...(asset.id ? [] : [field('id', 'Asset ID', { required: true, maxlength: 48 }),
          field('level', 'Measurement level', { options: ['pack', 'module', 'cell'], value: 'pack' }),
          field('parent_id', 'Parent pack ID', { hint: 'For a module linked to an existing pack.' })]),
        ...ident, field('expected_modules', 'Declared modules in pack', { type: 'number', min: 0, max: 24, value: asset.expected_modules ?? 0 })
      ]),
      section('Source and nameplate ratings', [
        field('provenance', 'Provenance reference', { value: asset.provenance }),
        field('authorization_ref', 'Owner authorization', { value: asset.authorization_ref }),
        field('nominal_voltage_v', 'Rated voltage (V)', { type: 'number', step: 'any', value: asset.nominal_voltage_v }),
        field('rated_capacity_ah', 'Rated capacity (Ah)', { type: 'number', step: 'any', value: asset.rated_capacity_ah }),
        field('rated_energy_kwh', 'Rated energy (kWh)', { type: 'number', step: 'any', value: asset.rated_energy_kwh })
      ]),
      section('Intake observations', [
        field('damage', 'Damage observed', { options: observations, value: asset.damage || 'unknown' }),
        field('exposure', 'Exposure observed', { options: observations, value: asset.exposure || 'unknown' }),
        field('history', 'Service history', { options: ['unknown', 'documented'], value: asset.history || 'unknown' }),
        field('service_notes', 'Observations or history reference', { type: 'textarea', wide: true, maxlength: 400, value: asset.service_notes }),
        asset.id ? field('reason', 'Correction reason', { required: true, wide: true, maxlength: 300 }) : null
      ]));
  }

  const evidenceTypes = {
    intake: ['photo', 'label', 'source', 'custody'],
    engineer: ['discharge', 'identity', 'safety', 'power', 'label', 'photo', 'source', 'bms', 'valuation', 'configuration', 'partner', 'outcome'],
    reviewer: ['valuation', 'partner', 'outcome'],
    admin: []
  };
  const typeLabels = {
    photo: 'Label photo', label: 'Label or barcode observation', source: 'Source document', custody: 'Custody record',
    discharge: 'Discharge CSV', identity: 'Engineer identity confirmation', safety: 'Engineer safety review', power: 'Power and integration review',
    bms: 'BMS export', valuation: 'Valuation worksheet', configuration: 'Module configuration', partner: 'Partner registration', outcome: 'Observed outcome'
  };
  const fieldOptions = (doc, kind) => [['', 'Keep other evidence versions'], ...doc.evidence.filter(item => item.kind === kind && item.current)
    .map(item => [item.id, item.filename])];

  function labelFields(doc) {
    return [
      field('method', 'Extraction method', { options: [
        ['manual-transcription', 'Manual transcription'], ['local-ocr', 'Local OCR'], ['barcode-decoder', 'QR or barcode']
      ] }),
      field('source_id', 'Linked original', { options: [['', 'External source reference'], ...doc.evidence.filter(item => ['photo', 'source'].includes(item.kind))
        .map(item => [item.id, item.filename])] }),
      field('location', 'Location within original', { required: true }),
      field('source_ref', 'Source reference', { required: true }),
      ...LoopAssessment.identityFields.map(key => field(key, readable(key)))
    ];
  }

  function fitFields() {
    const fields = [];
    for (const [device, name] of [['battery', 'Battery'], ['bms', 'BMS'], ['thermal', 'Thermal limit'], ['inverter', 'Inverter']]) {
      const basis = device === 'inverter' ? 'Ac' : 'Dc';
      for (const [key, label] of [['Continuous' + basis + 'Kw', 'continuous (kW ' + basis.toUpperCase() + ')'],
        ['Peak' + basis + 'Kw', 'peak (kW ' + basis.toUpperCase() + ')'], ['PeakSeconds', 'peak duration (s)']]) {
        fields.push(field(device + key, name + ' ' + label, { type: 'number', step: 'any', required: true }));
      }
    }
    for (const [key, label] of [['dcVoltageMinV', 'Minimum covered DC voltage (V)'], ['dcVoltageMaxV', 'Maximum covered DC voltage (V)'],
      ['temperatureMinC', 'Minimum operating temperature (°C)'], ['temperatureMaxC', 'Maximum operating temperature (°C)'],
      ['dutyCycle', 'Supported duty fraction (0–1)'], ['rechargeHours', 'Required recharge time (h)'], ['efficiency', 'DC-to-AC efficiency (0–1)']]) {
      fields.push(field(key, label, { type: 'number', step: 'any', required: true }));
    }
    return [...fields, field('compatibility', 'BMS and inverter compatibility', { options: ['unknown', 'confirmed', 'failed'] }),
      field('source_ref', 'Test or approved integration review reference', { required: true })];
  }

  function evidenceFields(kind, detail) {
    const reference = field('source_ref', 'Source record reference', { required: true });
    if (kind === 'photo') return [field('file', 'Photo (PNG or JPEG)', { type: 'file', accept: 'image/png,image/jpeg', required: true }), reference];
    if (kind === 'source') return [field('file', 'Original document (PDF or UTF-8 text)', { type: 'file', accept: '.pdf,.txt', required: true }), reference];
    if (kind === 'discharge' || kind === 'bms') return [field('file', kind === 'discharge' ? 'Discharge trace CSV' : 'BMS JSON export', {
      type: 'file', required: true, accept: kind === 'discharge' ? '.csv,text/csv' : '.json,application/json'
    }), h('p', {}, h('a', { href: '/api/navigator/templates/' + kind }, 'Download template'))];
    if (kind === 'label') return labelFields(detail);
    if (kind === 'identity') return [...LoopAssessment.identityFields.map(key => field(key, readable(key), { required: true,
      value: detail.result.confirmed_identity?.[key] || detail.asset[key] })), reference,
    field('resolution', 'Identity confirmation and conflict resolution', { type: 'textarea', required: true, wide: true })];
    if (kind === 'safety') return [
      field('status', 'Finding', { options: ['unresolved', 'hold', 'clear'] }),
      field('damage', 'Damage finding', { options: ['unknown', 'present', 'absent'] }),
      field('exposure', 'Exposure finding', { options: ['unknown', 'present', 'absent'] }),
      field('history', 'Service history', { options: ['unknown', 'documented'] }), reference,
      field('notes', 'Documented review finding', { type: 'textarea', required: true, wide: true })
    ];
    if (kind === 'power') return fitFields();
    if (kind === 'configuration') return [field('module_ids', 'Reviewed module IDs (comma-separated)', { required: true,
      value: detail.result.module_results.map(module => module.asset_id).join(', '), wide: true }),
    field('compatible', 'Configuration reviewed as compatible', { options: [['false', 'No'], ['true', 'Yes']] }), reference];
    if (kind === 'custody') return [field('from', 'Previous custodian', { required: true }), field('to', 'Receiving custodian', { required: true }),
      field('location', 'Receiving location', { required: true }), reference];
    if (kind === 'partner') return [
      field('name', 'Partner name', { required: true }), field('role', 'Partner role', { options: ['recycler', 'refurbisher'] }),
      field('jurisdiction', 'Registration jurisdiction', { required: true }), field('registration_ref', 'Registration evidence reference', { required: true }),
      field('verified_on', 'Verification date', { type: 'date', required: true }), field('verification_ref', 'Verification record', { required: true })
    ];
    if (kind === 'outcome') return [
      field('assessment_id', 'Reviewed assessment ID', { required: true, value: detail.previous_review?.assessment_id }),
      field('result', 'Observed outcome', { options: ['field-performance', 'rework', 'returned', 'recycled'] }), reference,
      field('observed', 'Observed result', { type: 'textarea', required: true, wide: true }),
      field('uncertainty', 'Uncertainty or limitations', { type: 'textarea', required: true, wide: true })
    ];
    return [
      field('currency', 'Currency', { options: [['INR', 'INR']] }), field('tax_basis', 'Quotation tax basis', { options: ['excludes-tax', 'includes-tax'] }),
      ...quoteKeys().map(key => h('fieldset', { class: 'wide' }, h('legend', {}, readable(key)), grid(
        field(key + '_amount', 'Amount (INR)', { type: 'number', step: '0.01' }),
        field(key + '_ref', 'Quotation reference'), field(key + '_date', 'Quote date', { type: 'date' }))))
    ];
  }

  function quoteKeys() {
    return ['resale', ...LoopAssessment.costKeys, 'recycling'];
  }

  function structured(kind, input) {
    if (kind === 'identity' || kind === 'label') {
      const fields = Object.fromEntries(LoopAssessment.identityFields.map(key => [key, input[key]]));
      return { ...input, fields };
    }
    if (kind === 'configuration') return { ...input, compatible: input.compatible === 'true', module_ids: input.module_ids.split(',').map(id => id.trim()).filter(Boolean) };
    if (kind === 'valuation') {
      const quotes = Object.fromEntries(quoteKeys().filter(key => input[key + '_amount'] !== '').map(key => [key, {
        amount: input[key + '_amount'], source_ref: input[key + '_ref'], quote_date: input[key + '_date']
      }]));
      return { currency: input.currency, tax_basis: input.tax_basis, quotes };
    }
    return input;
  }

  function barcodeFields(text) {
    const raw = text.trim();
    if (!raw || raw.length > 500) throw new Error('Supply a short decoded label payload.');
    let captured;
    if (raw.startsWith('{')) {
      try { captured = JSON.parse(raw); }
      catch { throw new Error('The decoded label JSON is invalid.'); }
    } else if (/^[A-Za-z0-9_.-]{3,64}$/.test(raw)) {
      captured = { serial: raw };
    } else {
      throw new Error('Use a plain serial or decoded JSON containing manufacturer, model, serial or chemistry.');
    }
    const fields = Object.fromEntries(LoopAssessment.identityFields.filter(key => typeof captured?.[key] === 'string').map(key => [key, captured[key]]));
    if (!Object.keys(fields).length) throw new Error('The code has no recognized label fields.');
    return fields;
  }

  function barcodeHelper() {
    const input = h('textarea', { 'aria-label': 'Decoded barcode text', placeholder: 'Serial or decoded label JSON' });
    const photo = h('input', { type: 'file', accept: 'image/png,image/jpeg', 'aria-label': 'Barcode photo to decode' });
    const output = h('p', { role: 'status', class: 'muted' });
    const action = button('Use barcode fields', async event => {
      try {
        let data = input.value;
        if (!data && photo.files.length) {
          if (!('BarcodeDetector' in window)) throw new Error('This browser cannot decode the image. Paste text from an approved scanner.');
          const bitmap = await createImageBitmap(photo.files[0]);
          try { data = (await new BarcodeDetector().detect(bitmap))[0]?.rawValue ?? ''; }
          finally { bitmap.close(); }
        }
        const evidenceForm = event.target.closest('form');
        for (const [name, value] of Object.entries(barcodeFields(data))) evidenceForm.elements[name].value = value;
        evidenceForm.elements.method.value = 'barcode-decoder';
        evidenceForm.elements.location.value = 'Decoded QR or barcode';
        output.textContent = 'Check the captured fields against the original label, then save the observation.';
      } catch (error) { output.textContent = error.message; }
    });
    return h('details', { class: 'disclosure wide' }, h('summary', {}, 'Read a QR or barcode'),
      h('div', { class: 'stack' }, input, photo, h('div', {}, action), output));
  }

  function buildEvidence(detail, role, onSave, suggested = null) {
    const types = evidenceTypes[role];
    if (!types.length) return null;
    const selector = field('type', 'Evidence type', { options: types.map(key => [key, typeLabels[key]]), value: suggested ? 'label' : types[0] });
    const current = h('div', {});
    const show = () => {
      const kind = selector.querySelector('select').value;
      const replaceable = ['identity', 'safety', 'power', 'configuration', 'discharge', 'valuation'].includes(kind);
      const form = formOf('Save evidence', grid(
        kind === 'label' ? barcodeHelper() : null,
        ...evidenceFields(kind, detail),
        kind === 'discharge' || kind === 'bms' ? null : field('observed_at', 'Source timestamp with time zone', {
          placeholder: '2026-12-08T08:30:00+05:30', required: ['safety', 'power', 'configuration', 'valuation'].includes(kind)
        }),
        replaceable ? field('supersedes', 'Evidence correction', { options: fieldOptions(detail, kind) }) : null
      ), async (formData, report) => {
        const { file, observed_at, supersedes, ...rest } = formData;
        await onSave({ kind, observed_at, supersedes, ...(file?.size ? { file: await encode(file) } : {}), document: structured(kind, rest) }, report);
      });
      current.replaceChildren(form);
      if (suggested && kind === 'label') {
        const entries = { ...suggested.fields, method: suggested.method, source_id: suggested.source_id, source_ref: suggested.source_ref,
          location: suggested.location };
        Object.entries(entries).forEach(([name, value]) => { if (form.elements[name]) form.elements[name].value = value; });
      }
    };
    selector.addEventListener('change', show);
    show();
    return h('div', { class: 'stack' }, selector, current);
  }

  window.LoopForms = Object.freeze({ field, grid, button, formOf, values, encode, assetFields, buildEvidence, evidenceTypes, typeLabels });
})();
