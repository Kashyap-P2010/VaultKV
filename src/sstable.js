import fs from 'node:fs';
import { crc32 } from './crc32.js';
import { writeVarint, encodeU64LE } from './encoding.js';

const MAGIC = Buffer.from('VKVS01', 'ascii');
const FOOTER_SIZE = 22;


export class SSTableBuilder {
  constructor(filePath) {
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

    if (this.count % 16 === 0) {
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
