# VaultKV

Zero-dependency embedded LSM-tree key-value storage engine for Node.js.

## Features (v0.2.0)
- Binary length-prefixed Write-Ahead Log (WAL) with CRC32 integrity verification
- Sorted in-memory buffer with crash-safe torn tail truncation

## Usage
```js
import { VaultStore } from './src/store.js';

const db = new VaultStore('./data').open();
db.set('session:1', 'active');
console.log(db.get('session:1'));
db.close();
```

## Tests
```bash
npm test
```
