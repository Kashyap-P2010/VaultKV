import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BlockCache } from '../src/block_cache.js';


test('block cache promotes accessed keys and evicts lru', () => {
  const c = new BlockCache(1500);
  c.set('a', Buffer.alloc(600, 1));
  c.set('b', Buffer.alloc(600, 2));
  assert.equal(c.get('a').length, 600);
  c.set('c', Buffer.alloc(600, 3));
  assert.equal(c.get('b'), null);
  assert.equal(c.stats().evictions, 1);
  c.invalidatePrefix('a');
  assert.equal(c.stats().entries, 1);
});
