# VaultKV (1.0.0)
no dependecy needed, embedded lsm-tree sotrage engine, framed tcp server/client and with an interactive cli/repl in esm node.js

## Quick Test After Unzipping (No `npm install` Needed)

```bash
# full test suite
npm test

# interactive demo run
node demo.mjs
node demo.mjs --all

# basic local web playground
node bin/vaultkv.js web --port 8080

# Run full interactive storage/crash-recovery tour
node bin/vaultkv.js demo

# extra: launch interactive kv shell
node bin/vaultkv.js repl --dir ./my-db

# run write/read benchmark
node bin/vaultkv.js bench --ops 5000

# Verify WAL & SSTable CRC32 checksums on disk (extra)
node bin/vaultkv.js verify --dir ./my-db
```

## Architecture
- Write-Ahead Log: store changes safely, check corrupted data, supports atomic batch writes and log recovery
- MemTable: Uses a SkipList to sotre data in memory
- SSTables and BlockCache: stores data in compressed blocks, bloom filter for faster lookups, caches freq. accessed blocks
- Compaction and manifest: organize sotred data, remove outdated versions, clean up expired records
- Range scans and transactions: supports forward/reverse scans, pagination, secondary indexes, and conflict detection during transactions
- TCP Server and Client: Comms between server/cleint, with data validation and multiple requests or token authentication (optional)

## Examples
```bash
node examples/quickstart.js
node examples/crash_recovery.js
```
