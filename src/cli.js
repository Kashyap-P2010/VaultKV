import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { VaultStore } from './store.js';
import { VaultServer } from './server.js';
import { SSTableReader } from './sstable.js';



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
  if (!fs.existsSync(dir)) return { ok: false, sstCount: 0, errors: ['Directory does not exist'] };
  const sstFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.sst'));
  const errors = [];
  for (const sf of sstFiles) {
    try {
      const rd = new SSTableReader(path.join(dir, sf)).open();
      if (!rd.verify()) errors.push(`CRC failed: ${sf}`);
    } catch (err) {
      errors.push(`${sf}: ${err.message}`);
    }
  }
  return { ok: errors.length === 0, sstCount: sstFiles.length, errors };
}

export async function runDemo(out = process.stdout) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vaultkv-demo-'));
  try {
    const store = new VaultStore(dir, { flushThreshold: 1024 }).open();
    for (let i = 0; i < 250; i++) store.set(`k:${i}`, `value-${i}`);
    store.flush();
    const stats = store.stats();
    out.write(`Demo complete: seq=${stats.seq} sstables=${stats.sstCount}\n`);
    store.close();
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
    case 'verify': {
      const rep = verifyDirectory(dir);
      process.stdout.write(JSON.stringify(rep, null, 2) + '\n');
      return rep.ok ? 0 : 1;
    }
    case 'repl':
      await runRepl(dir);
      return 0;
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
      process.stdout.write('Usage: vaultkv <demo|bench|verify|serve> [options]\n');
      return 0;
  }
}
