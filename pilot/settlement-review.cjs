'use strict';

const { csv } = require('../public/recycler-import.js');
const { fail, validDay } = require('./workflow.cjs');

const pageSize = 25;
const dayMs = 86400000;
const toCents = amount => Math.round(amount * 100);

function rowFor(row, now) {
  const final = row.stage === 'closed' && row.finance_status === 'final';
  const comparable = final && row.quote_net !== null && row.finance_currency === row.quote_currency && row.finance_tax === row.quote_tax;
  const acceptedAt = row.accepted_at;
  return {
    id: row.lot_id, revision: row.revision, supplier: row.supplier, receivedAt: row.received_at,
    acceptedAt, acceptedKg: row.accepted_kg, weightDifferenceKg: row.weight_gap_kg,
    status: final ? 'final' : row.finance_status ?? 'awaiting', correctionPending: row.correction_pending === 1,
    daysOpen: final || !acceptedAt ? null : Math.max(0, Math.floor((Date.parse(now) - Date.parse(acceptedAt)) / dayMs)),
    quoteRef: row.quote_ref, quoteNet: row.quote_net, quoteCurrency: row.quote_currency, quoteTaxBasis: row.quote_tax,
    currency: final ? row.finance_currency : row.quote_currency,
    taxBasis: final ? row.finance_tax : row.quote_tax,
    finalizedAt: final ? row.finalized_at : null, settlementRef: final ? row.settlement_ref : null,
    finalNet: final ? row.actual_net : null,
    variance: comparable ? (toCents(row.actual_net) - toCents(row.quote_net)) / 100 : null,
    contribution: final ? row.actual_contribution : null
  };
}

function order(a, b) {
  const openFirst = Number(a.status === 'final') - Number(b.status === 'final');
  if (openFirst) return openFirst;
  const age = a.status === 'final'
    ? (b.finalizedAt ?? '').localeCompare(a.finalizedAt ?? '')
    : (a.acceptedAt ?? a.receivedAt).localeCompare(b.acceptedAt ?? b.receivedAt);
  return age || a.id.localeCompare(b.id);
}

function report(db, account, query, now, download = false) {
  const from = query.get('from') || null;
  const through = query.get('through') || null;
  if ((from && !validDay(from)) || (through && !validDay(through)) || (from && through && from > through)) {
    fail(400, 'Use a valid receiving date range in UTC.');
  }
  const offsetText = query.get('offset') ?? '0';
  if (!/^\d{1,5}$/.test(offsetText) || Number(offsetText) > 10000) fail(400, 'Invalid review page offset.');
  const offset = Number(offsetText);
  const records = db.prepare(`
    SELECT lot_id, revision, stage,
      json_extract(state, '$.lot.supplier') AS supplier,
      json_extract(state, '$.receipt.receivedAt') AS received_at,
      json_extract(state, '$.process.acceptedAt') AS accepted_at,
      json_extract(state, '$.process.acceptedKg') AS accepted_kg,
      json_extract(state, '$.lot.processing.weightDifferenceKg') AS weight_gap_kg,
      json_type(state, '$.processingCorrection') IS 'object' AS correction_pending,
      json_extract(state, '$.quote.quoteRef') AS quote_ref,
      json_extract(state, '$.quote.quoteNet') AS quote_net,
      json_extract(state, '$.quote.currency') AS quote_currency,
      json_extract(state, '$.quote.taxBasis') AS quote_tax,
      json_extract(state, '$.finance.status') AS finance_status,
      json_extract(state, '$.finance.at') AS finalized_at,
      json_extract(state, '$.finance.settlementRef') AS settlement_ref,
      json_extract(state, '$.finance.currency') AS finance_currency,
      json_extract(state, '$.finance.taxBasis') AS finance_tax,
      json_extract(state, '$.finance.actualNet') AS actual_net,
      json_extract(state, '$.finance.actualContribution') AS actual_contribution
    FROM lots
    WHERE organization_id = ? AND site_id = ? AND stage IN ('settlement', 'closed')
      AND (? IS NULL OR substr(json_extract(state, '$.receipt.receivedAt'), 1, 10) >= ?)
      AND (? IS NULL OR substr(json_extract(state, '$.receipt.receivedAt'), 1, 10) <= ?)
    LIMIT 10001
  `).all(account.organization_id, account.site_id, from, from, through, through);
  if (records.length > 10000) fail(409, 'Narrow the receiving dates to review at most 10,000 lots.');
  const rows = records.map(row => rowFor(row, now)).sort(order);
  const totals = { awaiting: 0, partial: 0, disputed: 0, final: 0, pendingCorrections: 0, missingComparableQuote: 0 };
  const byBasis = new Map();
  for (const row of rows) {
    totals[row.status]++;
    if (row.correctionPending) totals.pendingCorrections++;
    if (row.status !== 'final') continue;
    if (row.variance === null) totals.missingComparableQuote++;
    const key = JSON.stringify([row.currency, row.taxBasis]);
    if (!byBasis.has(key)) byBasis.set(key, {
      currency: row.currency, taxBasis: row.taxBasis, finalLots: 0, comparableLots: 0, costedLots: 0,
      finalNet: 0, comparableVariance: 0, recordedContribution: 0
    });
    const group = byBasis.get(key);
    group.finalLots++;
    group.finalNet += toCents(row.finalNet);
    if (row.variance !== null) {
      group.comparableLots++;
      group.comparableVariance += toCents(row.variance);
    }
    if (row.contribution !== null) {
      group.costedLots++;
      group.recordedContribution += toCents(row.contribution);
    }
  }
  if (download) {
    return csv([
      ['reviewed_at_utc', 'receiving_from_utc', 'receiving_through_utc', 'organization', 'site',
        'lot_id', 'revision', 'supplier', 'received_at_utc', 'accepted_at_utc', 'accepted_kg', 'dispatch_less_accepted_kg',
        'status', 'processing_correction_pending', 'days_open', 'quote_ref', 'quote_currency', 'quote_tax_basis',
        'quote_net', 'settlement_currency', 'settlement_tax_basis', 'finalized_at_utc', 'final_settlement_ref',
        'final_net', 'same_basis_variance', 'recorded_contribution'],
      ...rows.map(row => [
        now, from, through, account.organization_id, account.site_id, row.id, row.revision, row.supplier,
        row.receivedAt, row.acceptedAt, row.acceptedKg, row.weightDifferenceKg, row.status, row.correctionPending,
        row.daysOpen, row.quoteRef, row.quoteCurrency, row.quoteTaxBasis, row.quoteNet,
        row.status === 'final' ? row.currency : null, row.status === 'final' ? row.taxBasis : null, row.finalizedAt,
        row.settlementRef, row.finalNet, row.variance, row.contribution
      ])
    ]);
  }
  return {
    version: 'loop-settlement-review-v1', generatedAt: now, organization: account.organization_id, site: account.site_id,
    from, through, offset, pageSize, totalLots: rows.length, totals,
    financialByBasis: [...byBasis.values()].map(group => ({
      ...group, finalNet: group.finalNet / 100, comparableVariance: group.comparableLots ? group.comparableVariance / 100 : null,
      recordedContribution: group.costedLots ? group.recordedContribution / 100 : null
    })),
    rows: rows.slice(offset, offset + pageSize)
  };
}

module.exports = { report };
