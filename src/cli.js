import fs from 'node:fs';
import path from 'node:path';
import { SSTableReader } from './sstable.js';

export function parseCliArgs(argv) {
  const args = argv.slice(2);
  const cmd = args[0] && !args[0].startsWith('--') ? args[0] : 'help';
  const flags = {};
  for (let i = (cmd === 'help' ? 0 : 1); i < args.length; i++) {
    const tok = args[i];
    if (tok.startsWith('--')) {
      const k = tok.slice(2);
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        flags[k] = next;
        i += 1;
      } else {
        flags[k] = true;
      }
    }
  }
  return { cmd, flags };
}

export function verifyDirectory(dir) {
  if (!fs.existsSync(dir)) return { ok: false, sstCount: 0, errors: ['Directory does not exist'] };
  const sstFiles = fs.readdirSync(dir).filter((f) => f.endsWith('.sst'));
  const errors = [];
  for (const sf of sstFiles) {
    try {
      const rd = new SSTableReader(path.join(dir, sf)).open();
      if (!rd.verify()) errors.push(`CRC failed: ${sf}`);
    } catch (err) {
      errors.push(`${sf}: ${err.message}`);
    }
  }
  return { ok: errors.length === 0, sstCount: sstFiles.length, errors };
}
