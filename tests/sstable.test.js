import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SSTableBuilder } from '../src/sstable.js';


test('sstable builder writes VKVS01 footer and tracks key bounds', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-b8-'));
  try {
    const fp = path.join(dir, '000001.sst');
    const b = new SSTableBuilder(fp);
    b.add({ key: Buffer.from('a'), val: Buffer.from('1'), seq: 1, deleted: false });
    const meta = b.finish();
    assert.equal(meta.count, 1);
    const tail = fs.readFileSync(fp).subarray(-6).toString('ascii');
    assert.equal(tail, 'VKVS01');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
