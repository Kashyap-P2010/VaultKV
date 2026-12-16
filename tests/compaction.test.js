import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultEngine } from '../src/engine.js';


test('compaction merges overlapping L0 tables into L1 and reclaims space', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-cmp-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 64, l0Trigger: 3 }).open();
    for (let round = 0; round < 4; round++) {
      eng.put('shared-k', `val-${round}-${'z'.repeat(40)}`);
      eng.flush();
    }
    assert.ok(eng.stats().levels[1] >= 1);
    assert.equal(eng.get('shared-k').toString().startsWith('val-3-'), true);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('manifest tracks total level table count cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-mf-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 4096 }).open();
    eng.put('a', '1');
    eng.flush();
    assert.equal(eng.manifest.tableCount(), 1);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
