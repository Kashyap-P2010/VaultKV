import fs from 'node:fs';
import { crc32 } from './crc32.js';
import { ChecksumError, CorruptionError } from './errors.js';

export const OP_PUT = 1;
export const OP_DEL = 2;
export const OP_BATCH = 3;


export class WriteAheadLog {
  constructor(filePath, opts = {}) {
    this.filePath = filePath;
    this.syncWrites = opts.syncWrites !== false;
    this.strictRecovery = Boolean(opts.strictRecovery);
    this.fd = null;
    this.bytesWritten = 0;
  }

  open() {
    this.fd = fs.openSync(this.filePath, 'a+');
    const st = fs.fstatSync(this.fd);
    this.bytesWritten = st.size;
    return this;
  }

  _writeFrame(op, keyBuf, valBuf, expiresAt = 0) {
    const bodyLen = 1 + 8 + 4 + 4 + keyBuf.length + valBuf.length;
    const frame = Buffer.allocUnsafe(4 + bodyLen + 4);
    frame.writeUInt32LE(bodyLen, 0);
    frame.writeUInt8(op, 4);
    frame.writeBigUInt64LE(BigInt(expiresAt || 0), 5);
    frame.writeUInt32LE(keyBuf.length, 13);
    frame.writeUInt32LE(valBuf.length, 17);
    keyBuf.copy(frame, 21);
    valBuf.copy(frame, 21 + keyBuf.length);
    const body = frame.subarray(4, 4 + bodyLen);
    frame.writeUInt32LE(crc32(body), 4 + bodyLen);
    fs.writeSync(this.fd, frame);
    this.bytesWritten += frame.length;
    if (this.syncWrites) fs.fsyncSync(this.fd);
    return frame.length;
  }


  appendPut(key, val, expiresAt = 0) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    const v = Buffer.isBuffer(val) ? val : Buffer.from(String(val));
    return this._writeFrame(OP_PUT, k, v, expiresAt);
  }

  appendDel(key) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    return this._writeFrame(OP_DEL, k, Buffer.alloc(0));
  }


  appendBatch(items) {
    const parts = [Buffer.allocUnsafe(4)];
    parts[0].writeUInt32LE(items.length, 0);
    for (const item of items) {
      const k = Buffer.isBuffer(item.key) ? item.key : Buffer.from(String(item.key));
      const v = item.type === 'DEL'
        ? Buffer.alloc(0)
        : (Buffer.isBuffer(item.val) ? item.val : Buffer.from(String(item.val)));
      const hdr = Buffer.allocUnsafe(17);
      hdr.writeUInt8(item.type === 'DEL' ? OP_DEL : OP_PUT, 0);
      hdr.writeBigUInt64LE(BigInt(item.expiresAt || 0), 1);
      hdr.writeUInt32LE(k.length, 9);
      hdr.writeUInt32LE(v.length, 13);
      parts.push(hdr, k, v);
    }
    const payload = Buffer.concat(parts);
    return this._writeFrame(OP_BATCH, payload, Buffer.alloc(0), 0);
  }

  replayWithStats() {
    if (!fs.existsSync(this.filePath)) return { records: [], truncatedBytes: 0 };
    const buf = fs.readFileSync(this.filePath);
    const out = [];
    let pos = 0;
    let validEnd = 0;

    while (pos + 4 <= buf.length) {
      const bodyLen = buf.readUInt32LE(pos);
      if (bodyLen < 9 || bodyLen > 64 * 1024 * 1024) {
        if (this.strictRecovery) throw new CorruptionError(`Invalid WAL record length ${bodyLen} at ${pos}`);
        break;
      }
      const frameEnd = pos + 4 + bodyLen + 4;
      if (frameEnd > buf.length) {
        if (this.strictRecovery) throw new CorruptionError(`Truncated WAL frame at ${pos}`);
        break;
      }
      const body = buf.subarray(pos + 4, pos + 4 + bodyLen);
      const expected = buf.readUInt32LE(pos + 4 + bodyLen);
      const actual = crc32(body);
      if (expected !== actual) {
        if (this.strictRecovery) throw new ChecksumError(pos, expected, actual);
        break;
      }
      const op = body.readUInt8(0);
      const expiresAt = Number(body.readBigUInt64LE(1));
      const kLen = body.readUInt32LE(9);
      const vLen = body.readUInt32LE(13);
      if (17 + kLen + vLen !== bodyLen) {
        if (this.strictRecovery) throw new CorruptionError(`Length header mismatch at ${pos}`);
        break;
      }
      if (op === OP_PUT || op === OP_DEL) {
        const key = Buffer.from(body.subarray(17, 17 + kLen));
        const val = Buffer.from(body.subarray(17 + kLen, 17 + kLen + vLen));
        out.push({ op, key, val, expiresAt });
      } else if (op === OP_BATCH) {
        const b = body.subarray(17, 17 + kLen);
        const count = b.readUInt32LE(0);
        let p = 4;
        const ops = [];
        for (let i = 0; i < count; i++) {
          const subOp = b.readUInt8(p);
          const subExp = Number(b.readBigUInt64LE(p + 1));
          const skLen = b.readUInt32LE(p + 9);
          const svLen = b.readUInt32LE(p + 13);
          p += 17;
          const sk = Buffer.from(b.subarray(p, p + skLen));
          const sv = Buffer.from(b.subarray(p + skLen, p + skLen + svLen));
          p += skLen + svLen;
          ops.push({ op: subOp, key: sk, val: sv, expiresAt: subExp });
        }
        out.push({ op, ops });
      }
      pos = frameEnd;
      validEnd = frameEnd;
    }

    const truncatedBytes = buf.length - validEnd;
    if (truncatedBytes > 0 && this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
      fs.truncateSync(this.filePath, validEnd);
      this.fd = fs.openSync(this.filePath, 'a+');
      this.bytesWritten = validEnd;
    }
    return { records: out, truncatedBytes };
  }

  replay() {
    return this.replayWithStats().records;
  }

  rotateTo(nextPath) {
    this.close();
    const oldPath = this.filePath;
    this.filePath = nextPath;
    this.open();
    if (oldPath !== nextPath && fs.existsSync(oldPath)) {
      fs.unlinkSync(oldPath);
    }
  }

  close() {
    if (this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
    }
  }
}
