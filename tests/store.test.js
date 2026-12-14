import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';


test('store basic put get and delete persistence', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-01-'));
  try {
    const db = new VaultStore(dir).open();
    db.set('alpha', 'one');
    db.set('beta', 'two');
    db.set('empty', '');
    assert.equal(db.get('alpha'), 'one');
    assert.equal(db.get('empty'), '');
    assert.equal(db.get('missing'), null);
    assert.deepEqual(db.keys(), ['alpha', 'beta', 'empty']);
    assert.equal(db.del('alpha'), true);
    assert.equal(db.del('alpha'), false);
    db.close();

    const reopened = new VaultStore(dir).open();
    assert.equal(reopened.get('beta'), 'two');
    assert.equal(reopened.get('alpha'), null);
    reopened.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('store rejects operations before open', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-01b-'));
  try {
    const db = new VaultStore(dir);
    assert.throws(() => db.get('k'), /not open/i);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('wal replays multiline values and checkpoints', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-02-'));
  try {
    const db = new VaultStore(dir).open();
    db.set('doc', 'line1\nline2');
    db.close();

    const reopened = new VaultStore(dir).open();
    assert.equal(reopened.get('doc'), 'line1\nline2');
    reopened.checkpoint();
    assert.equal(fs.statSync(path.join(dir, 'kv.wal.log')).size, 0);
    reopened.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
