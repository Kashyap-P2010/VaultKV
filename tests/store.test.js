import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';


test('binary wal stores arbitrary payloads and survives reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-03-'));
  try {
    const db = new VaultStore(dir).open();
    db.set('alpha', 'one');
    db.set('multi', 'a\nb\tc');
    assert.equal(db.get('alpha'), 'one');
    assert.equal(db.del('alpha'), true);
    db.close();

    const db2 = new VaultStore(dir).open();
    assert.equal(db2.get('alpha'), null);
    assert.equal(db2.get('multi'), 'a\nb\tc');
    assert.deepEqual(db2.keys(), ['multi']);
    db2.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('corrupted wal tail is truncated cleanly on reopen', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-03b-'));
  try {
    const db = new VaultStore(dir).open();
    db.set('good', 'value');
    db.close();

    const walName = fs.readdirSync(dir).find((f) => f.endsWith('.wal'));
    const walPath = path.join(dir, walName);
    fs.appendFileSync(walPath, Buffer.from([0x12, 0x00, 0x00, 0x00, 0xaa, 0xbb]));
    const db2 = new VaultStore(dir).open();
    assert.equal(db2.get('good'), 'value');
    db2.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('strict recovery throws on crc mismatch', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-03c-'));
  try {
    const db = new VaultStore(dir).open();
    db.set('k1', 'important');
    db.close();

    const walName = fs.readdirSync(dir).find((f) => f.endsWith('.wal'));
    const walPath = path.join(dir, walName);
    const raw = fs.readFileSync(walPath);
    raw[raw.length - 1] ^= 0xff;
    fs.writeFileSync(walPath, raw);

    assert.throws(() => new VaultStore(dir, { strictRecovery: true }).open(), /CRC mismatch/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('store stats track repaired wal bytes cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-05-'));
  try {
    const db = new VaultStore(dir).open();
    db.set('a', '1234');
    const st = db.stats();
    assert.equal(st.memCount, 1);
    assert.ok(st.walBytes > 0);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('store watch listener fires on put batch and delete events', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-watch-'));
  try {
    const db = new VaultStore(dir).open();
    const seen = [];
    const unsub = db.watch('acc:', (ev) => seen.push(ev.op + ':' + ev.key));
    db.set('acc:1', 'open');
    db.set('other', 'skip');
    db.del('acc:1');
    unsub();
    db.set('acc:2', 'after-unsub');
    assert.deepEqual(seen, ['PUT:acc:1', 'DEL:acc:1']);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('store activeSeq increments monotonically across operations', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-seq-'));
  try {
    const db = new VaultStore(dir).open();
    const s0 = db.activeSeq;
    db.set('k', 'v');
    assert.equal(db.activeSeq, s0 + 1);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
