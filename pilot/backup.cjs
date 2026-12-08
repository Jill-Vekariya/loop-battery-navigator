'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync, backup } = require('node:sqlite');
const { demoDirectory } = require('./seed.cjs');

async function backupPilot(sourceDirectory, targetDirectory) {
  const sourcePath = path.resolve(sourceDirectory, 'pilot.sqlite');
  const stat = fs.lstatSync(sourcePath);
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Use a regular pilot database file.');
  const root = path.resolve(targetDirectory);
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const destinationPath = path.join(root, 'pilot.sqlite');
  const fd = fs.openSync(destinationPath, 'wx', 0o600);
  fs.closeSync(fd);
  try {
    const source = new DatabaseSync(sourcePath, { readOnly: true });
    try {
      await backup(source, destinationPath);
    } finally {
      source.close();
    }
    const snapshot = new DatabaseSync(destinationPath);
    try {
      snapshot.exec('DELETE FROM sessions; PRAGMA wal_checkpoint(TRUNCATE)');
      if (snapshot.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') {
        throw new Error('The backup failed integrity verification.');
      }
    } finally {
      snapshot.close();
    }
    return destinationPath;
  } catch (error) {
    fs.unlinkSync(destinationPath);
    throw error;
  }
}

if (require.main === module) {
  const target = process.argv[2];
  if (!target) {
    console.error('Pass a separate protected snapshot directory.');
    process.exitCode = 1;
  } else {
    backupPilot(process.env.LOOP_PILOT_DIR || demoDirectory, target)
      .then(destination => console.log('Verified pilot snapshot written to ' + destination))
      .catch(error => {
        console.error(error.message);
        process.exitCode = 1;
      });
  }
}

module.exports = { backupPilot };
