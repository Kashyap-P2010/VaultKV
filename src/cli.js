import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { VaultStore } from './store.js';
import { IndexManager } from './index.js';
import { VaultServer } from './server.js';
import { SSTableReader } from './sstable.js';
import { WriteAheadLog } from './wal.js';
import { exportBundle, restoreBundle } from './backup.js';
import { createPlaygroundServer } from './web/http_playground.js';
import { directoryBytes } from './fsutil.js';



export function parseCliArgs(argv) {
  const args = argv.slice(2);
  const cmd = args[0] && !args[0].startsWith('--') ? args[0] : 'help';
  const flags = {};
  for (let i = (cmd === 'help' ? 0 : 1); i < args.length; i++) {
    const tok = args[i];
    if (tok.startsWith('--')) {
      const k = tok.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[k] = next;
        i += 1;
      } else {
        flags[k] = true;
      }
    }
  }
  return { cmd, flags };
}

export function verifyDirectory(dir) {
  const errors = [];
  if (!fs.existsSync(dir)) return { ok: false, sstCount: 0, walCount: 0, errors: ['Directory does not exist'] };
  const files = fs.readdirSync(dir);
  const sstFiles = files.filter((f) => f.endsWith('.sst')).sort();
  const walFiles = files.filter((f) => f.endsWith('.wal')).sort();

  for (const sf of sstFiles) {
    try {
      const rd = new SSTableReader(path.join(dir, sf)).open();
      if (!rd.verify()) errors.push(`SSTable CRC failed: ${sf}`);
    } catch (err) {
      errors.push(`SSTable unreadable (${sf}): ${err.message}`);
    }
  }
  for (const wf of walFiles) {
    try {
      const wal = new WriteAheadLog(path.join(dir, wf), { strictRecovery: true }).open();
      wal.replay();
      wal.close();
    } catch (err) {
      errors.push(`WAL corrupt (${wf}): ${err.message}`);
    }
  }
  return { ok: errors.length === 0, sstCount: sstFiles.length, walCount: walFiles.length, totalBytes: directoryBytes(dir), errors };
}

export async function runDemo(out = process.stdout) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaultkv-demo-'));
  const log = (msg) => out.write(`${msg}\n`);
  try {
    log('=== VaultKV Interactive LSM-Tree Engine Demo ===');
    const store = new VaultStore(dir, { flushThreshold: 2048, l0Trigger: 3, syncWrites: false }).open();

    const start = performance.now();
    for (let i = 0; i < 1200; i++) {
      store.set(`metric:node-${String(i).padStart(4, '0')}`, JSON.stringify({ cpu: (i % 90) + 5, ok: true }));
    }
    const elapsedMs = Math.max(0.1, performance.now() - start);
    log(`[1] Wrote 1,200 WAL+SkipList+SSTable keys in ${elapsedMs.toFixed(1)} ms`);

    store.set('session:ephemeral', 'expires-soon', { ttlMs: 40 });
    await new Promise((r) => setTimeout(r, 60));
    log(`[2] Lazy TTL check on expired session key -> ${store.get('session:ephemeral')}`);

    const idx = new IndexManager(store);
    idx.define('role', (d) => d.role);
    idx.putDocument('user:1', { name: 'Ada', role: 'admin' });
    idx.putDocument('user:2', { name: 'Linus', role: 'maintainer' });
    const admins = idx.find('role', { eq: 'admin' });
    log(`[3] Secondary index query role=admin matched ${admins.length} doc (${admins[0].key})`);

    store.transaction((tx) => {
      tx.put('ledger:main', '500');
      tx.put('ledger:reserve', '250');
    });
    log(`[4] Atomic MVCC transaction committed ledger:main=${store.get('ledger:main')}`);

    for (let i = 0; i < 400; i++) {
      store.del(`metric:node-${String(i).padStart(4, '0')}`);
    }
    store.flush();
    const beforeStats = store.stats();
    const runs = store.compact({ full: true });
    const afterStats = store.stats();
    log(`[5] Leveled compaction ran ${runs.length} passes (levels ${beforeStats.levels.join('/')} -> ${afterStats.levels.join('/')})`);

    store.set('survive:crash', 'crc-protected');
    store.close();

    const wals = fs.readdirSync(dir).filter((f) => f.endsWith('.wal')).sort();
    if (wals.length > 0) {
      const walPath = path.join(dir, wals[wals.length - 1]);
      fs.appendFileSync(walPath, Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x42]));
    }
    const recovered = new VaultStore(dir).open();
    const integrity = verifyDirectory(dir);
    log(`[6] Simulated power-loss tail corruption -> recovered survive:crash='${recovered.get('survive:crash')}', verify=${integrity.ok}`);
    recovered.close();
    log('=== Demo finished cleanly ===');
    return 0;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
}

function splitArgs(line) {
  const tokens = [];
  let cur = '';
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

export async function runRepl(dir, io = { input: process.stdin, output: process.stdout }) {
  const store = new VaultStore(dir).open();
  const out = io.output || process.stdout;
  const write = (msg) => out.write(`${msg}\n`);
  write(`VaultKV REPL opened at ${dir}. Type HELP for commands, EXIT to quit.`);

  const rl = readline.createInterface({
    input: io.input || process.stdin,
    output: out,
    terminal: Boolean(io.input && io.input.isTTY)
  });

  if (io.input && io.input.isTTY) out.write('vaultkv> ');

  for await (const raw of rl) {
    const line = raw.trim();
    if (!line) {
      if (io.input && io.input.isTTY) out.write('vaultkv> ');
      continue;
    }
    const parts = splitArgs(line);
    const cmd = (parts[0] || '').toUpperCase();
    try {
      if (cmd === 'EXIT' || cmd === 'QUIT') {
        break;
      } else if (cmd === 'HELP') {
        write('Commands: SET <k> <v> [ttlMs], GET <k>, DEL <k>, SCAN [prefix] [limit], FLUSH, COMPACT, STATS, VERIFY, EXIT');
      } else if (cmd === 'SET' && parts.length >= 3) {
        const ttlMs = parts[3] ? Number.parseInt(parts[3], 10) : 0;
        store.set(parts[1], parts[2], ttlMs ? { ttlMs } : {});
        write('OK');
      } else if (cmd === 'GET' && parts.length >= 2) {
        const val = store.get(parts[1]);
        write(val === null ? '(nil)' : val);
      } else if (cmd === 'DEL' && parts.length >= 2) {
        write(store.del(parts[1]) ? 'DELETED' : '(nil)');
      } else if (cmd === 'SCAN') {
        const prefix = parts[1] || '';
        const limit = parts[2] ? Number.parseInt(parts[2], 10) : 50;
        const res = store.scan({ prefix, limit });
        if (res.items.length === 0) write('(empty)');
        for (const row of res.items) write(`${row.key} = ${row.value}`);
      } else if (cmd === 'FLUSH') {
        const m = store.flush();
        write(m ? `FLUSHED ${m.count} entries` : 'EMPTY');
      } else if (cmd === 'COMPACT') {
        const runs = store.compact({ full: true });
        write(`COMPACTED ${runs.length} level(s)`);
      } else if (cmd === 'STATS') {
        write(JSON.stringify(store.stats()));
      } else if (cmd === 'VERIFY') {
        const rep = verifyDirectory(dir);
        write(rep.ok ? `VERIFIED ${rep.sstCount} SSTable(s)` : `FAILED: ${rep.errors.join('; ')}`);
      } else {
        write(`ERR unknown command or missing arguments: ${line}`);
      }
    } catch (err) {
      write(`ERR ${err.message}`);
    }
    if (io.input && io.input.isTTY) out.write('vaultkv> ');
  }
  store.close();
}


export function runBench(ops = 2000, out = process.stdout) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaultkv-bench-'));
  try {
    const store = new VaultStore(dir, { syncWrites: false, flushThreshold: 8192 }).open();
    const t0 = performance.now();
    for (let i = 0; i < ops; i++) {
      store.set(`b:${i}`, `payload-${i}-${'x'.repeat(32)}`);
    }
    const writeMs = Math.max(0.1, performance.now() - t0);
    const t1 = performance.now();
    for (let i = 0; i < ops; i++) {
      store.get(`b:${i}`);
    }
    const readMs = Math.max(0.1, performance.now() - t1);
    const writeOpsSec = Math.round((ops / writeMs) * 1000);
    const readOpsSec = Math.round((ops / readMs) * 1000);
    out.write(`Bench ops=${ops} write=${writeOpsSec} ops/s read=${readOpsSec} ops/s\n`);
    store.close();
    return { ops, writeOpsSec, readOpsSec };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export async function runCli(argv = process.argv) {
  const { cmd, flags } = parseCliArgs(argv);
  const dir = path.resolve(flags.dir || '.vaultkv-data');

  switch (cmd) {
    case 'demo':
      return runDemo();
    case 'bench': {
      const ops = Number.parseInt(flags.ops || '2000', 10);
      runBench(ops);
      return 0;
    }
    case 'export': {
      const store = new VaultStore(dir).open();
      try {
        const res = exportBundle(store, path.resolve(flags.out || 'vaultkv-backup.json'));
        process.stdout.write(JSON.stringify(res, null, 2) + '\n');
        return 0;
      } finally {
        store.close();
      }
    }
    case 'restore': {
      const src = path.resolve(flags.in || 'vaultkv-backup.json');
      const store = new VaultStore(dir).open();
      try {
        const res = restoreBundle(src, store);
        process.stdout.write(JSON.stringify(res, null, 2) + '\n');
        return 0;
      } finally {
        store.close();
      }
    }
    case 'verify': {
      const rep = verifyDirectory(dir);
      process.stdout.write(JSON.stringify(rep, null, 2) + '\n');
      return rep.ok ? 0 : 1;
    }
    case 'repl':
      await runRepl(dir);
      return 0;
    case 'web': {
      const port = Number.parseInt(flags.port || '8080', 10);
      const store = new VaultStore(dir).open();
      const web = createPlaygroundServer(store, { version: '1.0.0' });
      const addr = await web.listen(port, flags.host || '127.0.0.1');
      process.stdout.write(`VaultKV web playground at http://${addr.address}:${addr.port}/ (dir=${dir})\n`);
      const shutdown = async () => {
        await web.close();
        store.close();
        process.exit(0);
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      return 0;
    }
    case 'serve': {
      const port = Number.parseInt(flags.port || '7474', 10);
      const store = new VaultStore(dir).open();
      const srv = new VaultServer(store, {
        host: flags.host || '127.0.0.1',
        port,
        authToken: flags.token || null
      });
      const addr = await srv.listen();
      process.stdout.write(`VaultKV server listening on ${addr.address}:${addr.port} (dir=${dir})\n`);
      const shutdown = async () => {
        await srv.close();
        store.close();
        process.exit(0);
      };
      process.once('SIGINT', shutdown);
      process.once('SIGTERM', shutdown);
      return 0;
    }
    default:
      process.stdout.write('Usage: vaultkv <demo|repl|web|serve|bench|verify|export|restore> [options]\n');
      return 0;
  }
}
