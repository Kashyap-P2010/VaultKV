import fs from 'node:fs';
import path from 'node:path';
import { VaultError } from './errors.js';
import { WriteAheadLog, OP_PUT, OP_DEL } from './wal.js';
import { MemTable } from './memtable.js';
import { SSTableBuilder, SSTableReader } from './sstable.js';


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
    this.seq = 0;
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
      const reader = new SSTableReader(path.join(this.dir, f)).open();
      this.sstables.push({ id, reader });
    }
    this.nextSstId = maxId + 1;

    this.wal = new WriteAheadLog(path.join(this.dir, '000001.wal'), { syncWrites: this.syncWrites, strictRecovery: this.strictRecovery }).open();
    try {
      const ops = this.wal.replay();
      for (const rec of ops) {
        this.seq += 1;
        if (rec.op === OP_PUT) this.mem.put(rec.key, rec.val, this.seq);
        else if (rec.op === OP_DEL) this.mem.del(rec.key, this.seq);
      }
    } catch (err) {
      this.wal.close();
      throw err;
    }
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
      const hit = this.sstables[i].reader.get(k);
      if (hit) return hit.deleted ? null : hit.val;
    }
    return null;
  }

  flush() {
    if (this.mem.count === 0) return null;
    const id = this.nextSstId++;
    const filePath = this._sstPath(id);
    const builder = new SSTableBuilder(filePath);
    for (const e of this.mem.entries()) {
      builder.add(e);
    }
    const meta = builder.finish();
    const reader = new SSTableReader(filePath).open();
    this.sstables.push({ id, reader, meta });
    this.mem = new MemTable();
    this.wal.reset();
    return meta;
  }

  stats() {
    return {
      seq: this.seq,
      memCount: this.mem.count,
      memBytes: this.mem.byteSize,
      sstCount: this.sstables.length,
      walBytes: this.wal ? this.wal.bytesWritten : 0
    };
  }

  close() {
    if (this.wal) this.wal.close();
    this._opened = false;
  }
}
