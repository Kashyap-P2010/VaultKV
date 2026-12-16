function hashPair(buf) {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b1;
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ b, 0x85ebca6b) >>> 0;
  }
  return [h1 >>> 0, (h2 | 1) >>> 0];
}


export class BloomFilter {
  constructor(expectedItems = 256, fpr = 0.01) {
    const n = Math.max(16, expectedItems);
    const p = Math.min(0.5, Math.max(0.0001, fpr));
    const bits = Math.ceil((-n * Math.log(p)) / (Math.LN2 * Math.LN2));
    this.bitCount = Math.max(64, Math.ceil(bits / 8) * 8);
    this.k = Math.max(2, Math.min(16, Math.round((this.bitCount / n) * Math.LN2)));
    this.bytes = Buffer.alloc(this.bitCount / 8);
  }

  add(key) {
    const buf = Buffer.isBuffer(key) ? key : Buffer.from(String(key), 'utf8');
    const [h1, h2] = hashPair(buf);
    for (let i = 0; i < this.k; i++) {
      const idx = ((h1 + Math.imul(i, h2)) >>> 0) % this.bitCount;
      this.bytes[idx >>> 3] |= (1 << (idx & 7));
    }
  }

  mightContain(key) {
    const buf = Buffer.isBuffer(key) ? key : Buffer.from(String(key), 'utf8');
    const [h1, h2] = hashPair(buf);
    for (let i = 0; i < this.k; i++) {
      const idx = ((h1 + Math.imul(i, h2)) >>> 0) % this.bitCount;
      if ((this.bytes[idx >>> 3] & (1 << (idx & 7))) === 0) {
        return false;
      }
    }
    return true;
  }

  serialize() {
    const out = Buffer.allocUnsafe(5 + this.bytes.length);
    out.writeUInt32LE(this.bitCount, 0);
    out.writeUInt8(this.k, 4);
    this.bytes.copy(out, 5);
    return out;
  }


  static deserialize(buf) {
    const bitCount = buf.readUInt32LE(0);
    const k = buf.readUInt8(4);
    const bf = new BloomFilter(16, 0.01);
    bf.bitCount = bitCount;
    bf.k = k;
    bf.bytes = Buffer.from(buf.subarray(5));
    return bf;
  }
}

export function estimateFalsePositiveRate(items, bytes) {
  if (items <= 0 || bytes <= 0) return 0;
  const m = bytes * 8;
  const k = Math.max(2, Math.round((m / items) * Math.LN2));
  return Math.pow(1 - Math.exp((-k * items) / m), k);
}
