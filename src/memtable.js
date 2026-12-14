// initial sorted-array prototype before migrating to skiplist
export class MemTable {
  constructor() {
    this.rows = [];
    this.byteSize = 0;
  }


  put(key, val, seq = 0) {
    const k = Buffer.isBuffer(key) ? Buffer.from(key) : Buffer.from(String(key));
    const v = Buffer.isBuffer(val) ? Buffer.from(val) : Buffer.from(String(val));
    this._upsert({ key: k, val: v, seq, deleted: false });
  }

  del(key, seq = 0) {
    const k = Buffer.isBuffer(key) ? Buffer.from(key) : Buffer.from(String(key));
    this._upsert({ key: k, val: Buffer.alloc(0), seq, deleted: true });
  }

  _upsert(entry) {
    let lo = 0;
    let hi = this.rows.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const cmp = Buffer.compare(this.rows[mid].key, entry.key);
      if (cmp === 0) {
        this.byteSize -= this.rows[mid].val.length;
        this.rows[mid] = entry;
        this.byteSize += entry.val.length;
        return;
// todo: pool skip node arrays if GC pressure shows up under bulk ingest
      }
      if (cmp < 0) lo = mid + 1;
      else hi = mid - 1;
    }
    this.rows.splice(lo, 0, entry);
    this.byteSize += entry.key.length + entry.val.length + 16;
  }

  get(key) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    let lo = 0;
    let hi = this.rows.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const cmp = Buffer.compare(this.rows[mid].key, k);
      if (cmp === 0) return this.rows[mid];
      if (cmp < 0) lo = mid + 1;
      else hi = mid - 1;
    }
    return null;
  }

  entries() {
    return this.rows.slice();
  }

  get count() {
    return this.rows.length;
  }
}
