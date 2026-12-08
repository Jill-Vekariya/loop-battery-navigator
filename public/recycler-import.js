(function (root) {
  'use strict';

  const columns = Object.freeze({
    lot_id: 'id', lot_name: 'name', supplier_ref: 'supplier', chemistry: 'chemistry',
    received_kg: 'receivedKg', expected_assets: 'expectedAssets', receiving_ref: 'intakeRef',
    lot_review_ref: 'segregationRef'
  });
  const required = Object.keys(columns).filter(name => name !== 'lot_review_ref');
  const maxRows = 150;

  function parseRows(source, rowLimit = maxRows) {
    const body = source.replace(/^\ufeff/, '');
    const rows = [];
    let row = [];
    let value = '';
    let quoted = false;
    let closed = false;
    function addField() {
      row.push(value);
      value = '';
      closed = false;
    }
    function addRow() {
      addField();
      if (row.some(cell => cell.trim())) {
        rows.push(row);
        if (rows.length > rowLimit + 1) throw new Error('Use at most ' + rowLimit + ' data rows per CSV file.');
      }
      row = [];
    }

    for (let index = 0; index < body.length; index++) {
      const character = body[index];
      if (quoted) {
        if (character === '"' && body[index + 1] === '"') {
          value += '"';
          index++;
        } else if (character === '"') {
          quoted = false;
          closed = true;
        } else {
          value += character;
        }
      } else if (character === ',') {
        addField();
      } else if (character === '\r' || character === '\n') {
        addRow();
        if (character === '\r' && body[index + 1] === '\n') index++;
      } else if (character === '"' && value === '' && !closed) {
        quoted = true;
      } else if (closed || character === '"') {
        throw new Error('A quoted field is malformed. Export the template as a comma-delimited CSV.');
      } else {
        value += character;
      }
    }
    if (quoted) throw new Error('A quoted field was not closed.');
    addRow();
    return rows;
  }

  function parseIntakeCsv(source, additionalColumns = {}) {
    const acceptedColumns = { ...columns, ...additionalColumns };
    const [header = [], ...rows] = parseRows(source);
    const names = header.map(name => name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new Error('The CSV contains repeated column names.');
    const unknown = names.filter(name => !Object.hasOwn(acceptedColumns, name));
    const missing = required.filter(name => !names.includes(name));
    if (unknown.length) throw new Error('Unsupported CSV columns. Use the intake template.');
    if (missing.length) throw new Error('Missing required columns. ' + missing.join(', ') + '.');
    if (!rows.length) throw new Error('The CSV contains headers without lot records.');
    return rows.map((row, index) => {
      const line = index + 2;
      if (row.length !== names.length) return { row: line, error: 'The number of cells does not match the header.' };
      const values = Object.fromEntries(names.map((name, i) => [acceptedColumns[name], row[i].trim()]));
      return { row: line, values };
    });
  }

  function csv(matrix) {
    return '\ufeff' + matrix.map(row => row.map(value => {
      let cell = value === null || value === undefined ? '' : String(value);
      // Worksheet applications may interpret quoted text as a formula.
      if (typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(cell)) cell = "'" + cell;
      return '"' + cell.replaceAll('"', '""') + '"';
    }).join(',')).join('\r\n') + '\r\n';
  }

  const api = Object.freeze({ parseRows, parseIntakeCsv, csv, template: Object.keys(columns).join(',') + '\r\n' });
  root.LoopRecyclerImport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
