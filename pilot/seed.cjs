'use strict';

const path = require('node:path');
const { existsSync, writeFileSync } = require('node:fs');
const { randomBytes } = require('node:crypto');
const { openDatabase, transaction } = require('./database.cjs');
const { roleNames, hashPassword } = require('./security.cjs');

const demoDirectory = path.resolve(process.cwd(), '.pilot-data');
const syntheticPolicy = Object.freeze({
  revision: 'PILOT-LFP-01-v1',
  description: 'Synthetic retired fleet pack workflow',
  chemistry: 'LFP',
  model: 'DEMO reference LFP battery',
  maxEvidenceAgeDays: 30,
  currency: 'INR',
  weightBasis: 'net-kg',
  contractModel: 'sale',
  taxBasis: 'excludes-tax'
});

function seedAccounts(db) {
  const definitions = [
    { organization: 'fleet-demo', site: 'receiving', name: 'Fleet demonstration site', prefix: 'fleet', roles: Object.keys(roleNames) },
    { organization: 'other-demo', site: 'receiving', name: 'Independent demonstration site', prefix: 'other', roles: ['intake', 'audit'] },
    { organization: 'fleet-demo', site: 'secondary', name: 'Fleet secondary site', prefix: 'secondary', roles: ['intake', 'audit'] }
  ];
  return transaction(db, () => {
    if (db.prepare('SELECT count(*) AS n FROM accounts').get().n) {
      throw new Error('A pilot already exists in this directory. Choose a separate directory for new synthetic accounts.');
    }
    const createSite = db.prepare('INSERT INTO sites VALUES (?, ?, ?, ?)');
    const createUser = db.prepare('INSERT INTO accounts (username,organization_id,site_id,role,password_hash) VALUES (?,?,?,?,?)');
    return definitions.flatMap(({ organization, site, name, prefix, roles }) => {
      createSite.run(organization, site, name, JSON.stringify(syntheticPolicy));
      return roles.map(role => {
        const username = prefix + '-' + role;
        const password = randomBytes(18).toString('base64url');
        createUser.run(username, organization, site, role, hashPassword(password));
        return { username, password, organization, site, role };
      });
    });
  });
}

function main() {
  const directory = path.resolve(process.env.LOOP_PILOT_DIR || demoDirectory);
  const credentials = path.join(directory, 'synthetic-accounts.json');
  if (existsSync(credentials)) throw new Error('The synthetic account file already exists.');
  const previousMode = process.umask(0o077);
  const db = openDatabase(directory);
  try {
    const accounts = seedAccounts(db);
    writeFileSync(credentials, JSON.stringify(accounts, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    console.log('Synthetic pilot accounts written to ' + credentials);
  } finally {
    db.close();
    process.umask(previousMode);
  }
}

if (require.main === module) {
  try { main(); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { demoDirectory, seedAccounts, syntheticPolicy };
