import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { VaultStore } from './src/store.js';
import { IndexManager } from './src/index.js';
import { exportBundle, restoreBundle } from './src/backup.js';
import { verifyDirectory } from './src/cli.js';
import { createPlaygroundServer } from './src/web/http_playground.js';

const { version: VERSION } = JSON.parse(
  fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8')
);


function withTempStore(opts, fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-demo-'));
  const store = new VaultStore(dir, { flushThreshold: 2048, syncWrites: false, ...opts }).open();
  try {
    return fn(store, dir);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
}

async function runStorageAndCrashDemo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-crash-'));
  try {
    const db = new VaultStore(dir, { flushThreshold: 1024, syncWrites: false }).open();
    for (let i = 0; i < 400; i++) {
      db.set(`rec:${String(i).padStart(4, '0')}`, JSON.stringify({ n: i, ok: true }));
    }
    db.set('survivor', 'crc32-protected');
    db.close();

    const wals = fs.readdirSync(dir).filter((f) => f.endsWith('.wal')).sort();
    fs.appendFileSync(path.join(dir, wals[wals.length - 1]), Buffer.from([0xff, 0xaa, 0xbb, 0x13]));

    const reopened = new VaultStore(dir).open();
    const check = verifyDirectory(dir);
    console.log('\n[1] lsm skiplist + sstable + wal crash recovery:');
    console.log('  survivor key after torn tail:', reopened.get('survivor'));
    console.log('  integrity verify ok:', check.ok, 'sstables:', check.sstCount);
    reopened.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
  }
}

async function runMvccAndIndexDemo() {
  await withTempStore({}, async (db) => {
    const idx = new IndexManager(db).define('role', (d) => d.role);
    idx.putDocument('u:1', { name: 'Ada', role: 'admin' });
    idx.putDocument('u:2', { name: 'Linus', role: 'maintainer' });

    const snap = db.snapshot();
    db.transaction((tx) => {
      tx.put('ledger:main', '950');
    });

    console.log('\n[2] mvcc snapshot + optimistic tx + secondary index:');
    console.log('  snapshot sees ledger:main ->', snap.get('ledger:main'));
    console.log('  current ledger:main ->', db.get('ledger:main'));
    console.log('  index role=admin ->', JSON.stringify(idx.find('role', { eq: 'admin' })));
    snap.release();
  });
}

const PRESETS = {
  '1': ['lsm skiplist, sstable flush & wal crash recovery', runStorageAndCrashDemo],
  '2': ['mvcc snapshot isolation, transactions & secondary index', runMvccAndIndexDemo]
};

async function main() {
  if (process.argv.includes('--all')) {
    console.log(`vaultkv v${VERSION} demo`);
    for (const k of Object.keys(PRESETS)) await PRESETS[k][1]();
    return;
  }
  console.log(`vaultkv v${VERSION} interactive demo`);
}

main();
