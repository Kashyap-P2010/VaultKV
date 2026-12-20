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

function runBackupAndCompactDemo() {
  withTempStore({ l0Trigger: 3 }, (db, dir) => {
    for (let i = 0; i < 200; i++) db.set(`item:${i}`, `payload-${i}`);
    for (let i = 0; i < 80; i++) db.del(`item:${i}`);
    db.flush();
    const runs = db.compact({ full: true });
    const bundlePath = path.join(dir, 'snapshot.vkv.json');
    const exported = exportBundle(db, bundlePath);

    const restoreDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-rest-'));
    const target = new VaultStore(restoreDir).open();
    try {
      const rest = restoreBundle(bundlePath, target);
      console.log('\n[3] compaction + crc backup/restore bundle:');
      console.log('  compaction passes:', runs.length, 'exported bytes:', exported.bytes);
      console.log('  restored live keys:', rest.restored, 'item:150 ->', target.get('item:150'));
    } finally {
      target.close();
      fs.rmSync(restoreDir, { recursive: true, force: true, maxRetries: 15, retryDelay: 25 });
    }
  });
}

async function runHttpSmokeDemo() {
  await withTempStore({}, async (db) => {
    const web = createPlaygroundServer(db, { version: VERSION });
    const addr = await web.listen(0, '127.0.0.1');
    try {
      await fetch(`http://127.0.0.1:${addr.port}/api/set`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ key: 'web:k1', value: 'hello-http' })
      });
      const got = await fetch(`http://127.0.0.1:${addr.port}/api/get?key=web%3Ak1`).then((r) => r.json());
      console.log('\n[4] embedded http web playground smoke check:');
      console.log('  endpoint:', `http://127.0.0.1:${addr.port}/`);
      console.log('  api get response:', JSON.stringify(got));
    } finally {
      await web.close();
    }
  });
}


const PRESETS = {
  '1': ['lsm skiplist, sstable flush & wal crash recovery', runStorageAndCrashDemo],
  '2': ['mvcc snapshot isolation, transactions & secondary index', runMvccAndIndexDemo],
  '3': ['leveled compaction & crc backup/restore bundle', runBackupAndCompactDemo],
  '4': ['http web playground api smoke check', runHttpSmokeDemo]
};

async function main() {
  if (process.argv.includes('--all')) {
    console.log(`vaultkv v${VERSION} demo`);
    for (const k of Object.keys(PRESETS)) await PRESETS[k][1]();
    return;
  }

  const rl = readline.createInterface({ input, output });
  const iter = rl[Symbol.asyncIterator]();
  const ask = async (label) => {
    output.write(label);
    const step = await iter.next();
    return step.done ? null : step.value;
  };

  console.log(`vaultkv v${VERSION} interactive demo (ctrl+c or q to quit)`);
  try {
    while (true) {
      console.log('\n--- menu ---');
      for (const [key, [label]] of Object.entries(PRESETS)) {
        console.log(`  ${key}) ${label}`);
      }
      console.log('  5) run all demos');
      console.log('  q) quit');

      const rawChoice = await ask('\npick an option: ');
      if (rawChoice === null) break;
      const choice = rawChoice.trim().toLowerCase();
      if (choice === 'q' || choice === '0' || choice === 'exit') break;
      if (choice === '5') {
        for (const k of Object.keys(PRESETS)) await PRESETS[k][1]();
      } else if (PRESETS[choice]) {
        await PRESETS[choice][1]();
      } else {
        console.log('unknown option');
      }
    }
  } finally {
    rl.close();
  }
}

main();
