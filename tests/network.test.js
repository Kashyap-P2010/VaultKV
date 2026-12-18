import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeFrame, FrameDecoder, FRAME_MAGIC } from '../src/protocol.js';


test('frame decoder handles 1-byte fragmentation and coalesced multi-frame packets', () => {
  assert.equal(FRAME_MAGIC, 0x564b);
  const f1 = encodeFrame(1, 'SET', { key: 'a', value: 'one' });
  const f2 = encodeFrame(2, 'GET', { key: 'a' });
  const combined = Buffer.concat([f1, f2]);
  const dec = new FrameDecoder();
  const parsed = [];
  for (let i = 0; i < combined.length; i++) {
    for (const pkt of dec.push(combined.subarray(i, i + 1))) parsed.push(pkt);
  }
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].reqId, 1);
  assert.equal(parsed[1].cmd, 'GET');
});
