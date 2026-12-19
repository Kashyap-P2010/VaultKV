import { ConflictError } from './errors.js';
import { WriteBatch } from './write_batch.js';


export class Snapshot {
  constructor(manager, id, seq) {
    this.manager = manager;
    this.id = id;
    this.seq = seq;
    this.released = false;
  }

  get(key) {
    if (this.released) throw new Error('Snapshot already released');
    return this.manager.engine.get(key, { seq: this.seq });
  }

  release() {
    if (!this.released) {
      this.released = true;
      this.manager.release(this.id);
    }
  }
}

export class SnapshotManager {
  constructor(engine) {
    this.engine = engine;
    this.active = new Map();
    this.nextId = 1;
  }

  acquire(seq) {
    const id = this.nextId++;
    const snap = new Snapshot(this, id, seq);
    this.active.set(id, snap);
    return snap;
  }

  release(id) {
    this.active.delete(id);
  }

  activeCount() {
    return this.active.size;
  }

  oldestSeq() {
    if (this.active.size === 0) return 0;
    let min = Number.MAX_SAFE_INTEGER;
    for (const snap of this.active.values()) {
      if (snap.seq < min) min = snap.seq;
    }
    return min;
  }

  clear() {
    for (const s of this.active.values()) s.released = true;
    this.active.clear();
  }
}

export class VaultTransaction {
  constructor(engine, baseSeq) {
    this.engine = engine;
    this.baseSeq = baseSeq;
    this.batch = new WriteBatch();
    this.staged = new Map();
    this.readKeys = new Set();
    this._closed = false;
  }

  _assertOpen() {
    if (this._closed) throw new Error('Transaction already finalized');
  }

  get(key) {
    this._assertOpen();
    const kStr = Buffer.isBuffer(key) ? key.toString('base64') : Buffer.from(String(key)).toString('base64');
    if (this.staged.has(kStr)) {
      const s = this.staged.get(kStr);
      return s.type === 'DEL' ? null : s.val;
    }
    this.readKeys.add(kStr);
    return this.engine.get(key, { seq: this.baseSeq });
  }

  put(key, val, opts = {}) {
    this._assertOpen();
    const vBuf = Buffer.isBuffer(val) ? Buffer.from(val) : Buffer.from(String(val));
    const kStr = Buffer.isBuffer(key) ? key.toString('base64') : Buffer.from(String(key)).toString('base64');
    this.staged.set(kStr, { type: 'PUT', val: vBuf });
    this.batch.put(key, vBuf, opts);
    return this;
  }

  del(key) {
    this._assertOpen();
    const kStr = Buffer.isBuffer(key) ? key.toString('base64') : Buffer.from(String(key)).toString('base64');
    this.staged.set(kStr, { type: 'DEL', val: null });
    this.batch.del(key);
    return this;
  }

  commit() {
    this._assertOpen();
    try {
      for (const kStr of this.readKeys) {
        const kBuf = Buffer.from(kStr, 'base64');
        const latestSeq = this.engine.latestKeySeq ? this.engine.latestKeySeq(kBuf) : this.engine.seq;
        if (latestSeq > this.baseSeq) {
          throw new ConflictError(`Write conflict on key ${kBuf.toString('utf8')}`);
        }
      }
      if (this.batch.length > 0) {
        this.engine.applyBatch(this.batch);
      }
      return this.engine.seq;
    } finally {
      this._closed = true;
      this.engine.snapshots.release(this._snapId);
    }
  }

  rollback() {
    if (this._closed) return;
    this._closed = true;
    this.batch.clear();
    this.staged.clear();
    this.engine.snapshots.release(this._snapId);
  }
}
