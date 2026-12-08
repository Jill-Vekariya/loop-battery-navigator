'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repository = path.resolve(__dirname, '..');
const publicDirectory = path.join(repository, 'public');
const failures = [];
const references = new Set();

const scripts = [
  'public/app.js', 'public/engine.js', 'public/recycler.js', 'public/recycler-engine.js', 'public/recycler-import.js', 'public/recycler-store.js',
  'public/navigator/assessment.js', 'public/navigator/scenarios.js', 'public/navigator/fixtures.js', 'public/navigator/views.js', 'public/navigator/demo.js',
  'navigator/web/app.js', 'navigator/web/forms.js', 'scripts/serve.cjs', 'scripts/check.cjs', 'tests/engine.test.cjs', 'tests/recycler.test.cjs'
];
for (const relative of scripts) {
  const result = spawnSync(process.execPath, ['--check', path.join(repository, relative)], { encoding: 'utf8' });
  if (result.error || result.status !== 0) failures.push('Syntax check failed for ' + relative + ': ' + (result.error?.message || result.stderr.trim()));
}

function publicFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? publicFiles(file) : entry.isFile() ? [file] : [];
  });
}

function checkReference(source, reference) {
  const value = reference.trim().replace(/&amp;/g, '&');
  if (!value || value.startsWith('#') || value.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(value)) return;
  let address;
  try { address = decodeURIComponent(value.split(/[?#]/, 1)[0]); }
  catch { failures.push('Malformed resource URL in ' + path.relative(repository, source) + ': ' + value); return; }
  if (!address) return;
  let target = address.startsWith('/') ? path.resolve(publicDirectory, '.' + address) : path.resolve(path.dirname(source), address);
  const relative = path.relative(publicDirectory, target);
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith('..' + path.sep)) {
    failures.push('Resource leaves public/: ' + value + ' in ' + path.relative(repository, source));
    return;
  }
  try {
    if (fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
    if (!fs.statSync(target).isFile()) throw new Error('Not a regular file');
    references.add(path.relative(publicDirectory, target));
  } catch {
    failures.push('Missing local resource ' + value + ' referenced by ' + path.relative(repository, source));
  }
}

for (const source of publicFiles(publicDirectory)) {
  const extension = path.extname(source).toLowerCase();
  if (!['.html', '.css', '.js'].includes(extension)) continue;
  const text = fs.readFileSync(source, 'utf8');
  if (extension === '.html') {
    for (const match of text.matchAll(/\b(?:src|href|poster)\s*=\s*(["'])(.*?)\1/gi)) checkReference(source, match[2]);
  }
  if (extension === '.css' || extension === '.html') {
    for (const match of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)) checkReference(source, match[1] ?? match[2] ?? match[3]);
    for (const match of text.matchAll(/@import\s+(["'])(.*?)\1/gi)) checkReference(source, match[2]);
  }
  if (extension === '.js') {
    for (const match of text.matchAll(/\bfetch\s*\(\s*(["'])(.*?)\1/g)) checkReference(source, match[2]);
  }
}

const { assess } = require('../public/engine.js');
const expectedRoutes = {
  'candidate.json': 'candidate',
  'photo-only.json': 'incomplete',
  'peak-power-mismatch.json': 'application_review',
  'missing-efficiency.json': 'application_review'
};
for (const [filename, expected] of Object.entries(expectedRoutes)) {
  try {
    const input = JSON.parse(fs.readFileSync(path.join(repository, 'examples', filename), 'utf8'));
    if (!input.id?.startsWith('DEMO-')) throw new Error('Example records must use a synthetic DEMO- ID.');
    const result = assess(input);
    if (result.code !== expected) throw new Error('Expected ' + expected + ', received ' + result.code + '.');
    if (filename === 'missing-efficiency.json' && (result.metrics.continuousFit !== null || result.metrics.peakFit !== null)) {
      throw new Error('Missing efficiency must leave power-fit results unknown.');
    }
  } catch (error) { failures.push('Example check failed for ' + filename + ': ' + error.message); }
}

if (failures.length) {
  failures.forEach(message => console.error('FAIL ' + message));
  process.exitCode = 1;
} else {
  console.log('Syntax checks passed for the application, engine, runtime, and check scripts.');
  console.log('All ' + references.size + ' referenced local resources exist in public/.');
  console.log('All 4 import examples parse and produce their documented routes.');
}
