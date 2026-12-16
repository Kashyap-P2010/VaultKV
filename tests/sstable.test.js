import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SSTableBuilder, SSTableReader } from '../src/sstable.js';
import { BlockCache } from '../src/block_cache.js';


test('sstable builds prefix-compressed blocks and resolves restart boundaries', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-blk-'));
  try {
    const fp = path.join(dir, '000001.sst');
    const b = new SSTableBuilder(fp, { blockSize: 512 });
    for (let i = 0; i < 65; i++) {
      b.add({
        key: Buffer.from(`user:tenant01:id-${String(i).padStart(4, '0')}`),
        val: Buffer.from(`payload-value-${i}`),
        seq: i + 1,
        deleted: i === 29
      });
    }
    const meta = b.finish();
    assert.ok(meta.blockCount >= 2);

    const cache = new BlockCache(64 * 1024);
    const r = new SSTableReader(fp, { cache }).open();
    assert.equal(r.get('user:tenant01:id-0000').val.toString(), 'payload-value-0');
    assert.equal(r.get('user:tenant01:id-0015').val.toString(), 'payload-value-15');
    assert.equal(r.get('user:tenant01:id-0016').val.toString(), 'payload-value-16');
    assert.equal(r.get('user:tenant01:id-0029').deleted, true);
    assert.equal(r.get('user:tenant01:id-0064').val.toString(), 'payload-value-64');
    assert.equal(r.get('user:tenant01:id-0015z'), null);
    assert.ok(cache.stats().hits >= 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('block cache respects byte budget and tracks evictions', () => {
  const cache = new BlockCache(2048);
  cache.set('b1', Buffer.alloc(1000, 1));
  cache.set('b2', Buffer.alloc(1000, 2));
  assert.equal(cache.get('b1').length, 1000);
  cache.set('b3', Buffer.alloc(500, 3));
  assert.equal(cache.stats().evictions, 1);
  assert.equal(cache.get('b2'), null);
});

test('sstable detects byte tampering via crc verification', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-tamp-'));
  let fp = null;
  try {
    fp = path.join(dir, '000001.sst');
    const b = new SSTableBuilder(fp);
    b.add({ key: Buffer.from('a'), val: Buffer.from('1'), seq: 1, deleted: false });
    b.finish();
    const raw = fs.readFileSync(fp);
    raw[2] ^= 0x7f;
    fs.writeFileSync(fp, raw);
    assert.throws(() => new SSTableReader(fp).open(), /CRC mismatch/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
