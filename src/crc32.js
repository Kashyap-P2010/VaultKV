const POLY = 0xedb88320;
const TABLE = new Uint32Array(256);

for (let i = 0; i < 256; i++) {
  let c = i;
  for (let b = 0; b < 8; b++) {
    c = (c & 1) ? (POLY ^ (c >>> 1)) : (c >>> 1);
  }
  TABLE[i] = c >>> 0;
}


export function crc32(buf, seed = 0) {
  let c = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) {
    c = TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export function verifyCrc32(buf, expected) {
  return crc32(buf) === (expected >>> 0);
}

export function combineCrc32(a, b) {
  return ((a >>> 0) ^ (b >>> 0)) >>> 0;
}
