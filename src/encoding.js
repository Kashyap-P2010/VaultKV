export function writeVarint(val) {
  let n = val >>> 0;
  const bytes = [];
  while (n >= 0x80) {
    bytes.push((n & 0x7f) | 0x80);
    n >>>= 7;
  }
  bytes.push(n);
  return Buffer.from(bytes);
}


export function readVarint(buf, offset) {
  let res = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    res |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) {
      return { value: res >>> 0, nextOffset: pos };
    }
    shift += 7;
    if (shift > 35) throw new Error('Varint overflow');
  }
  throw new Error('Truncated varint');
}

export function encodeU64LE(num) {
  const buf = Buffer.allocUnsafe(8);
  buf.writeBigUInt64LE(BigInt(num), 0);
  return buf;
}

export function readU64LE(buf, offset) {
  return Number(buf.readBigUInt64LE(offset));
}
