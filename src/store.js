import fs from 'node:fs';
import path from 'node:path';
import { VaultError } from './errors.js';
import { WriteAheadLog } from './wal.js';


export class VaultStore {
  constructor(dir, opts = {}) {
    if (!dir) throw new VaultError('Storage directory is required', 'ERR_INVALID_ARG');
    this.dir = dir;
    this.snapPath = path.join(dir, opts.fileName || 'kv.db.json');
    this.wal = new WriteAheadLog(path.join(dir, 'kv.wal.log'), opts);
    this.data = new Map();
    this._opened = false;
  }


  open() {
    fs.mkdirSync(this.dir, { recursive: true });
    if (fs.existsSync(this.snapPath)) {
      const raw = fs.readFileSync(this.snapPath, 'utf8').trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        for (const [k, v] of Object.entries(parsed)) {
          this.data.set(k, v);
        }
      }
    }
    this.wal.open();
    try {
      const ops = this.wal.replay();
      for (const rec of ops) {
        if (rec.op === 'PUT') this.data.set(rec.key, rec.value);
        else if (rec.op === 'DEL') this.data.delete(rec.key);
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
    const str = typeof value === 'string' ? value : JSON.stringify(value);
    this.wal.appendPut(k, str);
    this.data.set(k, value);
    return true;
  }


  get(key) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const k = String(key);
    return this.data.has(k) ? this.data.get(k) : null;
  }

  del(key) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const k = String(key);
    const existed = this.data.has(k);
    if (!existed) return false;
    this.wal.appendDel(k);
    this.data.delete(k);
    return true;
  }

  checkpoint() {
    const obj = Object.fromEntries(this.data.entries());
    fs.writeFileSync(this.snapPath, JSON.stringify(obj), 'utf8');
    this.wal.reset();
  }

  keys() {
    return Array.from(this.data.keys()).sort();
  }

  close() {
    this.wal.close();
    this._opened = false;
  }
}
