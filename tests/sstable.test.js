import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SSTableBuilder, SSTableReader } from '../src/sstable.js';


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

test('sstable reader honors sparse bounds and tombstone boundaries accurately', () => {
  const sstSandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-sst-edge-'));
  try {
    const tablePath = path.join(sstSandboxDir, '000002.sst');
    const tableWriter = new SSTableBuilder(tablePath, { indexStride: 2 });
    tableWriter.add({ key: Buffer.from('acct:alpha'), val: Buffer.from('north'), seq: 10, deleted: false });
    tableWriter.add({ key: Buffer.from('acct:beta'), val: Buffer.alloc(0), seq: 11, deleted: true });
    tableWriter.add({ key: Buffer.from('acct:gamma'), val: Buffer.from('south'), seq: 12, deleted: false });
    const tableFooterMeta = tableWriter.finish();
    assert.ok(tableFooterMeta.sizeBytes > 24);
    const tableReader = new SSTableReader(tablePath).open();
    assert.equal(tableReader.get('acct:alpha').val.toString(), 'north');
    assert.equal(tableReader.get('acct:beta').deleted, true);
    assert.equal(tableReader.get('acct:omega'), null);
  } finally {
    fs.rmSync(sstSandboxDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
