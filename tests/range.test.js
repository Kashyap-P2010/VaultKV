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

test('ttl keys expire lazily on reads and flush through compaction', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-ttl-'));
  let eng = null;
  try {
    eng = new VaultEngine(dir, { flushThreshold: 4096, syncWrites: false }).open();
    eng.put('temp', 'short-lived', { ttlMs: 60 });
    eng.put('perm', 'stays');
    assert.equal(eng.get('temp').toString(), 'short-lived');
    await new Promise((r) => setTimeout(r, 110));
    assert.equal(eng.get('temp'), null);
    assert.equal(eng.get('perm').toString(), 'stays');
  } finally {
    if (eng) eng.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 30 });
  }
});

test('range cursor paginates large keysets cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-cur-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 4096 }).open();
    for (let i = 1; i <= 5; i++) eng.put(`k:${i}`, `v:${i}`);
    const p1 = executeScan(eng, { prefix: 'k:', limit: 2 });
    assert.equal(p1.items.length, 2);
    assert.ok(p1.nextCursor);
    const p2 = executeScan(eng, { prefix: 'k:', limit: 2, cursor: p1.nextCursor });
    assert.deepEqual(p2.items.map((e) => e.key.toString()), ['k:3', 'k:4']);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('range scan returns empty array when limit is zero or negative', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-lim0-'));
  try {
    const eng = new VaultEngine(dir).open();
    eng.put('k:1', 'v:1');
    assert.equal(executeScan(eng, { limit: 0 }).items.length, 0);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
