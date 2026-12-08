(function () {
  'use strict';

  const V = LoopViews;
  const F = LoopForms;
  const { h } = V;
  const apiRoot = '/api/navigator';
  const main = document.getElementById('main');
  const navigation = document.getElementById('navigation');
  const account = document.getElementById('account-bar');
  const pendingKeys = new Map();
  let session = null;
  let page = 'assets';
  let renderVersion = 0;
  let filters = { q: '', level: '', recommendation: '', offset: 0 };
  const decisions = {
    HOLD_FOR_REVIEW: ['KEEP_HOLD'], NEEDS_EVIDENCE: ['REQUEST_EVIDENCE'], TEST_PENDING: ['REQUEST_EVIDENCE'],
    SECOND_LIFE_CANDIDATE: ['SECOND_LIFE_EVALUATION', 'REQUEST_EVIDENCE'],
    REFURBISHMENT_REVIEW: ['REFER_ENGINEERING', 'REQUEST_EVIDENCE'], RECYCLING_REVIEW: ['REFER_RECYCLING', 'REQUEST_EVIDENCE']
  };

  async function api(path, data) {
    const headers = {};
    const configured = { cache: 'no-store', headers };
    const retryable = data !== undefined && path.startsWith(apiRoot) && !path.endsWith('/ocr');
    let requestTag;
    if (data !== undefined) {
      configured.method = 'POST';
      configured.body = JSON.stringify(data);
      headers['Content-Type'] = 'application/json';
      if (session) headers['X-Loop-CSRF'] = session.csrf;
      if (retryable) {
        requestTag = path + '\n' + configured.body;
        if (pendingKeys.size > 16 && !pendingKeys.has(requestTag)) pendingKeys.delete(pendingKeys.keys().next().value);
        if (!pendingKeys.has(requestTag)) pendingKeys.set(requestTag, crypto.randomUUID());
        headers['Idempotency-Key'] = pendingKeys.get(requestTag);
      }
    }
    let response;
    try { response = await fetch(path, configured); }
    catch { throw new Error('Connection lost. Check the server and retry the same draft to recover a saved request.'); }
    const body = await response.json();
    if (requestTag && response.status < 500) pendingKeys.delete(requestTag);
    if (!response.ok) throw Object.assign(new Error(body.error || 'The workspace could not complete this request.'), { status: response.status });
    return body;
  }

  const notice = (text, error = false) => h('p', { class: 'notice' + (error ? ' error' : ''), role: error ? 'alert' : 'status' }, text);
  const action = (label, route, style = 'quiet') => h('a', { href: route, class: 'button ' + style }, label);
  const title = (heading, caption, actions) => h('header', { class: 'split' }, h('div', {},
    h('h1', {}, heading), caption ? h('p', { class: 'muted' }, caption) : null), actions);
  const assetPath = id => apiRoot + '/assets/' + encodeURIComponent(id);

  function setSession(value) {
    pendingKeys.clear();
    session = value;
    navigation.hidden = !value;
    account.hidden = !value;
    document.getElementById('intake-nav').hidden = value?.role !== 'intake';
    document.getElementById('account-name').textContent = value ? value.username + ' · ' + value.role_name : '';
  }

  function login(message = null) {
    ++renderVersion;
    setSession(null);
    document.getElementById('page-title').textContent = 'Assessment workspace';
    const form = F.formOf('Sign in', F.grid(
      F.field('username', 'Username', { required: true, wide: true, autocomplete: 'username' }),
      F.field('password', 'Password', { required: true, wide: true, type: 'password', autocomplete: 'current-password' })
    ), async body => {
      await api('/api/login', body);
      setSession(await api(apiRoot + '/session'));
      const asset = new URL(location.href).searchParams.get('asset');
      await open(asset ? 'asset' : 'assets', asset);
    });
    main.replaceChildren(h('section', { class: 'auth-card stack' }, h('div', {},
      h('p', { class: 'eyebrow' }, 'Private pilot'), h('h1', {}, 'Sign in to Navigator'),
      h('p', { class: 'muted' }, 'Use the named intake, engineering, approval or administration account for your site.')),
      message ? notice(message, true) : null, form));
  }

  async function open(target, id, message = null) {
    if (!session) return login();
    const request = ++renderVersion;
    page = target;
    const labels = { assets: 'Asset register', queue: 'Review queue', intake: 'Guided intake', asset: 'Asset detail', configuration: 'Configuration' };
    document.getElementById('page-title').textContent = labels[target];
    navigation.querySelectorAll('[data-page]').forEach(button => {
      if (button.dataset.page === (target === 'asset' ? 'assets' : target)) button.setAttribute('aria-current', 'page');
      else button.removeAttribute('aria-current');
    });
    const url = new URL(location.href);
    url.hash = '';
    if (target === 'asset') url.searchParams.set('asset', id);
    else url.searchParams.delete('asset');
    history.replaceState(null, '', url);
    main.replaceChildren(notice('Loading ' + labels[target].toLowerCase() + '…'));
    try {
      const view = target === 'asset' ? assetDetail(await api(assetPath(id))) :
        target === 'configuration' ? configuration(await api(apiRoot + '/configuration')) :
        target === 'intake' ? guidedIntake() : await register(target === 'queue');
      if (request !== renderVersion) return;
      main.replaceChildren(message ? notice(message) : '', view);
    } catch (error) {
      if (request !== renderVersion) return;
      if (error.status === 401) return login('Your session expired. Sign in to continue.');
      main.replaceChildren(notice(error.message, true), F.button('Retry', () => open(target, id)));
    }
  }

  async function register(queue) {
    const params = new URLSearchParams({ queue: queue ? '1' : '0', ...filters });
    const data = await api(apiRoot + '/assets?' + params.toString());
    const filter = h('form', { class: 'filter' },
      F.field('q', 'Search battery ID, model or serial', { type: 'search', value: filters.q }),
      F.field('level', 'Scope', { value: filters.level, options: [['', 'All levels'], 'pack', 'module', 'cell'] }),
      F.field('recommendation', 'Recommendation', { value: filters.recommendation, options: [['', 'All recommendations'], ...Object.entries(V.routes)] }),
      h('button', { class: 'button secondary', type: 'submit' }, 'Apply filters'));
    filter.addEventListener('submit', event => {
      event.preventDefault();
      filters = { ...F.values(filter), offset: 0 };
      open(queue ? 'queue' : 'assets');
    });
    const body = data.items.map(item => h('tr', {},
      h('th', { scope: 'row' }, F.button(item.asset_id, () => open('asset', item.asset_id), 'quiet'), h('p', { class: 'muted' }, V.readable(item.level))),
      h('td', {}, V.textValue(item.model), h('div', { class: 'muted' }, V.textValue(item.serial))),
      h('td', {}, V.tag(V.routes[item.recommendation], V.routeTone(item.recommendation))),
      h('td', {}, V.readable(item.evidence_status), h('div', { class: 'muted' }, V.readable(item.workflow))),
      h('td', {}, item.next.owner)));
    function goTo(offset) {
      filters.offset = offset;
      open(queue ? 'queue' : 'assets');
    }
    return h('div', { class: 'stack' },
      title(queue ? 'Review queue' : 'Asset register', queue ? 'Engineering snapshots awaiting an approver.' :
        'Track identity, evidence and disposition for each battery at this site.',
      session.role === 'intake' ? F.button('Register battery', () => open('intake'), '') : null),
      V.section(queue ? 'Submitted assessments' : 'Battery records', filter,
        data.items.length ? h('div', { class: 'table-scroll', tabindex: '0', 'aria-label': 'Battery records' },
          h('table', {}, h('thead', {}, h('tr', {}, ['Asset ID', 'Model and serial', 'Recommendation', 'Evidence and workflow', 'Next owner']
            .map(label => h('th', { scope: 'col' }, label)))), h('tbody', {}, body))) :
          h('p', { class: 'callout' }, queue ? 'There are no current engineering submissions matching these filters.' : 'No battery records match this view.'),
        h('div', { class: 'split' }, h('small', {}, data.total + (data.total === 1 ? ' record' : ' records')),
          h('div', { class: 'actions' },
            data.offset > 0 ? F.button('Previous', () => goTo(Math.max(0, data.offset - data.page_size))) : null,
            data.offset + data.page_size < data.total ? F.button('Next', () => goTo(data.offset + data.page_size)) : null))));
  }

  function guidedIntake() {
    const batch = h('div', { class: 'stack' });
    const upload = F.formOf('Import and validate rows', [F.field('file', 'Intake CSV', { type: 'file', accept: '.csv,text/csv', required: true })], async (input, output) => {
      const result = await api(apiRoot + '/imports', { file: await F.encode(input.file) });
      const count = result.rows.filter(row => !row.error).length;
      output.textContent = count + ' of ' + result.rows.length + ' asset rows registered.';
      batch.replaceChildren(h('ul', { class: 'text-list' }, result.rows.map(row => h('li', {}, 'Row ' + row.row + ' · ',
        row.error ? row.error : F.button(row.asset_id, () => open('asset', row.asset_id), 'quiet')))),
      action('Download original intake file', apiRoot + '/imports/' + result.batch_id));
    });
    return h('div', { class: 'stack' }, title('Guided intake', 'Register the battery first. Add label photos and other source evidence from its record.'),
      V.section('Register one battery', F.formOf('Save battery intake', F.assetFields(), async body => {
        const created = await api(apiRoot + '/assets', body);
        await open('asset', created.asset_id, 'Intake saved. Attach the label photo and record any barcode or OCR observations.');
      })), V.section('Bulk intake', h('div', { class: 'actions' }, action('Download intake CSV template', apiRoot + '/templates/intake')), upload, batch));
  }

  function workflowActions(view, path) {
    const blocks = [];
    const submit = async (verb, values) => {
      await api(path + '/' + verb, { ...values, revision: view.revision });
      await open('asset', view.asset.id, 'Record saved.');
    };
    if (session.role === 'intake') blocks.push(V.detail('Correct intake record', F.formOf('Save intake correction', F.assetFields(view.asset),
      values => submit('correct', values))));
    if (session.role === 'engineer' && view.result.reviewer_status !== 'PENDING' && view.result.reviewer_status !== 'REVIEWED') {
      blocks.push(V.section('Engineering review', h('p', { class: 'muted' }, 'Send a fixed copy of this assessment, procedure version and evidence links to the review queue.'),
        F.formOf('Submit for approval', F.field('review_ref', 'Engineering review reference', { required: true }),
          values => submit('assessment', { ...values, fingerprint: view.fingerprint }))));
    }
    if (session.role === 'reviewer' && view.result.reviewer_status === 'PENDING') {
      const opts = decisions[view.result.recommendation_code].map(code => [code, V.readable(code)]);
      blocks.push(V.section('Record disposition',
        F.formOf('Record scoped decision', F.grid(
          F.field('decision', 'Decision', { options: opts }),
          F.field('scope', 'Decision scope', { required: true, maxlength: 300 }),
          F.field('conditions', 'Conditions or limits', { required: true, maxlength: 400 }),
          F.field('basis', 'Decision evidence or reason', { required: true, maxlength: 500 }),
        ), values => submit('decision', { ...values, assessment_id: view.result.assessment_id }))));
    }
    if (session.role === 'reviewer' && view.asset.hold) {
      const candidates = view.evidence.filter(doc => doc.current && doc.kind === 'safety' && doc.data.status === 'clear' && doc.observed_at >= view.asset.hold.opened_at);
      blocks.push(V.section('Safety hold release', candidates.length ?
        F.formOf('Record authorized release', F.grid(
          F.field('evidence_id', 'Supporting clearance review', { options: candidates.map(doc => [doc.id, doc.data.source_ref]) }),
          F.field('reason', 'Authorized release basis', { required: true, maxlength: 500 })
        ), values => submit('hold-release', values)) : h('p', {}, 'A test engineer must record a site clearance review observed after this hold opened.')));
    }
    return blocks;
  }

  function comparisonFields(doc) {
    const data = doc.data;
    if (doc.kind === 'identity') return Object.entries(data.fields).map(([key, value]) => [V.readable(key), V.textValue(value)]);
    if (doc.kind === 'discharge') return [
      ['Instrument', data.instrument_id], ['Test method', data.method],
      ['Measured capacity', V.format.format(data.capacityAh) + ' Ah'],
      ['Measured DC energy', V.format.format(data.energyKwh) + ' kWh']
    ];
    if (doc.kind === 'power') return [
      ['Battery peak', V.format.format(data.batteryPeakDcKw) + ' kW DC'],
      ['BMS peak', V.format.format(data.bmsPeakDcKw) + ' kW DC'],
      ['Inverter peak', V.format.format(data.inverterPeakAcKw) + ' kW AC'],
      ['Inverter peak duration', data.inverterPeakSeconds + ' s']
    ];
    if (doc.kind === 'safety') return [
      ['Review finding', V.readable(data.status)], ['Damage', V.readable(data.damage)], ['Exposure', V.readable(data.exposure)]
    ];
    if (doc.kind === 'configuration') return [
      ['Compatibility', data.compatible ? 'Confirmed' : 'Failed'], ['Linked modules', data.module_ids.join(', ')]
    ];
    return [['Tax basis', data.tax_basis.replaceAll('-', ' ')], ['Resale quotation', V.money(data.quotes.resale?.amount, data.currency)],
      ['Recycling alternative', V.money(data.quotes.recycling?.amount, data.currency)]];
  }

  function evidenceComparisons(view, path) {
    return view.result.reasons.filter(reason => reason.code.startsWith('CONFLICTING_')).map(reason => {
      const candidates = view.evidence.filter(doc => reason.evidence_ids.includes(doc.id));
      const kind = candidates[0].kind;
      const cards = candidates.map(doc => h('article', { class: 'evidence-card' },
        h('h3', {}, doc.data.source_ref || doc.filename),
        h('p', { class: 'muted' }, V.date(doc.observed_at) + ' · ' + doc.username),
        V.definitions(comparisonFields(doc)),
        h('div', { class: 'actions' }, action('Review source', '#source-' + doc.id))));
      const review = session.role === 'engineer' ? F.formOf('Record reconciliation', F.grid(
        F.field('retained_id', 'Source to retain', { options: [['', 'Choose a source'], ...candidates.map(doc => [doc.id, doc.filename])], required: true }),
        F.field('reason', 'Documented reconciliation basis', { required: true, type: 'textarea', wide: true, maxlength: 500 })
      ), async values => {
        await api(path + '/resolve-evidence', { ...values, kind, revision: view.revision });
        await open('asset', view.asset.id, 'Evidence reconciled. Both sources remain available for audit.');
      }) : h('p', { class: 'muted' }, 'A test engineer must reconcile the source records before the case can continue.');
      return V.section('Compare ' + F.typeLabels[kind].toLowerCase() + ' sources',
        h('div', { class: 'cards' }, cards), review);
    });
  }

  function assetDetail(view) {
    const { asset, result } = view;
    const path = assetPath(asset.id);
    const bank = h('div', { class: 'stack' });
    const showForm = (suggestion = null) => {
      const form = F.buildEvidence(view, session.role, async values => {
        await api(path + '/evidence', { revision: view.revision, ...values });
        await open('asset', asset.id, 'Evidence recorded. Check the refreshed assessment before the next action.');
      }, suggestion);
      if (form) bank.replaceChildren(form);
    };
    showForm();
    const link = id => {
      const doc = view.evidence.find(item => item.id === id);
      return h('a', { href: '#source-' + id }, 'View ' + (F.typeLabels[doc?.kind] || 'evidence'));
    };
    const cards = view.evidence.map(doc => {
      const source = path + '/evidence/' + doc.id;
      const localOcr = doc.kind === 'photo' && session.local_ocr && ['intake', 'engineer'].includes(session.role);
      const output = h('p', { class: 'notice', role: 'status', hidden: true });
      const ocr = localOcr ? F.button('Read label with local OCR', async event => {
        const button = event.currentTarget;
        button.disabled = true;
        output.hidden = false;
        output.textContent = 'Reading label…';
        try {
          const found = await api(source + '/ocr', {});
          showForm(found);
          output.textContent = Object.keys(found.fields).length ? 'Check the suggested fields in Add evidence. OCR does not confirm identity.' :
            'No supported label fields were recognized. Use the original image to transcribe manually.';
          if (Object.keys(found.fields).length) document.getElementById('capture-heading').scrollIntoView({ block: 'start' });
        } catch (error) { output.textContent = error.message; }
        finally { button.disabled = false; }
      }) : null;
      return h('article', { class: 'evidence-card', id: 'source-' + doc.id },
        h('div', { class: 'split' }, h('h3', {}, F.typeLabels[doc.kind]),
          V.tag(doc.current ? 'Current source' : doc.reconciled_to ? 'Excluded by reconciliation' : 'Superseded')),
        h('p', { class: 'muted' }, V.date(doc.observed_at) + ' · ' + doc.username),
        doc.data.source_ref ? h('p', {}, doc.data.source_ref) : null,
        doc.reconciled_to ? h('p', {}, h('a', { href: '#source-' + doc.reconciled_to }, 'View retained source'), ' · ',
          h('a', { href: '#audit-' + doc.resolution_event_id }, 'View reconciliation')) : null,
        doc.kind === 'photo' ? h('img', { src: source + '/preview', loading: 'lazy', alt: 'Uploaded battery label reference' }) : null,
        h('div', { class: 'actions' }, action('Original file', source), action('Normalized JSON', source + '/normalized'), ocr),
        output,
        V.detail('Captured fields and checksum', h('small', {}, 'SHA-256 ' + doc.sha256), h('pre', {}, JSON.stringify(doc.data, null, 2))));
    });
    const summary = view.previous_review;
    return h('div', { class: 'stack' },
      title(asset.id, V.readable(asset.level) + ' · ' + V.textValue(result.confirmed_identity?.model || asset.model),
        h('div', { class: 'actions' }, F.button('Back to register', () => open('assets')),
          F.button('Print technical summary', () => window.print()),
          action('Download technical passport', path + '/passport'))),
      h('p', { class: 'print-only' }, 'Internal technical record · ' + session.organization + ' / ' + session.site +
        ' · assessment ' + (result.assessment_id || 'preview') + ' · ' + V.date(result.assessment_timestamp)),
      V.section('Identity and provenance', V.definitions([
        ['Manufacturer', V.textValue(result.confirmed_identity?.manufacturer || asset.manufacturer)],
        ['Serial', V.textValue(result.confirmed_identity?.serial || asset.serial)],
        ['Chemistry', V.textValue(result.confirmed_identity?.chemistry || asset.chemistry)],
        ['Owner authorization', V.textValue(asset.authorization_ref)],
        ['Provenance', V.textValue(asset.provenance)],
        ['Parent pack', asset.parent_id ? F.button(asset.parent_id, () => open('asset', asset.parent_id), 'quiet') : 'None linked']
      ])),
      V.assessment(result, { evidenceLink: link }),
      ...evidenceComparisons(view, path),
      ...workflowActions(view, path),
      summary ? V.section(result.reviewer_status === 'REVIEWED' ? 'Recorded disposition' : 'Previous disposition', V.definitions([
        ['Decision', V.readable(summary.decision)], ['Approver', summary.approver], ['Date', V.date(summary.approved_at)],
        ['Scope', summary.scope], ['Conditions', summary.conditions], ['Basis', summary.basis]
      ])) : null,
      bank.childNodes.length ? h('section', { class: 'panel stack' }, h('h2', { id: 'capture-heading' }, 'Add evidence'), bank) : null,
      V.section('Evidence viewer', cards.length ? h('div', { class: 'stack' }, cards) : h('p', { class: 'muted' }, 'There are no source records for this asset.')),
      V.section('Decision and activity history',
        h('ol', { class: 'text-list' }, view.history.map(entry => h('li', { id: 'audit-' + entry.event_id }, V.readable(entry.kind.replaceAll('-', '_')) + ' · ' + entry.username + ' · ' +
          V.date(entry.happened_at), V.detail('Event details', h('pre', {}, JSON.stringify(entry.details, null, 2))))))));
  }

  function configuration(data) {
    const cards = data.procedures.map(entry => {
      const version = entry.rule.version;
      const verb = session.role === 'engineer' && !entry.reviewed ? 'review' :
        session.role === 'admin' && entry.reviewed && !entry.active ? 'activate' : null;
      const form = verb ? F.formOf(verb === 'review' ? 'Record engineering review' : 'Activate reviewed version',
        F.field('basis', 'Documented decision basis', { required: true, maxlength: 500 }), async values => {
          await api(apiRoot + '/procedures/' + encodeURIComponent(version) + '/' + verb, values);
          await open('configuration', null, 'Procedure event recorded.');
        }) : null;
      return h('article', { class: 'evidence-card stack' }, h('div', { class: 'split' }, h('h3', {}, version),
        V.tag(entry.active ? 'Active' : entry.reviewed ? 'Reviewed' : 'Draft', entry.active ? 'good' : 'neutral')),
      h('p', {}, entry.rule.source), entry.reviewed ? h('small', {}, entry.reviewed.by + ' · ' + entry.reviewed.basis) : null,
      V.detail('View versioned criteria', h('pre', {}, JSON.stringify(entry.rule, null, 2))), form);
    });
    const admin = session.role === 'admin';
    const draft = data.rule || data.procedures[0]?.rule;
    const editor = admin ? V.section('Draft a procedure revision', F.formOf('Save procedure draft', F.field('rule', 'Procedure JSON', {
      type: 'textarea', required: true, rows: 12, value: draft ? JSON.stringify({ ...draft, version: '', source: '' }, null, 2) : '',
      hint: 'Record a distinct version and source. An engineer must review it before activation.'
    }), async values => {
      let rule;
      try { rule = JSON.parse(values.rule); }
      catch { throw new Error('Enter valid procedure JSON.'); }
      await api(apiRoot + '/procedures', rule);
      await open('configuration', null, 'Draft saved for engineering review.');
    })) : null;
    const userManager = admin ? V.section('Site users',
      h('div', { class: 'stack' }, data.users.map(user => h('div', { class: 'split quote' },
        h('div', {}, h('strong', {}, user.username), h('small', {}, V.readable(user.role))),
        user.username === session.username ? V.tag('Current account') : !user.navigator_only ? V.tag('Shared pilot account') :
          F.button(user.enabled ? 'Disable' : 'Enable', async event => {
          const button = event.currentTarget;
          button.disabled = true;
          try {
            await api(apiRoot + '/users', { operation: 'set-enabled', username: user.username, enabled: !user.enabled });
            await open('configuration', null, 'Account status updated.');
          } catch (error) { button.parentElement.append(notice(error.message, true)); button.disabled = false; }
        })))),
      V.detail('Create site account', F.formOf('Create account', F.grid(
        F.field('username', 'New username', { required: true }),
        F.field('role', 'Role', { options: [['intake', 'Intake operator'], ['engineer', 'Test engineer'], ['reviewer', 'Approver'], ['admin', 'Administrator']] }),
        F.field('initial_password', 'Unique initial password', { required: true, type: 'password', minlength: 16, autocomplete: 'new-password' })
      ), async body => {
        await api(apiRoot + '/users', { ...body, operation: 'create' });
        await open('configuration', null, 'Account created. Share its initial password through your approved channel.');
      }))) : null;
    return h('div', { class: 'stack' }, title('Configuration', 'Manage the one fictional procedure and track how changes were reviewed.'),
      V.section('Procedure versions', cards.length ? h('div', { class: 'stack' }, cards) :
        h('p', { class: 'muted' }, 'No procedure is configured. Add a reviewed training procedure to assess batteries.')),
      editor, userManager,
      V.section('Configuration history', h('ul', { class: 'text-list' }, data.events.map(event => h('li', {},
        V.readable(event.kind.replaceAll('-', '_')) + ' · ' + event.username + ' · ' + V.date(event.happened_at))))));
  }

  navigation.addEventListener('click', event => {
    const target = event.target.closest('[data-page]');
    if (!target) return;
    if (target.dataset.page !== page) filters = { q: '', level: '', recommendation: '', offset: 0 };
    open(target.dataset.page);
  });
  document.getElementById('sign-out').addEventListener('click', async () => {
    try { await api('/api/logout', {}); login(); }
    catch (error) { if (error.status === 401) login(); else main.prepend(notice(error.message, true)); }
  });
  api(apiRoot + '/session').then(value => {
    setSession(value);
    const asset = new URL(location.href).searchParams.get('asset');
    return open(asset ? 'asset' : 'assets', asset);
  }).catch(error => login(error.status === 401 ? null : error.message));
})();
