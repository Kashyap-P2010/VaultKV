# VaultKV (1.0.0)

Zero-dependency embedded LSM-tree storage engine, framed TCP server/client, and interactive CLI/REPL in pure Node.js ESM (`>=18`).

## Quick Test After Unzipping (No `npm install` Needed)

```bash
# Run full automated test suite
npm test

# Interactive demo runner
node demo.mjs
node demo.mjs --all

# Launch basic local web playground
node bin/vaultkv.js web --port 8080

# Run full interactive storage/crash-recovery tour
node bin/vaultkv.js demo

# Launch interactive KV shell
node bin/vaultkv.js repl --dir ./my-db

# Run write/read microbenchmark
node bin/vaultkv.js bench --ops 5000

# Verify WAL & SSTable CRC32 checksums on disk
node bin/vaultkv.js verify --dir ./my-db
```

## Architecture Overview
- **Write-Ahead Log (`src/wal.js`, `src/crc32.js`)**: Binary length-prefixed frames with per-record CRC32, atomic `OP_BATCH` multi-key commits, automatic tail truncation repair, and rotation across flushes.
- **SkipList MemTable (`src/memtable.js`)**: Deterministic level-12 SkipList holding MVCC sequence histories and TTL deadlines.
- **SSTable & Block Cache (`src/sstable.js`, `src/block_cache.js`, `src/bloom.js`)**: Prefix-compressed 4KB data blocks with restart points, embedded FNV-1a/Murmur Bloom filters, and O(1) LRU block cache.
- **Leveled Compaction & Manifest (`src/compactor.js`, `src/manifest.js`, `src/merge_iter.js`)**: Atomic manifest tracking, L0->L1->L2 overlap compaction, snapshot-aware MVCC pruning, and expired TTL reclamation.
- **Range Scans, Secondary Indexes & Optimistic TX (`src/range.js`, `src/index.js`, `src/txn.js`)**: Cursor pagination, forward/reverse prefix seeks, atomic multi-value secondary indexes, and optimistic conflict detection.
- **TCP Wire Server & Client (`src/protocol.js`, `src/server.js`, `src/client.js`)**: Length-prefixed CRC32-verified framing over `node:net` with request multiplexing and optional token auth.

## Examples
```bash
node examples/quickstart.js
node examples/crash_recovery.js
```
