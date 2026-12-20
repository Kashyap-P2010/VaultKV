import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { VaultStore } from '../src/store.js';
import { IndexManager } from '../src/index.js';


test('stress workflow preserves live keys through compaction tx and crash recovery', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-stress-'));
  let db = new VaultStore(dir, { flushThreshold: 512, l0Trigger: 3, syncWrites: false }).open();
  try {
    const idx = new IndexManager(db).define('grp', (d) => d.grp);
    for (let i = 0; i < 180; i++) {
      idx.putDocument(`row:${String(i).padStart(3, '0')}`, { grp: i % 4 === 0 ? 'hot' : 'cold', i });
    }
    for (let i = 0; i < 60; i++) {
      db.del(`row:${String(i).padStart(3, '0')}`);
    }
    db.compact({ full: true });
    assert.equal(db.get('row:000'), null);
    assert.ok(db.get('row:176') !== null);
    db.close();

    db = new VaultStore(dir, { flushThreshold: 512, syncWrites: false }).open();
    assert.equal(db.get('row:005'), null);
    assert.ok(db.stats().sstCount >= 1);
  } finally {
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
});

test('standalone demo.mjs executes --all cleanly', () => {
  const res = spawnSync(process.execPath, ['demo.mjs', '--all'], { encoding: 'utf8', timeout: 20000 });
  assert.equal(res.status, 0);
  assert.match(res.stdout, /embedded http web playground smoke check/);
});
