import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeSortedEntries } from '../src/merge_iter.js';


test('mergeSortedEntries picks highest seq across streams and optionally drops tombstones', () => {
  const a = [{ key: Buffer.from('k1'), val: Buffer.from('v1'), seq: 1, deleted: false }];
  const b = [{ key: Buffer.from('k1'), val: Buffer.alloc(0), seq: 5, deleted: true }];
  assert.equal(mergeSortedEntries([a, b], { dropTombstones: false }).length, 1);
  assert.equal(mergeSortedEntries([a, b], { dropTombstones: true }).length, 0);
});
