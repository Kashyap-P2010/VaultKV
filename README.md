# VaultKV

Embedded LSM-tree key-value database, TCP server, local web UI, and interactive CLI for Node.js.

## Description

VaultKV is a key-value storage engine I built from scratch in Node.js without any third-party packages. Writes go into a CRC-32 write-ahead log and an in-memory SkipList memtable, then flush out to prefix-compressed SSTables with Bloom filters and an LRU block cache. Reads and transactions support MVCC snapshots, TTL keys, bounded range scans, and secondary indexes. On top of the storage engine, there is a local HTTP web UI for inspecting and modifying keys in a browser, an interactive shell (`repl`), and backup export/restore with checksum checks.

## Screenshots
Img of the web playground:
<img width="887" height="812" alt="image" src="https://github.com/user-attachments/assets/4b1555d4-d5cc-4794-afb8-ac19bcf4852d" />


## Getting Started

### Dependencies

* Windows 10/11 (if running the standalone `.exe` from Releases)
* Node.js 18 or higher (only needed if running from source or via `npx`)

### Installing

* Option A (Windows executable): download `vaultkv-demo.exe` from the Releases page.
* Option B (npx): no install needed if Node.js >= 18 is installed.
* Option C (from source):

```bash
git clone https://github.com/Kashyap-P2010/VaultKV.git
cd VaultKV
```

### Executing program

* Run the standalone Windows executable or `npx` demo:

```powershell
# Run interactively or run all 4 scenarios automatically
.\vaultkv-demo.exe
.\vaultkv-demo.exe --all
```

```bash
npx @zeshen/vaultkv
npx @zeshen/vaultkv --all
```

* Or run the local web playground and CLI commands from the repo folder:

```bash
# Run the test suite
npm test

# Start the local web UI (opens on http://127.0.0.1:8080/)
node bin/vaultkv.js web --port 8080

# Launch the interactive KV shell (creates/opens ./my-db)
node bin/vaultkv.js repl --dir ./my-db

# Run the built-in failover/compaction tour or benchmark
node bin/vaultkv.js demo
node bin/vaultkv.js bench --ops 5000
node bin/vaultkv.js verify --dir ./my-db
```

## Help

* If Windows SmartScreen warns on `vaultkv-demo.exe`, click **More info -> Run anyway** (the binary is an unsigned Node single-executable build).
* If port `8080` is already busy when starting the web playground, pass a different port with `--port 8081`.
* To print available CLI subcommands:

```bash
node bin/vaultkv.js
```
