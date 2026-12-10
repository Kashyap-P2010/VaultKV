import fs from 'node:fs';
import path from 'node:path';
import { VaultError } from './errors.js';

// todo: replace full-file json rewrite with an append log before dataset grows
export class VaultStore {
  constructor(dir, opts = {}) {
    if (!dir) throw new VaultError('Storage directory is required', 'ERR_INVALID_ARG');
    this.dir = dir;
    this.filePath = path.join(dir, opts.fileName || 'kv.db.json');
    this.data = new Map();
    this._opened = false;
  }


  open() {
    fs.mkdirSync(this.dir, { recursive: true });
    if (fs.existsSync(this.filePath)) {
      const raw = fs.readFileSync(this.filePath, 'utf8').trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        for (const [k, v] of Object.entries(parsed)) {
          this.data.set(k, v);
        }
      }
    }
    this._opened = true;
    return this;
  }

  _persist() {
    const obj = Object.fromEntries(this.data.entries());
    fs.writeFileSync(this.filePath, JSON.stringify(obj, null, 2), 'utf8');
  }

  set(key, value) {
    if (!this._opened) throw new VaultError('Store is not open', 'ERR_CLOSED');
    const k = String(key);
    this.data.set(k, value);
    this._persist();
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
    const existed = this.data.delete(k);
    if (existed) this._persist();
    return existed;
  }

  keys() {
    return Array.from(this.data.keys()).sort();
  }

  close() {
    this._opened = false;
  }
}
