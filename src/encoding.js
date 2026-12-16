export function writeVarint(val) {
  let n = val >>> 0;
  if (n < 0x80) return Buffer.from([n]);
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


export function encodeLengthPrefixed(buf) {
  return Buffer.concat([writeVarint(buf.length), buf]);
}

export function decodeLengthPrefixed(buf, offset) {
  const len = readVarint(buf, offset);
  const start = len.nextOffset;
  const end = start + len.value;
  if (end > buf.length) throw new Error('Truncated length-prefixed payload');
  return { data: buf.subarray(start, end), nextOffset: end };
}

export function encodeZigZag(signedVal) {
  const zigzag = ((signedVal << 1) ^ (signedVal >> 31)) >>> 0;
  return writeVarint(zigzag);
}

export function decodeZigZag(buf, offset) {
  const decoded = readVarint(buf, offset);
  const raw = decoded.value;
  const signedVal = (raw >>> 1) ^ -(raw & 1);
  return { value: signedVal, nextOffset: decoded.nextOffset };
}

export function compareCompositeKeys(prefixA, suffixA, prefixB, suffixB) {
  const headCmp = Buffer.compare(prefixA, prefixB);
  if (headCmp !== 0) return headCmp;
  return Buffer.compare(suffixA, suffixB);
}


export function sharedPrefixLen(a, b) {
  const limit = Math.min(a.length, b.length);
  let i = 0;
  while (i < limit && a[i] === b[i]) {
    i += 1;
  }
  return i;
}
