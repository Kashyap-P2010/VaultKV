import { VaultEngine } from './engine.js';


export class VaultStore {
  constructor(dir, opts = {}) {
    this.engine = new VaultEngine(dir, opts);
  }

  open() {
    this.engine.open();
    return this;
  }

  set(key, value) {
    const val = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
    this.engine.put(String(key), val);
    return true;
  }


  get(key, asString = true) {
    const val = this.engine.get(String(key));
    if (val === null) return null;
    return asString ? val.toString('utf8') : Buffer.from(val);
  }

  del(key) {
    const prev = this.engine.get(String(key));
    if (prev === null) return false;
    this.engine.del(String(key));
    return true;
  }

  keys() {
    const map = new Map();
    const tables = this.engine.levelTables ? this.engine.levelTables.flat() : this.engine.sstables;
    for (const sst of tables) {
      for (const e of sst.reader.entries()) {
        map.set(e.key.toString('utf8'), e);
      }
    }
    for (const e of this.engine.mem.entries()) {
      map.set(e.key.toString('utf8'), e);
    }
    return Array.from(map.values())
      .filter((e) => !e.deleted)
      .map((e) => e.key.toString('utf8'))
      .sort();
  }

  flush() {
    return this.engine.flush();
  }

  stats() {
    const st = this.engine.stats();
    return { ...st, cacheHitRate: st.blockCache ? st.blockCache.hitRate : 0 };
  }

  close() {
    this.engine.close();
  }
}
