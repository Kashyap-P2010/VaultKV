import fs from 'node:fs';
import { crc32 } from './crc32.js';
import { BloomFilter } from './bloom.js';
import { writeVarint, readVarint, encodeU64LE, readU64LE, sharedPrefixLen } from './encoding.js';
import { ChecksumError, CorruptionError } from './errors.js';

const MAGIC = Buffer.from('VKVS02', 'ascii');
const FOOTER_SIZE = 26;


const RESTART_INTERVAL = 4;

export function encodeDataBlock(rows) {
  const parts = [];
  const restarts = [];
  let prevKey = Buffer.alloc(0);
  let pos = 0;

  for (let i = 0; i < rows.length; i++) {
    const e = rows[i];
    const isRestart = (i % RESTART_INTERVAL === 0);
    if (isRestart) {
      restarts.push(pos);
      prevKey = Buffer.alloc(0);
    }
    const shared = isRestart ? 0 : sharedPrefixLen(prevKey, e.key);
    const unshared = e.key.subarray(shared);
    const header = Buffer.concat([
      Buffer.from([e.deleted ? 1 : 0]),
      encodeU64LE(e.seq || 0),
      writeVarint(shared),
      writeVarint(unshared.length),
      writeVarint(e.val.length)
    ]);
    parts.push(header, unshared, e.val);
    pos += header.length + unshared.length + e.val.length;
    prevKey = e.key;
  }

  const trailer = Buffer.allocUnsafe((restarts.length + 1) * 4);
  for (let i = 0; i < restarts.length; i++) {
    trailer.writeUInt32LE(restarts[i], i * 4);
  }
  trailer.writeUInt32LE(restarts.length, restarts.length * 4);
  parts.push(trailer);
  return Buffer.concat(parts);
}


export class SSTableBuilder {
  constructor(filePath, opts = {}) {
    this.filePath = filePath;
    this.indexStride = opts.indexStride || 16;
    this.fpr = opts.bloomFpr || 0.01;
    this.chunks = [];
    this.keys = [];
    this.index = [];
    this.offset = 0;
    this.count = 0;
    this.minKey = null;
    this.maxKey = null;
  }

  add(entry) {
    const k = entry.key;
    const v = entry.val;
    if (!this.minKey) this.minKey = Buffer.from(k);
    this.maxKey = Buffer.from(k);
    this.keys.push(Buffer.from(k));

    const kLen = writeVarint(k.length);
    const vLen = writeVarint(v.length);
    const seqBuf = encodeU64LE(entry.seq || 0);
    const flag = Buffer.from([entry.deleted ? 1 : 0]);
    const rec = Buffer.concat([flag, seqBuf, kLen, k, vLen, v]);

    if (this.count % this.indexStride === 0) {
      this.index.push({ key: Buffer.from(k), offset: this.offset });
    }
    this.chunks.push(rec);
    this.offset += rec.length;
    this.count += 1;
  }


  finish() {
    const dataBuf = Buffer.concat(this.chunks);
    const idxChunks = [writeVarint(this.index.length)];
    for (const row of this.index) {
      idxChunks.push(writeVarint(row.key.length), row.key, encodeU64LE(row.offset));
    }
    const idxBuf = Buffer.concat(idxChunks);

    const bf = new BloomFilter(Math.max(16, this.keys.length), this.fpr);
    for (const k of this.keys) bf.add(k);
    const bloomBuf = bf.serialize();

    const indexOffset = dataBuf.length;
    const bloomOffset = indexOffset + idxBuf.length;
    const payload = Buffer.concat([dataBuf, idxBuf, bloomBuf]);
    const digest = crc32(payload);

    const footer = Buffer.allocUnsafe(FOOTER_SIZE);
    footer.writeBigUInt64LE(BigInt(indexOffset), 0);
    footer.writeUInt32LE(idxBuf.length, 8);
    footer.writeUInt32LE(bloomBuf.length, 12);
    footer.writeUInt32LE(digest, 16);
    MAGIC.copy(footer, 20);

    const fd = fs.openSync(this.filePath, 'w');
    try {
      fs.writeSync(fd, payload);
      fs.writeSync(fd, footer);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    return {
      filePath: this.filePath,
      count: this.count,
      sizeBytes: payload.length + footer.length,
      minKey: this.minKey,
      maxKey: this.maxKey,
      bloomOffset
    };
  }
}

export class SSTableReader {
  constructor(filePath) {
    this.filePath = filePath;
    this.buf = null;
    this.index = [];
    this.bloom = null;
    this.dataEnd = 0;
  }

// todo: support configurable zstd/lz4 block compression for cold levels
  open() {
    this.buf = fs.readFileSync(this.filePath);
    if (this.buf.length < FOOTER_SIZE) throw new CorruptionError('SSTable smaller than footer');
    const fOff = this.buf.length - FOOTER_SIZE;
    const footer = this.buf.subarray(fOff);
    if (!footer.subarray(20, 26).equals(MAGIC)) {
      throw new CorruptionError('Invalid SSTable magic');
    }
    const indexOffset = Number(footer.readBigUInt64LE(0));
    const indexLen = footer.readUInt32LE(8);
    const bloomLen = footer.readUInt32LE(12);
    const expectedCrc = footer.readUInt32LE(16);
    const metaEnd = indexOffset + indexLen + bloomLen;
    const actualCrc = crc32(this.buf.subarray(0, metaEnd));
    if (expectedCrc !== actualCrc) {
      throw new ChecksumError(0, expectedCrc, actualCrc);
    }

    this.dataEnd = indexOffset;
    let pos = indexOffset;
    const cnt = readVarint(this.buf, pos);
    pos = cnt.nextOffset;
    for (let i = 0; i < cnt.value; i++) {
      const kl = readVarint(this.buf, pos);
      pos = kl.nextOffset;
      const key = Buffer.from(this.buf.subarray(pos, pos + kl.value));
      pos += kl.value;
      const off = readU64LE(this.buf, pos);
      pos += 8;
      this.index.push({ key, offset: off });
    }
    const bloomStart = indexOffset + indexLen;
    this.bloom = BloomFilter.deserialize(this.buf.subarray(bloomStart, bloomStart + bloomLen));
    return this;
  }

  _readAt(pos) {
    const deleted = this.buf[pos] === 1;
    const seq = readU64LE(this.buf, pos + 1);
    const kl = readVarint(this.buf, pos + 9);
    const key = Buffer.from(this.buf.subarray(kl.nextOffset, kl.nextOffset + kl.value));
    const vl = readVarint(this.buf, kl.nextOffset + kl.value);
    const val = Buffer.from(this.buf.subarray(vl.nextOffset, vl.nextOffset + vl.value));
    return {
      entry: { key, val, seq, deleted },
      nextOffset: vl.nextOffset + vl.value
    };
  }


  get(key) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    if (this.bloom && !this.bloom.mightContain(k)) return null;
    if (this.index.length === 0) return null;
    let lo = 0;
    let hi = this.index.length - 1;
    let start = this.index[0].offset;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const cmp = Buffer.compare(this.index[mid].key, k);
      if (cmp <= 0) {
        start = this.index[mid].offset;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    let pos = start;
    while (pos < this.dataEnd) {
      const { entry, nextOffset } = this._readAt(pos);
      const cmp = Buffer.compare(entry.key, k);
      if (cmp === 0) return entry;
      if (cmp > 0) break;
      pos = nextOffset;
    }
    return null;
  }

  verify() {
    if (!this.buf || this.buf.length < FOOTER_SIZE) return false;
    const footer = this.buf.subarray(this.buf.length - FOOTER_SIZE);
    const indexOffset = Number(footer.readBigUInt64LE(0));
    const indexLen = footer.readUInt32LE(8);
    const bloomLen = footer.readUInt32LE(12);
    const expected = footer.readUInt32LE(16);
    return crc32(this.buf.subarray(0, indexOffset + indexLen + bloomLen)) === expected;
  }

  entries() {
    const out = [];
    let pos = 0;
    while (pos < this.dataEnd) {
      const res = this._readAt(pos);
      out.push(res.entry);
      pos = res.nextOffset;
    }
    return out;
  }
}
