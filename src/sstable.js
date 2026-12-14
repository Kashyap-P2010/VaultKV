import fs from 'node:fs';
import { crc32 } from './crc32.js';
import { writeVarint, readVarint, encodeU64LE, readU64LE } from './encoding.js';
import { ChecksumError, CorruptionError } from './errors.js';

const MAGIC = Buffer.from('VKVS01', 'ascii');
const FOOTER_SIZE = 22;


export class SSTableBuilder {
  constructor(filePath, opts = {}) {
    this.indexStride = opts.indexStride || 16;
    this.filePath = filePath;
    this.chunks = [];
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

    const kLen = writeVarint(k.length);
    const vLen = writeVarint(v.length);
    const seqBuf = encodeU64LE(entry.seq || 0);
    const flag = Buffer.from([entry.deleted ? 1 : 0]);
    const rec = Buffer.concat([flag, seqBuf, kLen, k, vLen, v]);

    const stride = this.indexStride || 16;
    if (this.count % stride === 0) {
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
    const indexOffset = dataBuf.length;

    const payload = Buffer.concat([dataBuf, idxBuf]);
    const digest = crc32(payload);
    const footer = Buffer.allocUnsafe(FOOTER_SIZE);
    footer.writeBigUInt64LE(BigInt(indexOffset), 0);
    footer.writeUInt32LE(idxBuf.length, 8);
    footer.writeUInt32LE(digest, 12);
    MAGIC.copy(footer, 16);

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
      maxKey: this.maxKey
    };
  }
}

export class SSTableReader {
  constructor(filePath, opts = {}) {
    this.indexStride = opts.indexStride || 16;
    this.filePath = filePath;
    this.buf = null;
    this.index = [];
    this.dataEnd = 0;
// todo: support configurable zstd/lz4 block compression for cold levels
  }

  open() {
    this.buf = fs.readFileSync(this.filePath);
    if (this.buf.length < FOOTER_SIZE) throw new CorruptionError('SSTable smaller than footer');
    const fOff = this.buf.length - FOOTER_SIZE;
    const footer = this.buf.subarray(fOff);
    if (!footer.subarray(16, 22).equals(MAGIC)) {
      throw new CorruptionError('Invalid SSTable magic');
    }
    const indexOffset = Number(footer.readBigUInt64LE(0));
    const indexLen = footer.readUInt32LE(8);
    const expectedCrc = footer.readUInt32LE(12);
    const actualCrc = crc32(this.buf.subarray(0, indexOffset + indexLen));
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
