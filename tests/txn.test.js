import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultEngine } from '../src/engine.js';
import { WriteBatch } from '../src/write_batch.js';
import { OP_BATCH } from '../src/wal.js';
import { VaultTransaction } from '../src/txn.js';


test('write batch commits multiple keys atomically across wal reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-batch-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 4096 }).open();
    assert.equal(OP_BATCH, 3);
    const b = new WriteBatch().put('a', '1').put('b', '2').del('a');
    eng.applyBatch(b);
    assert.equal(eng.get('a'), null);
    assert.equal(eng.get('b').toString(), '2');
    eng.close();

    const eng2 = new VaultEngine(dir, { flushThreshold: 4096 }).open();
    assert.equal(eng2.get('b').toString(), '2');
    eng2.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('mvcc snapshot isolates reads from subsequent mutations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-snap-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 4096 }).open();
    eng.put('counter', '10');
    const snap = eng.snapshot();
    eng.put('counter', '25');
    assert.equal(snap.get('counter').toString(), '10');
    assert.equal(eng.get('counter').toString(), '25');
    snap.release();
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('optimistic transaction detects concurrent modification conflicts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-tx-'));
  try {
    const eng = new VaultEngine(dir, { flushThreshold: 4096 }).open();
    eng.put('bal', '100');
    const snap = eng.snapshot();
    const tx = new VaultTransaction(eng, snap.seq);
    tx._snapId = snap.id;
    const cur = Number.parseInt(tx.get('bal').toString(), 10);
    eng.put('bal', '200');
    tx.put('bal', String(cur - 20));
    assert.throws(() => tx.commit(), /Write conflict/);
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('transaction reads own staged writes before commit', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-tx2-'));
  try {
    const eng = new VaultEngine(dir).open();
    const snap = eng.snapshot();
    const tx = new VaultTransaction(eng, snap.seq);
    tx._snapId = snap.id;
    tx.put('x', '42');
    assert.equal(tx.get('x').toString(), '42');
    tx.commit();
    assert.equal(eng.get('x').toString(), '42');
    eng.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('WriteBatch estimates byte footprint cleanly', () => {
  const b = new WriteBatch().put('hello', 'world').del('bye');
  assert.equal(b.estimatedBytes(), 13);
});
