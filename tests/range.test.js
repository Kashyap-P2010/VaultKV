import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultEngine } from '../src/engine.js';
import { executeScan } from '../src/range.js';


test('range scan supports prefix bounds and reverse iteration', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-rng-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 120 }).open();
    eng.put('user:01', 'alice');
    eng.put('user:02', 'bob');
    eng.flush();
    eng.put('user:03', 'carol');
    eng.put('order:01', 'ignored');
    eng.del('user:02');

    const fwd = executeScan(eng, { prefix: 'user:' });
    assert.deepEqual(fwd.items.map((x) => x.key.toString()), ['user:01', 'user:03']);

    const rev = executeScan(eng, { gte: 'user:01', lte: 'user:99', reverse: true });
    assert.deepEqual(rev.items.map((x) => x.key.toString()), ['user:03', 'user:01']);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
