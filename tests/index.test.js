import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { IndexManager } from '../src/index.js';


test('index manager stores and queries secondary index entries', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-i1-'));
  try {
    const db = new VaultStore(dir).open();
    const idx = new IndexManager(db).define('role', (d) => d.role);
    idx.putDocument('u1', { role: 'admin' });
    idx.putDocument('u2', { role: 'viewer' });
    const res = idx.find('role', { eq: 'admin' });
    assert.equal(res.length, 1);
    assert.equal(res[0].key, 'u1');
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('index find supports prefix matching', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-i2-'));
  try {
    const db = new VaultStore(dir).open();
    const idx = new IndexManager(db).define('email', (d) => d.email);
    idx.putDocument('u1', { email: 'alice@example.com' });
    idx.putDocument('u2', { email: 'bob@corp.com' });
    assert.equal(idx.find('email', { prefix: 'alice' }).length, 1);
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
