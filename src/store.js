import { VaultEngine } from './engine.js';
import { executeScan } from './range.js';


export class VaultStore {
  constructor(dir, opts = {}) {
    this.engine = new VaultEngine(dir, opts);
  }

  open() {
    this.engine.open();
    return this;
  }

  set(key, value, opts = {}) {
    const val = Buffer.isBuffer(value) ? value : Buffer.from(String(value), 'utf8');
    this.engine.put(String(key), val, opts);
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

  keys(prefix = '') {
    return this.scan({ prefix }).items.map((item) => item.key);
  }

  scan(opts = {}) {
    const res = executeScan(this.engine, opts);
    const asString = opts.asString !== false;
    return {
      items: res.items.map((e) => ({
        key: e.key.toString('utf8'),
        value: asString ? e.val.toString('utf8') : Buffer.from(e.val),
        seq: e.seq
      })),
      nextCursor: res.nextCursor
    };
  }

  flush() {
    return this.engine.flush();
  }

  compact(opts = {}) {
    return this.engine.compact(opts);
  }

  stats() {
    const st = this.engine.stats();
    return { ...st, cacheHitRate: st.blockCache ? st.blockCache.hitRate : 0 };
  }

  close() {
    this.engine.close();
  }
}
