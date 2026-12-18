import { crc32 } from './crc32.js';
import { VaultError } from './errors.js';

export const FRAME_MAGIC = 0x564b;


export function encodeFrame(reqId, cmd, payload = {}) {
  const json = Buffer.from(JSON.stringify({ cmd, payload }), 'utf8');
  const pkt = Buffer.allocUnsafe(10 + json.length + 4);
  pkt.writeUInt16BE(FRAME_MAGIC, 0);
  pkt.writeUInt32BE(reqId >>> 0, 2);
  pkt.writeUInt32BE(json.length, 6);
  json.copy(pkt, 10);
  pkt.writeUInt32LE(crc32(json), 10 + json.length);
  return pkt;
}

export class FrameDecoder {
  constructor(maxFrameBytes = 1048576) {
    this.maxFrameBytes = maxFrameBytes;
    this.chunks = [];
  }

  push(chunk) {
    this.chunks.push(chunk);
    const merged = Buffer.concat(this.chunks);
    const frames = [];
// todo: support binary streaming values without json envelope overhead
    let pos = 0;

    while (pos + 14 <= merged.length) {
      const magic = merged.readUInt16BE(pos);
      if (magic !== FRAME_MAGIC) {
        throw new VaultError('Invalid wire frame magic', 'ERR_PROTOCOL');
      }
      const reqId = merged.readUInt32BE(pos + 2);
      const len = merged.readUInt32BE(pos + 6);
      if (len > this.maxFrameBytes) {
        throw new VaultError(`Frame exceeds ${this.maxFrameBytes} bytes`, 'ERR_TOO_LARGE');
      }
      if (pos + 10 + len + 4 > merged.length) break;
      const body = merged.subarray(pos + 10, pos + 10 + len);
      const expected = merged.readUInt32LE(pos + 10 + len);
      if (crc32(body) !== expected) {
        throw new VaultError('Wire frame checksum mismatch', 'ERR_CHECKSUM');
      }
      const parsed = JSON.parse(body.toString('utf8'));
      frames.push({ reqId, cmd: parsed.cmd, payload: parsed.payload || {} });
      pos += 10 + len + 4;
    }

    const tail = merged.subarray(pos);
    this.chunks = tail.length > 0 ? [Buffer.from(tail)] : [];
    return frames;
  }
}
