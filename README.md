# VaultKV

Zero-dependency embedded LSM-tree key-value storage engine for Node.js (`>=18`).

## Architecture
- **WAL (`src/wal.js`)**: CRC32-framed append log with automatic rotation across flushes
- **MemTable (`src/memtable.js`)**: Deterministic SkipList with tombstone tracking
- **SSTables (`src/sstable.js`)**: Sorted binary disk tables with sparse index & Bloom filters

```bash
npm test
```

- **Compactor (`src/compactor.js`)**: Multi-level overlap compaction with tombstone preservation
