import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { IndexManager } from '../src/index.js';


test('secondary index creates queries and cleans up on update or delete', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-idx-'));
  try {
    const db = new VaultStore(dir).open();
    const idx = new IndexManager(db).define('team', (d) => d.team).define('tags', (d) => d.tags);
    idx.putDocument('u:1', { name: 'Ada', team: 'core', tags: ['rust', 'node'] });
    idx.putDocument('u:2', { name: 'Grace', team: 'core', tags: ['compiler'] });

    assert.equal(idx.find('team', { eq: 'core' }).length, 2);
    assert.equal(idx.find('tags', { eq: 'node' }).length, 1);

    idx.putDocument('u:1', { name: 'Ada', team: 'infra', tags: ['go'] });
    assert.equal(idx.find('team', { eq: 'core' }).length, 1);
    assert.equal(idx.find('team', { eq: 'infra' }).length, 1);
    assert.equal(idx.find('tags', { eq: 'node' }).length, 0);

    assert.equal(idx.deleteDocument('u:2'), true);
    assert.equal(idx.find('team', { eq: 'core' }).length, 0);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('rebuild re-indexes existing stored documents from scratch', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-idx2-'));
  try {
    const db = new VaultStore(dir).open();
    db.set('item:1', JSON.stringify({ cat: 'books' }));
    db.set('item:2', JSON.stringify({ cat: 'music' }));
    const idx = new IndexManager(db).define('cat', (d) => d.cat);
    const total = idx.rebuild('item:');
    assert.equal(total, 2);
    assert.equal(idx.find('cat', { eq: 'music' })[0].key, 'item:2');
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('putDocument rejects empty primary key cleanly', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-idx3-'));
  try {
    const db = new VaultStore(dir).open();
    const idx = new IndexManager(db);
    assert.throws(() => idx.putDocument('', { a: 1 }), /key is required/);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
