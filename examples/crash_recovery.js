// simulates corrupted trailing bytes in wal and lossless recovery
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-ex2-'));
try {
  const db = new VaultStore(dir).open();
  db.set('checkpoint', 'durable');
  db.close();

  const wals = fs.readdirSync(dir).filter((f) => f.endsWith('.wal'));
  fs.appendFileSync(path.join(dir, wals[0]), Buffer.from([0xff, 0x00, 0x13]));

  const reopened = new VaultStore(dir).open();
  console.log('Recovered checkpoint:', reopened.get('checkpoint'));
  console.log('Active sequence:', reopened.stats().seq);
  reopened.close();
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
