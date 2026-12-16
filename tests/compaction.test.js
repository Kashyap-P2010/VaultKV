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

test('compaction preserves tombstones while lower level L2 holds stale value', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-tomb-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 4096, l0Trigger: 10 }).open();
    eng.put('ghost', 'old-value');
    eng.flush();
    eng.compactor.compactLevel(0);
    eng.compactor.compactLevel(1);
    eng._reloadTablesFromManifest();
    assert.equal(eng.stats().levels[2], 1);

    eng.del('ghost');
    eng.flush();
    eng.compactor.compactLevel(0);
    eng._reloadTablesFromManifest();
    assert.equal(eng.get('ghost'), null);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('reopening cleans stray temp files cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-tmp-'));
  try {
    fs.writeFileSync(path.join(dir, 'MANIFEST.json.tmp.999'), 'stale');
    const eng = new VaultEngine(dir).open();
    assert.equal(fs.existsSync(path.join(dir, 'MANIFEST.json.tmp.999')), false);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
