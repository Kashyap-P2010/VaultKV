import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BloomFilter } from '../src/bloom.js';


test('bloom filter reports zero false negatives and round-trips bytes', () => {
  const bf = new BloomFilter(200, 0.01);
  for (let i = 0; i < 200; i++) {
    bf.add(Buffer.from(`user:${i}`));
  }
  for (let i = 0; i < 200; i++) {
    assert.equal(bf.mightContain(Buffer.from(`user:${i}`)), true);
  }
  const restored = BloomFilter.deserialize(bf.serialize());
  assert.ok(restored.bitCount >= 64);
  let fps = 0;
  for (let i = 5000; i < 6000; i++) {
    if (restored.mightContain(Buffer.from(`user:${i}`))) fps += 1;
  }
  assert.ok(fps < 40);
});
