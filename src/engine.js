import fs from 'node:fs';
import path from 'node:path';
import { VaultError } from './errors.js';
import { WriteAheadLog, OP_PUT, OP_DEL } from './wal.js';
import { MemTable } from './memtable.js';
import { SSTableBuilder, SSTableReader } from './sstable.js';
import { BlockCache } from './block_cache.js';
import { Manifest } from './manifest.js';
import { MetricsCollector } from './metrics.js';
import { TokenBucket } from './throttle.js';
import { Compactor } from './compactor.js';
import { WriteBatch } from './write_batch.js';
import { SnapshotManager } from './txn.js';


function normalizeEntryExpiry(entry, nowMs) {
  if (!entry) return null;
  if (entry.expiresAt && entry.expiresAt > 0 && entry.expiresAt <= nowMs) {
    return null;
  }
  return entry;
}

export class VaultEngine {
  constructor(dir, opts = {}) {
    if (!dir) throw new VaultError('Storage directory is required', 'ERR_INVALID_ARG');
    this.dir = dir;
    this.flushThreshold = opts.flushThreshold || 4096;
    this.syncWrites = opts.syncWrites !== false;
    this.strictRecovery = Boolean(opts.strictRecovery);
    this.bloomFpr = opts.bloomFpr || 0.01;
    this.blockSize = opts.blockSize || 4096;
    this.l0Trigger = opts.l0Trigger || 4;
    this.l1Trigger = opts.l1Trigger || 6;
    this.blockCache = new BlockCache(opts.blockCacheBytes || 256 * 1024);
    this.manifest = null;
    this.wal = null;
    this.mem = new MemTable();
    this.levelTables = [[], [], []];
    this.seq = 0;
    this.walSeq = 1;
    this.bloomSkips = 0;
    this.metrics = new MetricsCollector();
    this.writeLimiter = opts.writeLimiter || (opts.maxWritesPerSec ? new TokenBucket({ capacity: opts.maxWritesPerSec * 2, refillPerSec: opts.maxWritesPerSec }) : null);
    this._opened = false;
    this._watchers = new Set();
    this.snapshots = new SnapshotManager(this);
  }

  _sstPath(id) {
    return path.join(this.dir, `${String(id).padStart(6, '0')}.sst`);
  }

  _reloadTablesFromManifest() {
    const levels = this.manifest.state.levels;
    this.levelTables = levels.map((lvl) =>
      lvl.map((meta) => ({
        id: meta.id,
        meta,
        reader: new SSTableReader(this._sstPath(meta.id), { cache: this.blockCache }).open()
      }))
    );
  }


  open() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.manifest = new Manifest(this.dir);
    this.manifest.load();

    // prune orphan sst files left behind if crash occurred mid-compaction
    const validIds = this.manifest.allTableIds();
    for (const f of fs.readdirSync(this.dir)) {
      if (f.endsWith('.sst')) {
        const id = Number.parseInt(f.slice(0, 6), 10);
        if (!validIds.has(id)) {
          fs.unlinkSync(path.join(this.dir, f));
        }
      }
    }

    this._reloadTablesFromManifest();
    this.seq = this.manifest.state.nextSeq || 0;
    this.walSeq = this.manifest.state.walSeq || 1;
    this.compactor = new Compactor(this.dir, this.manifest, {
      l0Trigger: this.l0Trigger,
      l1Trigger: this.l1Trigger,
      blockCache: this.blockCache,
      bloomFpr: this.bloomFpr,
      blockSize: this.blockSize
    });

    const walFiles = fs.readdirSync(this.dir).filter((f) => f.endsWith('.wal')).sort();
    for (const wf of walFiles) {
      const m = /^wal-(\d+)\.wal$/.exec(wf);
      const num = m ? Number.parseInt(m[1], 10) : 1;
      if (num >= this.walSeq) this.walSeq = num + 1;
      const readerWal = new WriteAheadLog(path.join(this.dir, wf), { syncWrites: this.syncWrites, strictRecovery: this.strictRecovery }).open();
      try {
        for (const rec of readerWal.replay()) {
          if (rec.op === OP_PUT) {
            this.seq += 1;
            this.mem.put(rec.key, rec.val, this.seq, rec.expiresAt || 0);
          } else if (rec.op === OP_DEL) {
            this.seq += 1;
            this.mem.del(rec.key, this.seq);
          } else if (rec.op === 3 && rec.ops) {
          for (const sub of rec.ops) {
            this.seq += 1;
            if (sub.op === OP_PUT) this.mem.put(sub.key, sub.val, this.seq, sub.expiresAt || 0);
            else if (sub.op === OP_DEL) this.mem.del(sub.key, this.seq);
          }
        }
        }
      } finally {
        readerWal.close();
      }
    }

    const activeName = `wal-${String(this.walSeq).padStart(6, '0')}.wal`;
    this.wal = new WriteAheadLog(path.join(this.dir, activeName), { syncWrites: this.syncWrites, strictRecovery: this.strictRecovery }).open();
    this.manifest.state.walSeq = this.walSeq;
    this._opened = true;
    return this;
  }

  put(key, val, opts = {}) {
    if (!this._opened) throw new VaultError('Engine is closed', 'ERR_CLOSED');
    const ttlMs = opts && opts.ttlMs !== undefined ? opts.ttlMs : 0;
    const expiresAt = ttlMs > 0 ? (Date.now() + ttlMs) : (ttlMs < 0 ? 1 : 0);
    if (ttlMs < 0) return this.del(key);
    if (this.writeLimiter && !this.writeLimiter.tryConsume(1)) throw new VaultError('Write rate limit exceeded', 'ERR_THROTTLED');
    const k = Buffer.isBuffer(key) ? Buffer.from(key) : Buffer.from(String(key));
    const v = Buffer.isBuffer(val) ? Buffer.from(val) : Buffer.from(String(val));
    this.wal.appendPut(k, v, expiresAt);
    this.seq += 1;
    this.mem.put(k, v, this.seq, expiresAt);
    this.metrics.record('puts', 0);
    this._emitChange([{ op: 'PUT', key: k, val: v, seq: this.seq }]);
    if (this.mem.byteSize >= this.flushThreshold) {
      this.flush();
    }
    return this.seq;
  }

  del(key) {
    if (!this._opened) throw new VaultError('Engine is closed', 'ERR_CLOSED');
    const k = Buffer.isBuffer(key) ? Buffer.from(key) : Buffer.from(String(key));
    this.wal.appendDel(k);
    this.seq += 1;
    this.mem.del(k, this.seq);
    this.metrics.record('dels', 0);
    this._emitChange([{ op: 'DEL', key: k, seq: this.seq }]);
    if (this.mem.byteSize >= this.flushThreshold) {
      this.flush();
    }
    return this.seq;
  }

  latestKeySeq(key) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    const m = this.mem.get(k);
    if (m) return m.seq || 0;
    for (const lvl of this.levelTables) {
      for (let i = lvl.length - 1; i >= 0; i--) {
        const hit = lvl[i].reader.get(k);
        if (hit) return hit.seq || 0;
      }
    }
    return 0;
  }

  get(key, opts = {}) {
    if (!this._opened) throw new VaultError('Engine is closed', 'ERR_CLOSED');
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    const maxSeq = opts && opts.seq !== undefined ? opts.seq : Number.MAX_SAFE_INTEGER;
    const nowMs = Date.now();
    const memHit = this.mem.get(k, maxSeq);
    if (memHit) {
      if (memHit.deleted) return null;
      return normalizeEntryExpiry(memHit, nowMs) ? memHit.val : null;
    }
    for (const lvl of this.levelTables) {
      for (let i = lvl.length - 1; i >= 0; i--) {
        const rd = lvl[i].reader;
        if (rd.bloom && !rd.bloom.mightContain(k)) {
          this.bloomSkips += 1;
          continue;
        }
        const hit = rd.getAtSeq ? rd.getAtSeq(k, maxSeq) : rd.get(k);
        if (hit) {
          if (hit.deleted) return null;
          return normalizeEntryExpiry(hit, nowMs) ? hit.val : null;
        }
      }
    }
    return null;
  }

  flush() {
    if (this.mem.count === 0) return null;
    const id = this.manifest.state.nextSstId++;
    const filePath = this._sstPath(id);
    const builder = new SSTableBuilder(filePath, { bloomFpr: this.bloomFpr, blockSize: this.blockSize });
    for (const e of this.mem.entries()) {
      builder.add(e);
    }
    const meta = builder.finish();
    const reader = new SSTableReader(filePath, { cache: this.blockCache }).open();
    this.manifest.addTable(0, { id, ...meta });
    this.levelTables[0].push({ id, meta, reader });

    this.mem = new MemTable();
    const prevFiles = fs.readdirSync(this.dir).filter((f) => f.endsWith('.wal'));
    this.walSeq += 1;
    this.manifest.state.walSeq = this.walSeq;
    this.manifest.state.nextSeq = this.seq;
    this.manifest.save();

    const nextWal = path.join(this.dir, `wal-${String(this.walSeq).padStart(6, '0')}.wal`);
    this.wal.rotateTo(nextWal);
    for (const wf of prevFiles) {
      const full = path.join(this.dir, wf);
      if (full !== nextWal && fs.existsSync(full)) fs.unlinkSync(full);
    }
    if (this.compactor && this.compactor.needsCompaction()) {
      this.compact();
    }
    return meta;
  }

  compact(opts = {}) {
    if (!this._opened) throw new VaultError('Engine is closed', 'ERR_CLOSED');
    const compOpts = { ...opts };
    compOpts.minSnapshotSeq = this.snapshots.oldestSeq();
    const runs = this.compactor.compactAll(compOpts);
    this._reloadTablesFromManifest();
    return runs;
  }

  applyBatch(ops) {
    if (!this._opened) throw new VaultError('Engine is closed', 'ERR_CLOSED');
    const items = ops instanceof WriteBatch ? ops.ops : ops;
    if (!Array.isArray(items) || items.length === 0) return this.seq;
    this.wal.appendBatch(items);
    const events = [];
    for (const op of items) {
      this.seq += 1;
      const k = Buffer.isBuffer(op.key) ? Buffer.from(op.key) : Buffer.from(String(op.key));
      if (op.type === 'DEL') {
        this.mem.del(k, this.seq);
    this.metrics.record('dels', 0);
        events.push({ op: 'DEL', key: k, seq: this.seq });
      } else {
        const v = Buffer.isBuffer(op.val) ? Buffer.from(op.val) : Buffer.from(String(op.val));
        const exp = op.expiresAt || 0;
        this.mem.put(k, v, this.seq, exp);
        events.push({ op: 'PUT', key: k, val: v, seq: this.seq });
      }
    }
    this.manifest.state.nextSeq = this.seq;
    this.manifest.save();
    this._emitChange(events);
    if (this.mem.byteSize >= this.flushThreshold) this.flush();
    return this.seq;
  }

  snapshot() {
    return this.snapshots.acquire(this.seq);
  }

  onChange(fn) {
    this._watchers.add(fn);
    return () => this._watchers.delete(fn);
  }

  _emitChange(events) {
    if (this._watchers.size === 0) return;
    for (const fn of this._watchers) {
      for (const ev of events) fn(ev);
    }
  }



  isOpen() {
    return this._opened;
  }

  stats() {
    const sstCount = this.levelTables.reduce((sum, lvl) => sum + lvl.length, 0);
    return {
      seq: this.seq,
      memCount: this.mem.count,
      memBytes: this.mem.byteSize,
      sstCount,
      levels: this.levelTables.map((l) => l.length),
      walBytes: this.wal ? this.wal.bytesWritten : 0,
      bloomSkips: this.bloomSkips,
      metrics: this.metrics.snapshot(),
      blockCache: this.blockCache.stats()
    };
  }

  close() {
    if (this.snapshots) this.snapshots.clear();
    if (this.wal) {
      this.wal.close();
      this.wal = null;
    }
    this._opened = false;
  }
}
