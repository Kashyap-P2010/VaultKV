export function mergeSortedEntries(sources, opts = {}) {
  const streams = sources.map((rows) => ({ rows, idx: 0 }));
  const out = [];
  const dropTombstones = Boolean(opts.dropTombstones);
  const dropExpired = Boolean(opts.dropExpired);
  const nowMs = opts.nowMs || Date.now();
  const maxSeq = opts.maxSeq !== undefined ? opts.maxSeq : Number.MAX_SAFE_INTEGER;
  const minSnapshotSeq = opts.minSnapshotSeq !== undefined ? opts.minSnapshotSeq : 0;

  while (true) {
    let minKey = null;
    for (const st of streams) {
      if (st.idx >= st.rows.length) continue;
      const k = st.rows[st.idx].key;
      if (!minKey || Buffer.compare(k, minKey) < 0) {
        minKey = k;
      }
    }
    if (!minKey) break;

    const versions = [];
    for (const st of streams) {
      while (st.idx < st.rows.length && Buffer.compare(st.rows[st.idx].key, minKey) === 0) {
        versions.push(st.rows[st.idx]);
        st.idx += 1;
      }
    }
    versions.sort((a, b) => (b.seq || 0) - (a.seq || 0));

    if (opts.preserveSnapshots && minSnapshotSeq > 0) {
      let keptVisible = false;
      for (const v of versions) {
        const s = v.seq || 0;
        if (s > minSnapshotSeq) {
          out.push(v);
        } else if (!keptVisible) {
          keptVisible = true;
          const expired = v.expiresAt > 0 && v.expiresAt <= nowMs;
          if (!((dropTombstones && v.deleted) || (dropExpired && expired))) {
            out.push(v);
          }
        }
      }
      continue;
    }

    const winner = versions.find((v) => (v.seq || 0) <= maxSeq);
    if (!winner) continue;
    const expired = winner.expiresAt > 0 && winner.expiresAt <= nowMs;
    if ((dropTombstones && winner.deleted) || (dropExpired && expired)) {
      continue;
    }
    out.push(winner);
  }
  return out;
}
