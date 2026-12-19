import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { VaultServer } from '../src/server.js';
import { VaultClient } from '../src/client.js';
import { encodeFrame, FrameDecoder, FRAME_MAGIC } from '../src/protocol.js';


test('frame decoder handles 1-byte fragmentation and coalesced multi-frame packets', () => {
  assert.equal(FRAME_MAGIC, 0x564b);
  const f1 = encodeFrame(1, 'SET', { key: 'a', value: 'one' });
  const f2 = encodeFrame(2, 'GET', { key: 'a' });
  const combined = Buffer.concat([f1, f2]);
  const dec = new FrameDecoder();
  const parsed = [];
  for (let i = 0; i < combined.length; i++) {
    for (const pkt of dec.push(combined.subarray(i, i + 1))) parsed.push(pkt);
  }
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].reqId, 1);
  assert.equal(parsed[1].cmd, 'GET');
});

test('tcp server and client perform concurrent set get del and scan', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-net-'));
  const db = new VaultStore(dir).open();
  const srv = new VaultServer(db, { host: '127.0.0.1', port: 0 });
  try {
    const addr = await srv.listen();
    const cli = new VaultClient({ host: '127.0.0.1', port: addr.port });
    await cli.connect();
    assert.equal(await cli.ping(), true);
    await Promise.all([
      cli.set('p:1', 'alpha'),
      cli.set('p:2', 'beta'),
      cli.set('p:3', 'gamma')
    ]);
    assert.equal(await cli.get('p:2'), 'beta');
    assert.equal(await cli.del('p:2'), true);
    const scanned = await cli.scan({ prefix: 'p:' });
    const rows = Array.isArray(scanned) ? scanned : scanned.items;
    assert.equal(rows.length, 2);
    await cli.close();
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('frame decoder reset discards buffered partial bytes across multi-chunk streams', () => {
  const sampleFrame = encodeFrame(7, 'PING', {});
  const streamDecoder = new FrameDecoder();
  assert.deepEqual(streamDecoder.push(sampleFrame.subarray(0, 4)), []);
  streamDecoder.reset();
  assert.equal(streamDecoder.push(sampleFrame).length, 1);
});
