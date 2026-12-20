import fs from 'node:fs';
import path from 'node:path';
import { crc32, verifyCrc32 } from './crc32.js';
import { atomicWriteFile, ensureDir } from './fsutil.js';
import { ChecksumError, CorruptionError, VaultError } from './errors.js';


export function exportBundle(store, outPath) {
  if (!outPath) throw new VaultError('Output path is required', 'ERR_INVALID_ARG');
  ensureDir(path.dirname(path.resolve(outPath)));
  const items = store.scan({}).items.map((row) => ({
    key: row.key,
    value: Buffer.from(String(row.value), 'utf8').toString('base64'),
    seq: row.seq
  }));
  const payload = JSON.stringify({ format: 'vaultkv-bundle-1', count: items.length, items });
  const checksum = crc32(Buffer.from(payload, 'utf8'));
  const envelope = JSON.stringify({ checksum, payload }, null, 2) + '\n';
  atomicWriteFile(outPath, envelope);
  return { outPath, count: items.length, bytes: Buffer.byteLength(envelope, 'utf8'), checksum };
}

export function readBundle(bundlePath) {
  if (!fs.existsSync(bundlePath)) throw new VaultError(`Backup not found: ${bundlePath}`, 'ERR_NOT_FOUND');
  const raw = JSON.parse(fs.readFileSync(bundlePath, 'utf8'));
  if (!raw || typeof raw.payload !== 'string' || typeof raw.checksum !== 'number') {
    throw new CorruptionError('Malformed VaultKV backup envelope');
  }
  const payloadBuf = Buffer.from(raw.payload, 'utf8');
  if (!verifyCrc32(payloadBuf, raw.checksum)) {
    throw new ChecksumError(0, raw.checksum >>> 0, crc32(payloadBuf));
  }
  return JSON.parse(raw.payload);
}

export function restoreBundle(bundlePath, store) {
  const parsed = readBundle(bundlePath);
  const batch = store.batch();
  for (const row of (parsed.items || [])) {
    batch.put(row.key, Buffer.from(row.value, 'base64'));
  }
  if (batch.length > 0) store.commitBatch(batch);
  return { restored: (parsed.items || []).length, seq: store.engine.seq };
}
