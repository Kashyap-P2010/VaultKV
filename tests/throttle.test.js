import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TokenBucket } from '../src/throttle.js';


test('token bucket limits bursts and refills over time', () => {
  const tb = new TokenBucket({ capacity: 3, refillPerSec: 10, nowMs: 1000 });
  assert.equal(tb.tryConsume(2, 1000), true);
  assert.equal(tb.tryConsume(1, 1000), true);
  assert.equal(tb.tryConsume(1, 1000), false);
  assert.equal(tb.stats().throttledCount, 1);
  assert.equal(tb.tryConsume(1, 1200), true);
});
