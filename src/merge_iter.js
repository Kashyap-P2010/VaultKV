export function mergeSortedEntries(sources, opts = {}) {
  const streams = sources.map((rows) => ({ rows, idx: 0 }));
  const out = [];
  const dropTombstones = Boolean(opts.dropTombstones);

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

    let winner = null;
    for (const st of streams) {
      while (st.idx < st.rows.length && Buffer.compare(st.rows[st.idx].key, minKey) === 0) {
        const cand = st.rows[st.idx];
        st.idx += 1;
        if (!winner || (cand.seq || 0) > (winner.seq || 0)) {
          winner = cand;
        }
      }
    }

    if (winner) {
      if (!(dropTombstones && winner.deleted) && winner.key.length > 0) {
        out.push(winner);
      }
    }
  }
  return out;
}
