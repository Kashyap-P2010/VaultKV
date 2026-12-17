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
