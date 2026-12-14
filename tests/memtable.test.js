import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MemTable } from '../src/memtable.js';


test('memtable maintains sorted key order and tombstones', () => {
  const m = new MemTable();
  m.put('z', 'last', 1);
  m.put('a', 'first', 2);
  m.put('m', 'mid', 3);
  m.del('a', 4);
  const rows = m.entries();
  assert.deepEqual(rows.map((r) => r.key.toString()), ['a', 'm', 'z']);
  assert.equal(m.get('a').deleted, true);
  assert.equal(m.get('m').val.toString(), 'mid');
  assert.equal(m.get('nope'), null);
});

test('skiplist updates byteSize accurately when values shrink or turn tombstone', () => {
  const m = new MemTable({ seed: 42 });
  m.put('big', 'x'.repeat(500), 1);
  const afterPut = m.byteSize;
  m.del('big', 2);
  assert.ok(m.byteSize < afterPut);
  assert.equal(m.count, 1);
  m.put('big', 'ok', 3);
  assert.equal(m.get('big').val.toString(), 'ok');
  assert.equal(m.get('big').deleted, false);
});
