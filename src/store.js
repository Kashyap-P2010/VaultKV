import fs from 'node:fs';
import path from 'node:path';
import { VaultError } from './errors.js';
import { WriteAheadLog, OP_PUT, OP_DEL } from './wal.js';


export class VaultStore {
  constructor(dir, opts = {}) {
    if (!dir) throw new VaultError('Storage directory is required', 'ERR_INVALID_ARG');
    this.dir = dir;
    this.wal = new WriteAheadLog(path.join(dir, '000001.wal'), opts);
    this.data = new Map();
    this._opened = false;
  }


  open() {
    fs.mkdirSync(this.dir, { recursive: true });
    this.wal.open();
    try {
      const ops = this.wal.replay();
      for (const rec of ops) {
        const k = rec.key.toString('utf8');
        if (rec.op === OP_PUT) this.data.set(k, Buffer.from(rec.val));
        else if (rec.op === OP_DEL) this.data.delete(k);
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
    const k = String(key);
    const buf = Buffer.isBuffer(value) ? Buffer.from(value) : Buffer.from(String(value), 'utf8');
    this.wal.appendPut(k, buf);
    this.data.set(k, buf);
    return true;
  }

  get(key, asString = true) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const k = String(key);
    const val = this.data.get(k);
    if (!val) return null;
    return asString ? val.toString('utf8') : Buffer.from(val);
  }

  del(key) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const k = String(key);
    if (!this.data.has(k)) return false;
    this.wal.appendDel(k);
    this.data.delete(k);
    return true;
  }

  keys() {
    return Array.from(this.data.keys()).sort();
  }

  close() {
    this.wal.close();
    this._opened = false;
  }
}
