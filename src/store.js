import fs from 'node:fs';
import path from 'node:path';
import { VaultError } from './errors.js';
import { WriteAheadLog, OP_PUT, OP_DEL } from './wal.js';
import { MemTable } from './memtable.js';


export class VaultStore {
  constructor(dir, opts = {}) {
    if (!dir) throw new VaultError('Storage directory is required', 'ERR_INVALID_ARG');
    this.dir = dir;
    this.wal = new WriteAheadLog(path.join(dir, '000001.wal'), opts);
    this.mem = new MemTable();
    this.seq = 0;
    this.repairedBytes = 0;
    this._opened = false;
  }


  open() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.wal.open();
    try {
      const { records, truncatedBytes } = this.wal.replayWithStats();
      this.repairedBytes = truncatedBytes;
      for (const rec of records) {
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

  set(key, value) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const k = Buffer.from(String(key), 'utf8');
    const v = Buffer.isBuffer(value) ? Buffer.from(value) : Buffer.from(String(value), 'utf8');
    this.wal.appendPut(k, v);
    this.seq += 1;
    this.mem.put(k, v, this.seq);
    return true;
  }

  get(key, asString = true) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const hit = this.mem.get(String(key));
    if (!hit || hit.deleted) return null;
    return asString ? hit.val.toString('utf8') : Buffer.from(hit.val);
  }

  del(key) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const hit = this.mem.get(String(key));
    if (!hit || hit.deleted) return false;
    const k = Buffer.from(String(key), 'utf8');
    this.wal.appendDel(k);
    this.seq += 1;
    this.mem.del(k, this.seq);
    return true;
  }

  stats() {
    return {
      seq: this.seq,
      memBytes: this.mem.byteSize,
      memCount: this.mem.count,
      walBytes: this.wal.bytesWritten,
      repairedBytes: this.repairedBytes
    };
  }

  keys() {
    const out = [];
    for (const e of this.mem.entries()) {
      if (!e.deleted) out.push(e.key.toString('utf8'));
    }
    return out;
  }

  close() {
    this.wal.close();
    this._opened = false;
  }
}
