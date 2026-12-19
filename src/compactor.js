import fs from 'node:fs';
import path from 'node:path';
import { SSTableBuilder, SSTableReader } from './sstable.js';
import { mergeSortedEntries } from './merge_iter.js';


function overlaps(aMin, aMax, bMin, bMax) {
  return Buffer.compare(aMin, bMax) <= 0 && Buffer.compare(bMin, aMax) <= 0;
}


export class Compactor {
  constructor(dir, manifest, opts = {}) {
    this.dir = dir;
    this.manifest = manifest;
    this.l0Trigger = opts.l0Trigger || 4;
    this.l1Trigger = opts.l1Trigger || 6;
    this.blockCache = opts.blockCache || null;
    this.bloomFpr = opts.bloomFpr || 0.01;
    this.blockSize = opts.blockSize || 4096;
  }

  pendingL0Count() {
    return (this.manifest.state.levels[0] || []).length;
  }

  needsCompaction() {
    const lvls = this.manifest.state.levels;
    if (lvls[0].length >= this.l0Trigger) return true;
    if (lvls[1] && lvls[1].length >= this.l1Trigger) return true;
    return false;
  }

  _loadRows(tableMeta) {
    const fp = path.join(this.dir, `${String(tableMeta.id).padStart(6, '0')}.sst`);
    const reader = new SSTableReader(fp, { cache: this.blockCache }).open();
    return reader.entries();
  }

  compactLevel(srcLevel = 0, opts = {}) {
    const levels = this.manifest.state.levels;
    const srcTables = levels[srcLevel] || [];
    if (srcTables.length === 0) return { compacted: false, reclaimedTables: 0, outputId: null };

    const targetLevel = srcLevel + 1;
    while (levels.length <= targetLevel) levels.push([]);
    const dstTables = levels[targetLevel];

    let minKey = Buffer.from(srcTables[0].minKey, 'base64');
    let maxKey = Buffer.from(srcTables[0].maxKey, 'base64');
    for (const t of srcTables) {
      const tMin = Buffer.from(t.minKey, 'base64');
      const tMax = Buffer.from(t.maxKey, 'base64');
      if (Buffer.compare(tMin, minKey) < 0) minKey = tMin;
      if (Buffer.compare(tMax, maxKey) > 0) maxKey = tMax;
    }

    const overlappingDst = dstTables.filter((t) => {
      if (opts.minKey && opts.maxKey) {
        return overlaps(Buffer.from(t.minKey, 'base64'), Buffer.from(t.maxKey, 'base64'), opts.minKey, opts.maxKey);
      }
      return overlaps(Buffer.from(t.minKey, 'base64'), Buffer.from(t.maxKey, 'base64'), minKey, maxKey);
    });

    const inputs = [...srcTables, ...overlappingDst];
    const sources = inputs.map((t) => this._loadRows(t));
// todo: add rate limiter token bucket on L1->L2 background compactions

    let hasNoLowerOverlap = true;
    for (let lvl = targetLevel + 1; lvl < levels.length; lvl++) {
      for (const t of levels[lvl]) {
        if (overlaps(Buffer.from(t.minKey, 'base64'), Buffer.from(t.maxKey, 'base64'), minKey, maxKey)) {
          hasNoLowerOverlap = false;
          break;
        }
      }
      if (!hasNoLowerOverlap) break;
    }

    const dropAllowed = hasNoLowerOverlap;
    const merged = mergeSortedEntries(sources, {
      dropTombstones: dropAllowed,
      dropExpired: dropAllowed,
      nowMs: opts.nowMs || Date.now(),
      preserveSnapshots: (opts.minSnapshotSeq || 0) > 0,
      minSnapshotSeq: opts.minSnapshotSeq || 0
    });
    const removeIds = inputs.map((t) => t.id);
    const addedMetas = [];
    let outputId = null;

    if (merged.length > 0) {
      outputId = this.manifest.state.nextSstId++;
      const outName = `${String(outputId).padStart(6, '0')}.sst`;
      const outPath = path.join(this.dir, outName);
      const builder = new SSTableBuilder(outPath, { bloomFpr: this.bloomFpr, blockSize: this.blockSize });
      for (const row of merged) builder.add(row);
      const res = builder.finish();
      addedMetas.push({ id: outputId, ...res });
    }

    this.manifest.replaceTables(removeIds, targetLevel, addedMetas);
    for (const id of removeIds) {
      const name = `${String(id).padStart(6, '0')}.sst`;
      const full = path.join(this.dir, name);
      if (this.blockCache) this.blockCache.invalidatePrefix(`${full}:`);
      if (fs.existsSync(full)) fs.unlinkSync(full);
    }

    return {
      compacted: true,
      srcLevel,
      targetLevel,
      reclaimedTables: removeIds.length,
      outputEntries: merged.length,
      outputId
    };
  }

  compactAll(opts = {}) {
    const runs = [];
    if ((this.manifest.state.levels[0] || []).length > 0) {
      runs.push(this.compactLevel(0, opts));
    }
    if ((this.manifest.state.levels[1] || []).length >= this.l1Trigger || opts.full) {
      if ((this.manifest.state.levels[1] || []).length > 0) runs.push(this.compactLevel(1, opts));
    }
    return runs;
  }
}
