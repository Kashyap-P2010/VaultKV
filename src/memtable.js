const MAX_LEVEL = 12;

class SkipNode {
  constructor(key, val, seq, deleted, expiresAt, level) {
    this.key = key;
    this.val = val;
    this.seq = seq;
    this.deleted = deleted;
    this.expiresAt = expiresAt || 0;
    this.next = new Array(level + 1).fill(null);
  }
}


export class MemTable {
  constructor(opts = {}) {
    this.maxLevel = opts.maxLevel || MAX_LEVEL;
    this._seed = opts.seed || 0x13579bdf;
    this.level = 0;
    this.head = new SkipNode(Buffer.alloc(0), Buffer.alloc(0), 0, false, 0, this.maxLevel);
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

  _insert(key, val, seq, deleted, expiresAt = 0) {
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
      cand.history = cand.history || [{ val: cand.val, seq: cand.seq, deleted: cand.deleted, expiresAt: cand.expiresAt }];
      cand.history.unshift({ val: v, seq, deleted, expiresAt });
      if (cand.history.length > 64) cand.history.pop();
      if (seq >= cand.seq) {
        const prevLen = cand.val.length;
        cand.val = v;
        cand.seq = seq;
        cand.deleted = deleted;
        cand.expiresAt = expiresAt;
        this.byteSize += (v.length - prevLen);
      }
      return;
    }

    const lvl = this._randLevel();
    if (lvl > this.level) {
      for (let i = this.level + 1; i <= lvl; i++) {
        update[i] = this.head;
// todo: pool skip node arrays if GC pressure shows up under bulk ingest
      }
      this.level = lvl;
    }

    const node = new SkipNode(k, v, seq, deleted, expiresAt, lvl);
    node.history = [{ val: v, seq, deleted, expiresAt }];
    for (let i = 0; i <= lvl; i++) {
      node.next[i] = update[i].next[i];
      update[i].next[i] = node;
    }
    this.count += 1;
    this.byteSize += k.length + v.length + 24;
  }


  put(key, val, seq = 0, expiresAt = 0) {
    this._insert(key, val, seq, false, expiresAt);
  }

  del(key, seq = 0) {
    this._insert(key, Buffer.alloc(0), seq, true, 0);
  }

  get(key, maxSeq = Number.MAX_SAFE_INTEGER) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    let cur = this.head;
    for (let i = this.level; i >= 0; i--) {
      while (cur.next[i] && Buffer.compare(cur.next[i].key, k) < 0) {
        cur = cur.next[i];
      }
    }
    const target = cur.next[0];
    if (!target || Buffer.compare(target.key, k) !== 0) return null;
    if (maxSeq === Number.MAX_SAFE_INTEGER || target.seq <= maxSeq) {
      return {
        key: target.key,
        val: target.val,
        seq: target.seq,
        deleted: target.deleted,
        expiresAt: target.expiresAt
      };
    }
    if (target.history) {
      for (const h of target.history) {
        if (h.seq <= maxSeq) {
          return { key: target.key, val: h.val, seq: h.seq, deleted: h.deleted, expiresAt: h.expiresAt };
        }
      }
    }
    return null;
  }

  entries() {
    const out = [];
    let cur = this.head.next[0];
    while (cur) {
      out.push({
        key: cur.key,
        val: cur.val,
        seq: cur.seq,
        deleted: cur.deleted,
        expiresAt: cur.expiresAt
      });
      cur = cur.next[0];
    }
    return out;
  }
}
