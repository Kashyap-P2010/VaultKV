import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  writeVarint, readVarint, encodeU64LE, readU64LE,
  encodeLengthPrefixed, decodeLengthPrefixed,
  encodeZigZag, decodeZigZag, compareCompositeKeys, sharedPrefixLen
} from '../src/encoding.js';


test('varint zigzag length-prefixed and composite key codecs round-trip cleanly', () => {
  const enc = writeVarint(30000);
  const dec = readVarint(enc, 0);
  assert.equal(dec.value, 30000);
  assert.equal(readU64LE(encodeU64LE(987654321), 0), 987654321);

  const lp = encodeLengthPrefixed(Buffer.from('vault-payload'));
  assert.equal(decodeLengthPrefixed(lp, 0).data.toString(), 'vault-payload');

  const zz = encodeZigZag(-425);
  assert.equal(decodeZigZag(zz, 0).value, -425);

  const cmp = compareCompositeKeys(Buffer.from('idx:a'), Buffer.from('01'), Buffer.from('idx:a'), Buffer.from('02'));
  assert.ok(cmp < 0);
  assert.equal(sharedPrefixLen(Buffer.from('usr:1'), Buffer.from('usr:2')), 4);
});
