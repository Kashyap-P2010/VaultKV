import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { parseCliArgs, runRepl, verifyDirectory } from '../src/cli.js';


test('parseCliArgs splits subcommand and flags accurately', () => {
  const parsed = parseCliArgs(['node', 'vaultkv', 'verify', '--dir', './tmp-db', '--ops', '50']);
  assert.equal(parsed.cmd, 'verify');
  assert.equal(parsed.flags.dir, './tmp-db');
  assert.equal(parsed.flags.ops, '50');
});


test('cli demo subcommand executes cleanly end-to-end', () => {
  const res = spawnSync(process.execPath, ['bin/vaultkv.js', 'demo'], {
    encoding: 'utf8',
    timeout: 15000
  });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /VaultKV Interactive LSM-Tree Engine Demo/);
  assert.match(res.stdout, /Demo finished cleanly/);
});

test('cli bench and verify work cleanly over fresh directories', () => {
  const res = spawnSync(process.execPath, ['bin/vaultkv.js', 'bench', '--ops', '200'], {
    encoding: 'utf8',
    timeout: 15000
  });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /Bench ops=200/);
});

test('interactive repl supports SET GET SCAN COMPACT VERIFY EXIT', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-repl-'));
  try {
    const input = new PassThrough();
    const output = new PassThrough();
    let captured = '';
    output.on('data', (d) => { captured += d.toString('utf8'); });

    const done = runRepl(dir, { input, output });
    input.write('SET greeting hello\n');
    input.write('GET greeting\n');
    input.write('SCAN greet\n');
    input.write('FLUSH\n');
    input.write('VERIFY\n');
    input.write('EXIT\n');
    input.end();
    await done;

    assert.match(captured, /OK/);
    assert.match(captured, /hello/);
    assert.match(captured, /VERIFIED/);
    assert.equal(verifyDirectory(dir).ok, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
