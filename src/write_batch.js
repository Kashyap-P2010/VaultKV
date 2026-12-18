export class WriteBatch {
  constructor() {
    this.ops = [];
  }


  put(key, val, opts = {}) {
    const ttlMs = opts && opts.ttlMs !== undefined ? opts.ttlMs : 0;
    if (ttlMs < 0) return this.del(key);
    const expiresAt = ttlMs > 0 ? Date.now() + ttlMs : 0;
    this.ops.push({ type: 'PUT', key, val, expiresAt });
    return this;
  }

  isEmpty() {
    return this.ops.length === 0;
  }

  del(key) {
    this.ops.push({ type: 'DEL', key, val: Buffer.alloc(0), expiresAt: 0 });
    return this;
  }

  get length() {
    return this.ops.length;
  }

  estimatedBytes() {
    return this.ops.reduce((sum, op) => sum + String(op.key).length + (op.val ? op.val.length : 0), 0);
  }

  clear() {
    this.ops = [];
  }
}
