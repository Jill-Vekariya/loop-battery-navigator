'use strict';

const { readFileSync, mkdirSync, existsSync, lstatSync } = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const migrations = ['001.sql', '002-navigator.sql', '003-evidence-reconciliation.sql'];

function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function openDatabase(directory) {
  const root = path.resolve(directory);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const filename = path.join(root, 'pilot.sqlite');
  if (existsSync(filename) && (!lstatSync(filename).isFile() || lstatSync(filename).isSymbolicLink())) {
    throw new Error('Use a regular pilot database file in a dedicated private directory.');
  }
  const db = new DatabaseSync(filename);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL');
  try {
    transaction(db, () => {
      const current = db.prepare('PRAGMA user_version').get().user_version;
      if (current > migrations.length) throw new Error('The database was created by a newer pilot version.');
      for (let index = current; index < migrations.length; index++) {
        db.exec(readFileSync(path.join(__dirname, 'migrations', migrations[index]), 'utf8'));
        db.exec('PRAGMA user_version = ' + (index + 1));
      }
    });
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

module.exports = { openDatabase, transaction };
