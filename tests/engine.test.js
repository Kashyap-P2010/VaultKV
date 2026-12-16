import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultEngine } from '../src/engine.js';


test('engine flushes memtable to sstable and recovers from disk', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-eng-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 256 }).open();
    for (let i = 0; i < 20; i++) {
      eng.put(`k-${String(i).padStart(3, '0')}`, 'v'.repeat(30));
    }
    assert.ok(eng.stats().sstCount >= 1);
    eng.del('k-005');
    assert.equal(eng.get('k-005'), null);
    assert.equal(eng.get('k-010').toString(), 'v'.repeat(30));
    eng.close();

    const eng2 = new VaultEngine(dir, { flushThreshold: 256 }).open();
    assert.equal(eng2.get('k-005'), null);
    assert.equal(eng2.get('k-019').toString(), 'v'.repeat(30));
    eng2.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('engine leverages bloom filters to skip missing key reads', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-eng2-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 128 }).open();
    for (let i = 0; i < 12; i++) {
      eng.put(`item:${i}`, 'hello-world-payload');
    }
    eng.flush();
    for (let i = 0; i < 15; i++) {
      assert.equal(eng.get(`missing:${i}`), null);
    }
    assert.ok(eng.stats().bloomSkips >= 10);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('engine stats report blockCache hits and hitRate', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-bc-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 64 }).open();
    eng.put('alpha', 'x'.repeat(100));
    const firstVal = eng.get('alpha');
    assert.equal(firstVal.length, 100);
    assert.equal(eng.get('alpha').length, 100);
    const st = eng.stats();
    assert.ok(st.blockCache.hits >= 1);
    assert.ok(st.blockCache.hitRate > 0);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
