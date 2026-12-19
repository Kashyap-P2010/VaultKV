import { crc32 } from './crc32.js';
import { VaultError, PayloadTooLargeError } from './errors.js';

export const FRAME_MAGIC = 0x564b;
const HEADER_LEN = 10;


export function encodeFrame(reqId, cmd, payload = {}) {
  const json = Buffer.from(JSON.stringify({ cmd, payload }), 'utf8');
  const pkt = Buffer.allocUnsafe(HEADER_LEN + json.length + 4);
  pkt.writeUInt16BE(FRAME_MAGIC, 0);
  pkt.writeUInt32BE(reqId >>> 0, 2);
  pkt.writeUInt32BE(json.length, 6);
  json.copy(pkt, HEADER_LEN);
  pkt.writeUInt32LE(crc32(json), HEADER_LEN + json.length);
  return pkt;
}

export class FrameDecoder {
  constructor(maxFrameBytes = 1048576) {
    this.maxFrameBytes = maxFrameBytes;
    this.buf = Buffer.alloc(0);
    this.offset = 0;
  }

  reset() {
    this.buf = Buffer.alloc(0);
    this.offset = 0;
  }

  push(chunk) {
    if (!chunk || chunk.length === 0) return [];
    const unread = this.buf.length - this.offset;
    if (unread === 0) {
      this.buf = chunk;
      this.offset = 0;
    } else {
      const next = Buffer.allocUnsafe(unread + chunk.length);
      this.buf.copy(next, 0, this.offset);
      chunk.copy(next, unread);
      this.buf = next;
      this.offset = 0;
// todo: support binary streaming values without json envelope overhead
    }

    const frames = [];
    while (this.buf.length - this.offset >= HEADER_LEN + 4) {
      const magic = this.buf.readUInt16BE(this.offset);
      if (magic !== FRAME_MAGIC) {
        this.reset();
        throw new VaultError('Invalid wire frame magic', 'ERR_PROTOCOL');
      }
      const reqId = this.buf.readUInt32BE(this.offset + 2);
      const len = this.buf.readUInt32BE(this.offset + 6);
      if (len > this.maxFrameBytes) {
        this.reset();
        throw new PayloadTooLargeError(len, this.maxFrameBytes);
      }
      const total = HEADER_LEN + len + 4;
      if (this.buf.length - this.offset < total) break;

      const bodyStart = this.offset + HEADER_LEN;
      const body = this.buf.subarray(bodyStart, bodyStart + len);
      const expected = this.buf.readUInt32LE(bodyStart + len);
      if (crc32(body) !== expected) {
        this.reset();
        throw new VaultError('Wire frame checksum mismatch', 'ERR_CHECKSUM');
      }
      const parsed = JSON.parse(body.toString('utf8'));
      frames.push({ reqId, cmd: parsed.cmd, payload: parsed.payload || {} });
      this.offset += total;
    }

    if (this.offset === this.buf.length) {
      this.buf = Buffer.alloc(0);
      this.offset = 0;
    }
    return frames;
  }
}

export function isFrameComplete(buf) {
  if (!buf || buf.length < 14) return false;
  const len = buf.readUInt32BE(6);
  return buf.length >= 14 + len;
}
