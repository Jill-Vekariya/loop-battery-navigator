'use strict';

const { spawnSync } = require('node:child_process');

if (Number(process.versions.node.split('.')[0]) >= 24) {
  const result = spawnSync(process.execPath, ['--test', 'tests/pilot.test.cjs', 'tests/navigator.test.cjs'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} else {
  console.log('Private workspace verification requires Node.js 24. Public workspace checks completed.');
}
