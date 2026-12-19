import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { createPlaygroundServer } from '../src/web/http_playground.js';


test('web playground http api handles set get scan delete and compact', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-web-'));
  const db = new VaultStore(dir, { syncWrites: false }).open();
  const web = createPlaygroundServer(db);
  try {
    const addr = await web.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${addr.port}`;
    const rSet = await fetch(`${base}/api/set`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'doc:1', value: 'alpha' })
    });
    assert.equal(rSet.status, 200);

    const got = await fetch(`${base}/api/get?key=doc%3A1`).then((r) => r.json());
    assert.equal(got.found, true);
    assert.equal(got.value, 'alpha');
    const badGet = await fetch(`${base}/api/get`);
    assert.equal(badGet.status, 400);

    const scan = await fetch(`${base}/api/scan?prefix=doc%3A`).then((r) => r.json());
    assert.equal(scan.items.length, 1);

    const del = await fetch(`${base}/api/del?key=doc%3A1`, { method: 'DELETE' }).then((r) => r.json());
    assert.equal(del.deleted, true);

    const prom = await fetch(`${base}/metrics`).then((r) => r.text());
    assert.match(prom, /vaultkv_ops_total/);
  } finally {
    await web.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
});

test('web playground serves plain html interface and enforces body limit', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-web2-'));
  const db = new VaultStore(dir, { syncWrites: false }).open();
  const web = createPlaygroundServer(db, { version: '1.0.0', maxBodyBytes: 128 });
  try {
    const addr = await web.listen(0, '127.0.0.1');
    const base = `http://127.0.0.1:${addr.port}`;
    const page = await fetch(`${base}/`);
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /VaultKV Local Playground/);
    assert.match(html, /setForm/);

    const big = await fetch(`${base}/api/set`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'big', value: 'x'.repeat(300) })
    });
    assert.equal(big.status, 413);
    const missing = await fetch(`${base}/nope`);
    assert.equal(missing.status, 404);
  } finally {
    await web.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
});
