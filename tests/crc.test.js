import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from '../src/crc32.js';
import { ChecksumError } from '../src/errors.js';


test('crc32 detects single bit flips cleanly', () => {
  const raw = Buffer.from('vaultkv-frame');
  const sum = crc32(raw);
  raw[0] ^= 1;
  assert.notEqual(crc32(raw), sum);
  const err = new ChecksumError(4, sum, crc32(raw));
  assert.equal(err.code, 'ERR_CHECKSUM');
});
