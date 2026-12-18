import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { VaultServer } from '../src/server.js';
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

test('tcp server handles framed ping set and get over raw socket', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-srv-'));
  const db = new VaultStore(dir).open();
  const srv = new VaultServer(db, { host: '127.0.0.1', port: 0 });
  try {
    const addr = await srv.listen();
    const sock = net.createConnection({ host: '127.0.0.1', port: addr.port });
    await new Promise((r) => sock.once('connect', r));
    const dec = new FrameDecoder();
    const out = [];
    sock.on('data', (c) => out.push(...dec.push(c)));
    sock.write(encodeFrame(1, 'SET', { key: 'srv', value: 'ok' }));
    sock.write(encodeFrame(2, 'GET', { key: 'srv' }));
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(out.length, 2);
    assert.equal(out[1].payload.value, 'ok');
    sock.destroy();
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
