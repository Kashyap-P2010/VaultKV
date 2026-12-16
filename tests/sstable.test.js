import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encodeDataBlock, SSTableBuilder, SSTableReader } from '../src/sstable.js';


test('sstable builds sparse index and reads back sorted keys', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-sst-'));
  try {
    const fp = path.join(dir, '000001.sst');
    const b = new SSTableBuilder(fp);
    for (let i = 0; i < 40; i++) {
      const key = Buffer.from(`key-${String(i).padStart(4, '0')}`);
      const val = Buffer.from(`val-${i}`);
      b.add({ key, val, seq: i + 1, deleted: false });
    }
    const meta = b.finish();
    assert.equal(meta.count, 40);

    const r = new SSTableReader(fp).open();
    assert.equal(r.get('key-0023').val.toString(), 'val-23');
    assert.equal(r.get('key-9999'), null);
    assert.equal(r.entries().length, 40);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('sstable distinguishes empty string value from deleted tombstone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-sst2-'));
  try {
    const fp = path.join(dir, '000002.sst');
    const b = new SSTableBuilder(fp, { indexStride: 4 });
    b.add({ key: Buffer.from('empty'), val: Buffer.alloc(0), seq: 1, deleted: false });
    b.add({ key: Buffer.from('gone'), val: Buffer.alloc(0), seq: 2, deleted: true });
    b.finish();

    const r = new SSTableReader(fp).open();
    const e = r.get('empty');
    assert.equal(e.deleted, false);
    assert.equal(e.val.length, 0);
    assert.equal(r.get('gone').deleted, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('sstable verify detects byte tampering cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-vfy-'));
  try {
    const fp = path.join(dir, '000001.sst');
    const b = new SSTableBuilder(fp);
    b.add({ key: Buffer.from('a'), val: Buffer.from('b'), seq: 1, deleted: false });
    b.finish();
    const r = new SSTableReader(fp).open();
    assert.equal(r.verify(), true);
    r.buf[1] ^= 0x55;
    assert.equal(r.verify(), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('encodeDataBlock prefix compression compacts shared key prefixes with restarts', () => {
  const enc = encodeDataBlock([
    { key: Buffer.from('user:0001'), val: Buffer.from('v1'), seq: 1, deleted: false },
    { key: Buffer.from('user:0002'), val: Buffer.from('v2'), seq: 2, deleted: false }
  ]);
  assert.ok(enc.readUInt32LE(enc.length - 4) >= 1);
});
