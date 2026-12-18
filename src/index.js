const IDX_PREFIX = '_idx:';

function normalizeIndexedValues(raw) {
  if (raw === undefined || raw === null) return [];
  const s = String(raw);
  return s.length > 0 ? [s] : [];
}


export class IndexManager {
  constructor(store) {
    this.store = store;
    this.indexes = new Map();
  }

  define(name, extractor) {
    if (!name || typeof extractor !== 'function') {
      throw new Error('Index name and extractor function are required');
    }
    this.indexes.set(String(name), extractor);
    return this;
  }

  _indexKey(idxName, valStr, pk) {
    return `${IDX_PREFIX}${idxName}:${valStr}\u0000${pk}`;
  }

  _parseDoc(raw) {
    try {
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch {
      return null;
    }
  }


  putDocument(key, doc, opts = {}) {
    const pk = String(key);
    const payload = typeof doc === 'string' ? doc : JSON.stringify(doc);
    const obj = this._parseDoc(doc);
    const batch = this.store.batch();

    const prevRaw = this.store.get(pk);
    if (prevRaw !== null) {
      const prevDoc = this._parseDoc(prevRaw);
      if (prevDoc) {
        for (const [idxName, extractor] of this.indexes.entries()) {
          const oldVals = normalizeIndexedValues(extractor(prevDoc, pk));
          for (const ov of oldVals) {
            batch.del(this._indexKey(idxName, ov, pk));
          }
        }
      }
    }

    batch.put(pk, payload, opts);
    if (obj) {
      for (const [idxName, extractor] of this.indexes.entries()) {
        const vals = normalizeIndexedValues(extractor(obj, pk));
        for (const v of vals) {
          batch.put(this._indexKey(idxName, v, pk), pk, opts);
        }
      }
    }
    return this.store.commitBatch(batch);
  }

  deleteDocument(key) {
    const pk = String(key);
    const prevRaw = this.store.get(pk);
    if (prevRaw === null) return false;
    const batch = this.store.batch();
    batch.del(pk);
    const prevDoc = this._parseDoc(prevRaw);
    if (prevDoc) {
      for (const [idxName, extractor] of this.indexes.entries()) {
        const vals = normalizeIndexedValues(extractor(prevDoc, pk));
        for (const v of vals) {
          batch.del(this._indexKey(idxName, v, pk));
        }
      }
    }
    this.store.commitBatch(batch);
    return true;
  }

  find(idxName, query = {}) {
    if (!this.indexes.has(idxName)) throw new Error(`Unknown index: ${idxName}`);
    let prefix = `${IDX_PREFIX}${idxName}:`;
    if (query.eq !== undefined) {
      prefix = `${IDX_PREFIX}${idxName}:${String(query.eq)}\u0000`;
    } else if (query.prefix !== undefined) {
      prefix = `${IDX_PREFIX}${idxName}:${String(query.prefix)}`;
    }

    const res = this.store.scan({ prefix, limit: query.limit });
    const out = [];
    const seen = new Set();
    for (const item of res.items) {
      const pk = item.value;
      if (seen.has(pk)) continue;
      seen.add(pk);
      const rawDoc = this.store.get(pk);
      if (rawDoc === null) continue;
      out.push({ key: pk, doc: this._parseDoc(rawDoc) || rawDoc });
    }
    return out;
  }
}
