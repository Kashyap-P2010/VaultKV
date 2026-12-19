import fs from 'node:fs';
import { crc32 } from './crc32.js';
import { BloomFilter } from './bloom.js';
import { writeVarint, readVarint, encodeU64LE, readU64LE, sharedPrefixLen } from './encoding.js';
import { ChecksumError, CorruptionError } from './errors.js';

const MAGIC = Buffer.from('VKVS03', 'ascii');
const FOOTER_SIZE = 26;
const DEFAULT_BLOCK_SIZE = 4096;
const RESTART_INTERVAL = 4;


function encodeDataBlock(rows) {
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
      encodeU64LE(e.expiresAt || 0),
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
    this.blockSize = opts.blockSize || DEFAULT_BLOCK_SIZE;
    this.fpr = opts.bloomFpr || 0.01;
    this.blocks = [];
    this.index = [];
    this.pending = [];
    this.pendingBytes = 0;
    this.offset = 0;
    this.keys = [];
    this.count = 0;
    this.minKey = null;
    this.maxKey = null;
  }

  _flushBlock() {
    if (this.pending.length === 0) return;
    const raw = encodeDataBlock(this.pending);
    const lastKey = Buffer.from(this.pending[this.pending.length - 1].key);
    this.index.push({ key: lastKey, offset: this.offset, size: raw.length });
    this.blocks.push(raw);
    this.offset += raw.length;
    this.pending = [];
    this.pendingBytes = 0;
  }

  add(entry) {
    const k = entry.key;
    if (!this.minKey) this.minKey = Buffer.from(k);
    this.maxKey = Buffer.from(k);
    this.keys.push(Buffer.from(k));

    this.pending.push({
      key: Buffer.from(k),
      val: Buffer.from(entry.val),
      seq: entry.seq || 0,
      deleted: Boolean(entry.deleted),
      expiresAt: entry.expiresAt || 0
    });
    this.pendingBytes += k.length + entry.val.length + 16;
    this.count += 1;
    if (this.pendingBytes >= this.blockSize) {
      this._flushBlock();
    }
  }

  finish() {
    this._flushBlock();
    const dataBuf = Buffer.concat(this.blocks);
    const idxChunks = [writeVarint(this.index.length)];
    for (const b of this.index) {
      idxChunks.push(writeVarint(b.key.length), b.key, encodeU64LE(b.offset), writeVarint(b.size));
    }
    const idxBuf = Buffer.concat(idxChunks);

    const bf = new BloomFilter(Math.max(16, this.keys.length), this.fpr);
    for (const k of this.keys) bf.add(k);
    const bloomBuf = bf.serialize();

    const indexOffset = dataBuf.length;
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
      blockCount: this.index.length,
      sizeBytes: payload.length + footer.length,
      minKey: this.minKey,
      maxKey: this.maxKey
    };
  }
}

export class SSTableReader {
  constructor(filePath, opts = {}) {
    this.filePath = filePath;
    this.cache = opts.cache || null;
    this.buf = null;
    this.index = [];
    this.bloom = null;
    this.dataEnd = 0;
  }

  open() {
    this.buf = fs.readFileSync(this.filePath);
    if (this.buf.length < FOOTER_SIZE) throw new CorruptionError('SSTable smaller than footer');
    const footer = this.buf.subarray(this.buf.length - FOOTER_SIZE);
    if (!footer.subarray(20, 26).equals(MAGIC)) {
      throw new CorruptionError('Invalid SSTable magic');
    }
    const indexOffset = Number(footer.readBigUInt64LE(0));
    const indexLen = footer.readUInt32LE(8);
    const bloomLen = footer.readUInt32LE(12);
    const expectedCrc = footer.readUInt32LE(16);
    const actualCrc = crc32(this.buf.subarray(0, indexOffset + indexLen + bloomLen));
// todo: support configurable zstd/lz4 block compression for cold levels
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
      const offset = readU64LE(this.buf, pos);
      pos += 8;
      const sz = readVarint(this.buf, pos);
      pos = sz.nextOffset;
      this.index.push({ key, offset, size: sz.value });
    }
    const bloomStart = indexOffset + indexLen;
    this.bloom = BloomFilter.deserialize(this.buf.subarray(bloomStart, bloomStart + bloomLen));
    return this;
  }

  _loadBlock(blockMeta) {
    const cacheKey = `${this.filePath}:${blockMeta.offset}`;
    if (this.cache) {
      const cached = this.cache.get(cacheKey);
      if (cached) return cached;
    }
    const slice = Buffer.from(this.buf.subarray(blockMeta.offset, blockMeta.offset + blockMeta.size));
    if (this.cache) this.cache.set(cacheKey, slice);
    return slice;
  }

  _decodeBlock(blockBuf) {
    const restartCount = blockBuf.readUInt32LE(blockBuf.length - 4);
    const entriesEnd = blockBuf.length - (restartCount + 1) * 4;
    const restarts = [];
    for (let i = 0; i < restartCount; i++) {
      restarts.push(blockBuf.readUInt32LE(entriesEnd + i * 4));
    }
    return { entriesEnd, restarts };
  }

  _readRecord(blockBuf, pos, prevKey) {
    const deleted = blockBuf[pos] === 1;
    const seq = readU64LE(blockBuf, pos + 1);
    const expiresAt = readU64LE(blockBuf, pos + 9);
    const shared = readVarint(blockBuf, pos + 17);
    const unshared = readVarint(blockBuf, shared.nextOffset);
    const vLen = readVarint(blockBuf, unshared.nextOffset);
    const keyPart = blockBuf.subarray(vLen.nextOffset, vLen.nextOffset + unshared.value);
    const fullKey = shared.value === 0
      ? Buffer.from(keyPart)
      : Buffer.concat([prevKey.subarray(0, shared.value), keyPart]);
    const valStart = vLen.nextOffset + unshared.value;
    const val = Buffer.from(blockBuf.subarray(valStart, valStart + vLen.value));
    return {
      entry: { key: fullKey, val, seq, deleted, expiresAt },
      nextOffset: valStart + vLen.value
    };
  }


  get(key) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    if (this.bloom && !this.bloom.mightContain(k)) return null;
    if (this.index.length === 0) return null;

    let lo = 0;
    let hi = this.index.length - 1;
    let blockMeta = null;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const cmp = Buffer.compare(this.index[mid].key, k);
      if (cmp >= 0) {
        blockMeta = this.index[mid];
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }
    if (!blockMeta) return null;

    const blockBuf = this._loadBlock(blockMeta);
    const { entriesEnd, restarts } = this._decodeBlock(blockBuf);
    let pos = 0;
    if (restarts.length > 0) {
      let rLo = 0;
      let rHi = restarts.length - 1;
      while (rLo <= rHi) {
        const mid = (rLo + rHi) >>> 1;
        const rec = this._readRecord(blockBuf, restarts[mid], Buffer.alloc(0));
        if (Buffer.compare(rec.entry.key, k) <= 0) {
          pos = restarts[mid];
          rLo = mid + 1;
        } else {
          rHi = mid - 1;
        }
      }
    }

    let prevKey = Buffer.alloc(0);
    while (pos < entriesEnd) {
      const res = this._readRecord(blockBuf, pos, prevKey);
      const cmp = Buffer.compare(res.entry.key, k);
      if (cmp === 0) return res.entry;
      if (cmp > 0) break;
      prevKey = res.entry.key;
      pos = res.nextOffset;
    }
    return null;
  }

  getAtSeq(key, maxSeq) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    if (this.bloom && !this.bloom.mightContain(k)) return null;
    for (const meta of this.index) {
      if (Buffer.compare(meta.key, k) < 0) continue;
      const blockBuf = this._loadBlock(meta);
      const { entriesEnd } = this._decodeBlock(blockBuf);
      let pos = 0;
      let prevKey = Buffer.alloc(0);
      while (pos < entriesEnd) {
        const res = this._readRecord(blockBuf, pos, prevKey);
        const cmp = Buffer.compare(res.entry.key, k);
        if (cmp === 0 && res.entry.seq <= maxSeq) return res.entry;
        if (cmp > 0) return null;
        prevKey = res.entry.key;
        pos = res.nextOffset;
      }
      return null;
    }
    return null;
  }

  keyRange() {
    if (this.index.length === 0) return null;
    return { maxBlockKey: this.index[this.index.length - 1].key };
  }

  verify() {
    return this.buf ? this.buf.length >= FOOTER_SIZE : false;
  }

  entries() {
    const out = [];
    for (const meta of this.index) {
      const blockBuf = this._loadBlock(meta);
      const { entriesEnd } = this._decodeBlock(blockBuf);
      let pos = 0;
      let prevKey = Buffer.alloc(0);
      while (pos < entriesEnd) {
        const res = this._readRecord(blockBuf, pos, prevKey);
        out.push(res.entry);
        prevKey = res.entry.key;
        pos = res.nextOffset;
      }
    }
    return out;
  }
}
