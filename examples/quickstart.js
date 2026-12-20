// end-to-end store, secondary index, and transaction example
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { IndexManager } from '../src/index.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-ex1-'));
try {
  const db = new VaultStore(dir).open();
  const idx = new IndexManager(db).define('env', (d) => d.env);
  idx.putDocument('svc:api', { env: 'prod', port: 8080 });
  idx.putDocument('svc:auth', { env: 'prod', port: 8443 });
  console.log('Prod services:', idx.find('env', { eq: 'prod' }));
  console.log('Store stats:', db.stats());
  console.log('Stats:', JSON.stringify(db.stats().metrics.counts));
  db.close();
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
