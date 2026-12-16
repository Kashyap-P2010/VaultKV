import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Manifest } from '../src/manifest.js';


test('manifest persists added sstables atomically across reload', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-mf0-'));
  try {
    const m = new Manifest(dir);
    m.load();
    m.addTable(0, { id: 1, minKey: Buffer.from('a'), maxKey: Buffer.from('z'), count: 3, sizeBytes: 64 });
    const m2 = new Manifest(dir);
    m2.load();
    assert.equal(m2.allTableIds().has(1), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
