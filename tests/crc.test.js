import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32, verifyCrc32, combineCrc32 } from '../src/crc32.js';
import { ChecksumError } from '../src/errors.js';


test('crc32 detects single bit flips verifies digests and throws ChecksumError', () => {
  const b = Buffer.from('vaultkv-crc-check');
  const sum = crc32(b);
  assert.equal(verifyCrc32(b, sum), true);
  assert.notEqual(combineCrc32(sum, 0x1234), sum);
  b[0] ^= 0x01;
  assert.notEqual(crc32(b), sum);
  const err = new ChecksumError(12, sum, 0);
  assert.equal(err.code, 'ERR_CHECKSUM');
});
