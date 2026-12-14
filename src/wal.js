import fs from 'node:fs';
import { crc32 } from './crc32.js';
import { ChecksumError, CorruptionError } from './errors.js';

export const OP_PUT = 1;
export const OP_DEL = 2;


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

  _writeFrame(op, keyBuf, valBuf) {
    const bodyLen = 1 + 4 + 4 + keyBuf.length + valBuf.length;
    const frame = Buffer.allocUnsafe(4 + bodyLen + 4);
    frame.writeUInt32LE(bodyLen, 0);
    frame.writeUInt8(op, 4);
    frame.writeUInt32LE(keyBuf.length, 5);
    frame.writeUInt32LE(valBuf.length, 9);
    keyBuf.copy(frame, 13);
    valBuf.copy(frame, 13 + keyBuf.length);
    const body = frame.subarray(4, 4 + bodyLen);
    frame.writeUInt32LE(crc32(body), 4 + bodyLen);
    fs.writeSync(this.fd, frame);
    this.bytesWritten += frame.length;
    if (this.syncWrites) fs.fsyncSync(this.fd);
    return frame.length;
  }


  appendPut(key, val) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    const v = Buffer.isBuffer(val) ? val : Buffer.from(String(val));
    return this._writeFrame(OP_PUT, k, v);
  }

  appendDel(key) {
    const k = Buffer.isBuffer(key) ? key : Buffer.from(String(key));
    return this._writeFrame(OP_DEL, k, Buffer.alloc(0));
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
      const kLen = body.readUInt32LE(1);
      const vLen = body.readUInt32LE(5);
      if (9 + kLen + vLen !== bodyLen) {
        if (this.strictRecovery) throw new CorruptionError(`Length header mismatch at ${pos}`);
        break;
      }
      const key = Buffer.from(body.subarray(9, 9 + kLen));
      const val = Buffer.from(body.subarray(9 + kLen, 9 + kLen + vLen));
      out.push({ op, key, val });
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

  reset() {
    if (this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
    }
    if (fs.existsSync(this.filePath)) {
      fs.truncateSync(this.filePath, 0);
    }
    this.fd = fs.openSync(this.filePath, 'a+');
    this.bytesWritten = 0;
  }

  close() {
    if (this.fd !== null) {
      fs.closeSync(this.fd);
      this.fd = null;
    }
  }
}
