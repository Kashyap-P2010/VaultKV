import { VaultEngine } from './engine.js';
import { executeScan } from './range.js';
import { WriteBatch } from './write_batch.js';
import { VaultTransaction } from './txn.js';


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

  batch() {
    return new WriteBatch();
  }

  commitBatch(batch) {
    return this.engine.applyBatch(batch);
  }

  snapshot() {
    return this.engine.snapshot();
  }

  beginTransaction() {
    const snap = this.engine.snapshot();
    const tx = new VaultTransaction(this.engine, snap.seq);
    tx._snapId = snap.id;
    return tx;
  }

  transaction(fn, retries = 3) {
    let attempts = 0;
    while (true) {
      const tx = this.beginTransaction();
      try {
        const result = fn(tx);
        tx.commit();
        return result;
      } catch (err) {
        tx.rollback();
        if (err && err.code === 'ERR_CONFLICT' && attempts < retries) {
          attempts += 1;
          continue;
        }
        throw err;
      }
    }
  }

  watch(prefixOrKey, listener) {
    const prefix = prefixOrKey ? String(prefixOrKey) : '';
    return this.engine.onChange((ev) => {
      const k = ev.key.toString('utf8');
      if (!prefix || k.startsWith(prefix)) {
        listener({
          op: ev.op,
          key: k,
          value: ev.val ? ev.val.toString('utf8') : null,
          seq: ev.seq
        });
      }
    });
  }

  flush() {
    return this.engine.flush();
  }

  compact(opts = {}) {
    return this.engine.compact(opts);
  }

  get activeSeq() {
    return this.engine.seq;
  }

  stats() {
    const st = this.engine.stats();
    return { ...st, cacheHitRate: st.blockCache ? st.blockCache.hitRate : 0 };
  }

  close() {
    this.engine.close();
  }
}
