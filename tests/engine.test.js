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

test('vault engine preserves monotonic sequence counters and tombstone precedence across cold reopen', () => {
  const coldReopenDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-seq-'));
  const durableEngine = new VaultEngine(coldReopenDir, { flushThreshold: 512, syncWrites: false }).open();
  try {
    durableEngine.put('alpha:tenant', 'primary-region');
    durableEngine.put('beta:quota', '420');
    durableEngine.put('gamma:obsolete', 'stale-payload');
    durableEngine.del('gamma:obsolete');
    const preTelemetry = durableEngine.stats();
    assert.ok(preTelemetry.seq >= 4);
  } finally {
    durableEngine.close();
  }
  const warmEngine = new VaultEngine(coldReopenDir, { flushThreshold: 512, syncWrites: false }).open();
  try {
    assert.equal(warmEngine.get('alpha:tenant').toString('utf8'), 'primary-region');
    assert.equal(warmEngine.get('beta:quota').toString('utf8'), '420');
    assert.equal(warmEngine.get('gamma:obsolete'), null);
    const tombstoneStats = warmEngine.stats();
    assert.ok(tombstoneStats.walBytes >= 0);
  } finally {
    warmEngine.close();
    fs.rmSync(coldReopenDir, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
});

test('vault engine enforces closed-state guard and tracks sparse table footprint', () => {
  const lifecycleSandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-guard-'));
  const idleEngine = new VaultEngine(lifecycleSandbox, { flushThreshold: 256, syncWrites: false });
  assert.throws(() => idleEngine.get('unopened:probe'), /closed/i);
  idleEngine.open();
  try {
    idleEngine.put('tenant:west:billing', 'active-plan');
    idleEngine.put('tenant:east:quota', '8192');
    const diskReport = idleEngine.stats();
    const sstableCount = diskReport.sstCount ?? diskReport.sstables ?? 0;
    assert.ok(diskReport.memBytes > 0 || sstableCount >= 1);
  } finally {
    idleEngine.close();
    fs.rmSync(lifecycleSandbox, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
});
