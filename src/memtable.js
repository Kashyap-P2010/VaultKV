const MAX_LEVEL = 12;

class SkipNode {
  constructor(key, val, seq, deleted, level) {
    this.key = key;
    this.val = val;
    this.seq = seq;
    this.deleted = deleted;
    this.next = new Array(level + 1).fill(null);
  }
}


export class MemTable {
  constructor(opts = {}) {
    this.maxLevel = opts.maxLevel || MAX_LEVEL;
    this._seed = opts.seed || 0x13579bdf;
    this.level = 0;
    this.head = new SkipNode(Buffer.alloc(0), Buffer.alloc(0), 0, false, this.maxLevel);
    this.count = 0;
    this.byteSize = 0;
  }

  _randLevel() {
    let lvl = 0;
    while (lvl < this.maxLevel) {
      this._seed = (this._seed * 1664525 + 1013904223) >>> 0;
      if ((this._seed & 3) !== 0) break;
      lvl += 1;
    }
    return Math.min(lvl, this.maxLevel);
  }

  _insert(key, val, seq, deleted) {
    const k = Buffer.isBuffer(key) ? Buffer.from(key) : Buffer.from(String(key));
    const v = Buffer.isBuffer(val) ? Buffer.from(val) : Buffer.from(String(val));
    const update = new Array(this.maxLevel + 1);
    let cur = this.head;

    for (let i = this.level; i >= 0; i--) {
      while (cur.next[i] && Buffer.compare(cur.next[i].key, k) < 0) {
        cur = cur.next[i];
      }
      update[i] = cur;
    }

    const cand = cur.next[0];
    if (cand && Buffer.compare(cand.key, k) === 0) {
      if (seq >= cand.seq) {
        const prevLen = cand.val.length;
        cand.val = v;
        cand.seq = seq;
        cand.deleted = deleted;
        this.byteSize += (v.length - prevLen);
      }
      return;
// todo: pool skip node arrays if GC pressure shows up under bulk ingest
    }

    const lvl = this._randLevel();
    if (lvl > this.level) {
      for (let i = this.level + 1; i <= lvl; i++) {
        update[i] = this.head;
      }
      this.level = lvl;
    }

    const node = new SkipNode(k, v, seq, deleted, lvl);
    for (let i = 0; i <= lvl; i++) {
      node.next[i] = update[i].next[i];
      update[i].next[i] = node;
    }
    this.count += 1;
    this.byteSize += k.length + v.length + 24;
  }


  put(key, val, seq = 0) {
    this._insert(key, val, seq, false);
  }

  del(key, seq = 0) {
    this._insert(key, Buffer.alloc(0), seq, true);
  }

  get(key) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    let cur = this.head;
    for (let i = this.level; i >= 0; i--) {
      while (cur.next[i] && Buffer.compare(cur.next[i].key, k) < 0) {
        cur = cur.next[i];
      }
    }
    const target = cur.next[0];
    if (!target || Buffer.compare(target.key, k) !== 0) return null;
    return {
      key: target.key,
      val: target.val,
      seq: target.seq,
      deleted: target.deleted
    };
  }

  entries() {
    const out = [];
    let cur = this.head.next[0];
    while (cur) {
      out.push({ key: cur.key, val: cur.val, seq: cur.seq, deleted: cur.deleted });
      cur = cur.next[0];
    }
    return out;
  }
}
