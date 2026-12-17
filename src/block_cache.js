export class BlockCache {
  constructor(maxBytes = 256 * 1024) {
    this.maxBytes = Math.max(0, maxBytes);
    this.entries = new Map();
    this.bytesUsed = 0;
    this.hits = 0;
    this.misses = 0;
    this.evictions = 0;
  }


  get(key) {
    const hit = this.entries.get(key);
    if (!hit) {
      this.misses += 1;
      return null;
    }
    this.entries.delete(key);
    this.entries.set(key, hit);
    this.hits += 1;
    return hit.buf;
  }

  set(key, buf) {
    if (this.maxBytes === 0 || buf.length > this.maxBytes) return false;
    const prev = this.entries.get(key);
    if (prev) {
      this.bytesUsed -= prev.buf.length;
      this.entries.delete(key);
    }
    while (this.bytesUsed + buf.length > this.maxBytes && this.entries.size > 0) {
      const oldestKey = this.entries.keys().next().value;
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      this.bytesUsed -= oldest.buf.length;
      this.evictions += 1;
    }
    this.entries.set(key, { buf });
    this.bytesUsed += buf.length;
    return true;
  }

  invalidatePrefix(prefix) {
    for (const key of Array.from(this.entries.keys())) {
      if (key.startsWith(prefix)) {
        this.bytesUsed -= this.entries.get(key).buf.length;
        this.entries.delete(key);
      }
    }
  }

  has(key) {
    return this.entries.has(key);
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      entries: this.entries.size,
      bytesUsed: this.bytesUsed,
      maxBytes: this.maxBytes,
      hits: this.hits,
      misses: this.misses,
      evictions: this.evictions,
      hitRate: total > 0 ? this.hits / total : 0
    };
  }
}
