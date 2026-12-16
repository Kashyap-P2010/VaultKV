import fs from 'node:fs';
import path from 'node:path';
import { VaultError } from './errors.js';
import { WriteAheadLog, OP_PUT, OP_DEL } from './wal.js';
import { MemTable } from './memtable.js';
import { SSTableBuilder, SSTableReader } from './sstable.js';
import { BlockCache } from './block_cache.js';


export class VaultEngine {
  constructor(dir, opts = {}) {
    if (!dir) throw new VaultError('Storage directory is required', 'ERR_INVALID_ARG');
    this.dir = dir;
    this.flushThreshold = opts.flushThreshold || 4096;
    this.syncWrites = opts.syncWrites !== false;
    this.strictRecovery = Boolean(opts.strictRecovery);
    this.wal = null;
    this.mem = new MemTable();
    this.sstables = [];
    this.nextSstId = 1;
    this.walSeq = 1;
    this.seq = 0;
    this.bloomSkips = 0;
    this.bloomFpr = opts.bloomFpr || 0.01;
    this.blockSize = opts.blockSize || 4096;
    this.blockCache = new BlockCache(opts.blockCacheBytes || 256 * 1024);
    this._opened = false;
  }

  _sstPath(id) {
    return path.join(this.dir, `${String(id).padStart(6, '0')}.sst`);
  }

  open() {
    fs.mkdirSync(this.dir, { recursive: true });
    const files = fs.readdirSync(this.dir)
      .filter((f) => f.endsWith('.sst'))
      .sort();

    this.sstables = [];
    let maxId = 0;
    for (const f of files) {
      const id = Number.parseInt(f.slice(0, 6), 10) || 0;
      if (id > maxId) maxId = id;
      const reader = new SSTableReader(path.join(this.dir, f), { cache: this.blockCache }).open();
      this.sstables.push({ id, reader });
    }
    this.nextSstId = maxId + 1;

    const walFiles = fs.readdirSync(this.dir).filter((f) => f.endsWith('.wal')).sort();
    for (const wf of walFiles) {
      const m = /^wal-(\d+)\.wal$/.exec(wf);
      const num = m ? Number.parseInt(m[1], 10) : 1;
      if (num >= this.walSeq) this.walSeq = num + 1;
      const readerWal = new WriteAheadLog(path.join(this.dir, wf), { syncWrites: this.syncWrites, strictRecovery: this.strictRecovery }).open();
      try {
        for (const rec of readerWal.replay()) {
          this.seq += 1;
          if (rec.op === OP_PUT) this.mem.put(rec.key, rec.val, this.seq);
          else if (rec.op === OP_DEL) this.mem.del(rec.key, this.seq);
        }
      } finally {
        readerWal.close();
      }
    }
    const activeName = `wal-${String(this.walSeq).padStart(6, '0')}.wal`;
    this.wal = new WriteAheadLog(path.join(this.dir, activeName), { syncWrites: this.syncWrites, strictRecovery: this.strictRecovery }).open();
    this._opened = true;
    return this;
  }


  put(key, val) {
    if (!this._opened) throw new VaultError('Engine is closed', 'ERR_CLOSED');
    const k = Buffer.isBuffer(key) ? Buffer.from(key) : Buffer.from(String(key));
    const v = Buffer.isBuffer(val) ? Buffer.from(val) : Buffer.from(String(val));
    this.wal.appendPut(k, v);
    this.seq += 1;
    this.mem.put(k, v, this.seq);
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
    if (this.mem.byteSize >= this.flushThreshold) {
      this.flush();
    }
    return this.seq;
  }

  get(key) {
    if (!this._opened) throw new VaultError('Engine is closed', 'ERR_CLOSED');
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    const memHit = this.mem.get(k);
    if (memHit) return memHit.deleted ? null : memHit.val;

    for (let i = this.sstables.length - 1; i >= 0; i--) {
      const rd = this.sstables[i].reader;
      if (rd.bloom && !rd.bloom.mightContain(k)) {
        this.bloomSkips += 1;
        continue;
      }
      const hit = rd.get(k);
      if (hit) return hit.deleted ? null : hit.val;
    }
    return null;
  }

  flush() {
    if (this.mem.count === 0) return null;
    const id = this.nextSstId++;
    const filePath = this._sstPath(id);
    const builder = new SSTableBuilder(filePath, { bloomFpr: this.bloomFpr, blockSize: this.blockSize });
    for (const e of this.mem.entries()) {
      builder.add(e);
    }
    const meta = builder.finish();
    const reader = new SSTableReader(filePath, { cache: this.blockCache }).open();
    this.sstables.push({ id, reader, meta });
    this.mem = new MemTable();
    const prevFiles = fs.readdirSync(this.dir).filter((f) => f.endsWith('.wal'));
    this.walSeq += 1;
    const nextWal = path.join(this.dir, `wal-${String(this.walSeq).padStart(6, '0')}.wal`);
    this.wal.rotateTo(nextWal);
    for (const wf of prevFiles) {
      const full = path.join(this.dir, wf);
      if (full !== nextWal && fs.existsSync(full)) fs.unlinkSync(full);
    }
    return meta;
  }

  stats() {
    return {
      seq: this.seq,
      memCount: this.mem.count,
      memBytes: this.mem.byteSize,
      sstCount: this.sstables.length,
      walBytes: this.wal ? this.wal.bytesWritten : 0,
      bloomSkips: this.bloomSkips,
      blockCache: this.blockCache.stats()
    };
  }

  close() {
    if (this.wal) this.wal.close();
    this._opened = false;
  }
}
