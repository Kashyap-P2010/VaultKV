import { mergeSortedEntries } from './merge_iter.js';


function toBuf(k) {
  if (k === undefined || k === null) return null;
  return Buffer.isBuffer(k) ? k : Buffer.from(String(k));
}


export function executeScan(engine, opts = {}) {
  const sources = [engine.mem.entries()];
  for (const lvl of engine.levelTables) {
    for (const tbl of lvl) {
      sources.push(tbl.reader.entries());
    }
  }

  const maxSeq = opts.seq !== undefined ? opts.seq : Number.MAX_SAFE_INTEGER;
  const nowMs = opts.nowMs || Date.now();
  const merged = mergeSortedEntries(sources, {
    dropTombstones: true,
    dropExpired: true,
    maxSeq,
    nowMs
  });

  let gte = toBuf(opts.gte);
  let gt = toBuf(opts.gt);
  const lte = toBuf(opts.lte);
  const lt = toBuf(opts.lt);
  const prefix = toBuf(opts.prefix);

  const filtered = [];
  for (const e of merged) {
    if (prefix) {
      if (e.key.length < prefix.length || Buffer.compare(e.key.subarray(0, prefix.length), prefix) !== 0) {
        continue;
      }
    }
    if (gte && Buffer.compare(e.key, gte) < 0) continue;
    if (gt && Buffer.compare(e.key, gt) <= 0) continue;
    const effLte = opts.lt ? null : lte;
    const effLt = opts.lt ? toBuf(opts.lt) : lt;
    if (effLte && Buffer.compare(e.key, effLte) > 0) continue;
    if (effLt && Buffer.compare(e.key, effLt) >= 0) continue;
    filtered.push(e);
  }

  if (opts.reverse) {
    filtered.reverse();
  }

  if (opts.limit && filtered.length > opts.limit) {
    return { items: filtered.slice(0, opts.limit), nextCursor: null };
  }
  return { items: filtered, nextCursor: null };
}
