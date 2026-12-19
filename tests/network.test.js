import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VaultStore } from '../src/store.js';
import { VaultServer } from '../src/server.js';
import { VaultClient } from '../src/client.js';
import { encodeFrame, FrameDecoder, FRAME_MAGIC, isFrameComplete } from '../src/protocol.js';


test('frame decoder handles 1-byte fragmentation and coalesced multi-frame packets', () => {
  assert.equal(FRAME_MAGIC, 0x564b);
  const f1 = encodeFrame(1, 'SET', { key: 'a', value: 'one' });
  assert.equal(isFrameComplete(f1), true);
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

test('tcp server enforces token auth and rejects oversized frames', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-auth-'));
  const db = new VaultStore(dir).open();
  const srv = new VaultServer(db, { host: '127.0.0.1', port: 0, authToken: 's3cr3t', maxFrameBytes: 512 });
  try {
    const addr = await srv.listen();
    const badCli = new VaultClient({ host: '127.0.0.1', port: addr.port, authToken: 'wrong' });
    await assert.rejects(() => badCli.connect(), /Invalid auth token/);
    await badCli.close();

    const goodCli = new VaultClient({ host: '127.0.0.1', port: addr.port, authToken: 's3cr3t' });
    await goodCli.connect();
    await goodCli.set('sec', 'ok');
    assert.equal(await goodCli.get('sec'), 'ok');
    const st = await goodCli.stats();
    assert.ok(st.requestsServed >= 3);
    await goodCli.close();

    const rawSock = net.createConnection({ host: '127.0.0.1', port: addr.port });
    await new Promise((r) => rawSock.once('connect', r));
    rawSock.on('error', () => {});
    const errDec = new FrameDecoder();
    const errFrames = [];
    rawSock.on('data', (chunk) => errFrames.push(...errDec.push(chunk)));
    rawSock.write(encodeFrame(99, 'SET', { key: 'big', value: 'x'.repeat(700) }));
    await Promise.race([
      new Promise((r) => rawSock.once('close', r)),
      new Promise((_, rej) => setTimeout(() => {
        rawSock.destroy();
        rej(new Error('Expected server to close oversized frame connection'));
      }, 800))
    ]);
    assert.equal(errFrames[0].payload.code, 'ERR_TOO_LARGE');
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('client scan returns paginated items and nextCursor', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vkv-ncur-'));
  const db = new VaultStore(dir).open();
  const srv = new VaultServer(db, { host: '127.0.0.1', port: 0 });
  try {
    const addr = await srv.listen();
    const cli = new VaultClient({ host: '127.0.0.1', port: addr.port });
    await cli.connect();
    await cli.set('pg:1', 'a');
    await cli.set('pg:2', 'b');
    await cli.set('pg:3', 'c');
    const p1 = await cli.scan({ prefix: 'pg:', limit: 2 });
    assert.equal(p1.items.length, 2);
    assert.ok(p1.nextCursor);
    const p2 = await cli.scan({ prefix: 'pg:', limit: 2, cursor: p1.nextCursor });
    assert.equal(p2.items[0].key, 'pg:3');
    await cli.close();
  } finally {
    await srv.close();
    db.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});
