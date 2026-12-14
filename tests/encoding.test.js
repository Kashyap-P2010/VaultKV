import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeVarint, readVarint, encodeU64LE, readU64LE } from '../src/encoding.js';


test('varint and u64le round-trip arbitrary boundary integers', () => {
  const enc = writeVarint(30000);
  const dec = readVarint(enc, 0);
  assert.equal(dec.value, 30000);
  assert.equal(readU64LE(encodeU64LE(987654321), 0), 987654321);
});
