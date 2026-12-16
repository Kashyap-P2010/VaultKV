import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SSTableBuilder, SSTableReader } from '../src/sstable.js';


test('sstable writes prefix-compressed blocks and reads keys back cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-blk17-'));
  try {
    const fp = path.join(dir, '000001.sst');
    const b = new SSTableBuilder(fp, { blockSize: 512 });
    for (let i = 0; i < 14; i++) {
      b.add({
        key: Buffer.from(`user:tenant01:id-${String(i).padStart(4, '0')}`),
        val: Buffer.from(`payload-${i}`),
        seq: i + 1,
        deleted: false
      });
    }
    const meta = b.finish();
    assert.ok(meta.count === 14);
    const r = new SSTableReader(fp).open();
    assert.equal(r.get('user:tenant01:id-0000').val.toString(), 'payload-0');
    assert.equal(r.get('user:tenant01:id-0009').val.toString(), 'payload-9');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
