import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';


test('cli demo subcommand executes cleanly', () => {
  const res = spawnSync(process.execPath, ['bin/vaultkv.js', 'demo'], { encoding: 'utf8', timeout: 15000 });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /Demo complete:/);
});

test('cli bench executes cleanly', () => {
  const res = spawnSync(process.execPath, ['bin/vaultkv.js', 'bench', '--ops', '150'], { encoding: 'utf8', timeout: 15000 });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /Bench ops=150/);
});
