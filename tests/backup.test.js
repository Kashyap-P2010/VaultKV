import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { safeUnlink } from '../src/fsutil.js';
import { exportBundle, readBundle, restoreBundle } from '../src/backup.js';


test('exportBundle and restoreBundle preserve keys and detect crc tampering', () => {
  const d1 = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-bk1-'));
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-bk2-'));
  const s1 = new VaultStore(d1, { syncWrites: false }).open();
  const s2 = new VaultStore(d2, { syncWrites: false }).open();
  try {
    s1.set('cfg:a', 'one');
    s1.set('cfg:b', 'two');
    const bp = path.join(d1, 'nested', 'snap.vkv.json');
    const info = exportBundle(s1, bp);
    assert.equal(info.count, 2);
    assert.equal(readBundle(bp).count, 2);

    const rest = restoreBundle(bp, s2);
    assert.equal(rest.restored, 2);
    assert.equal(s2.get('cfg:a'), 'one');
    assert.equal(s2.get('cfg:b'), 'two');

    const obj = JSON.parse(fs.readFileSync(bp, 'utf8'));
    obj.checksum ^= 0xff;
    fs.writeFileSync(bp, JSON.stringify(obj));
    assert.throws(() => restoreBundle(bp, s2), /CRC mismatch/);
    safeUnlink(bp);
    assert.equal(fs.existsSync(bp), false);
  } finally {
    s1.close();
    s2.close();
    fs.rmSync(d1, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
    fs.rmSync(d2, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
});
