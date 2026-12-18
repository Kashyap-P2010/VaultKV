import net from 'node:net';
import { encodeFrame, FrameDecoder } from './protocol.js';


export class VaultServer {
  constructor(store, opts = {}) {
    this.store = store;
    this.host = opts.host || '127.0.0.1';
    this.port = opts.port !== undefined ? opts.port : 0;
    this.sockets = new Set();
    this.server = null;
  }

  _dispatch(cmd, payload, state) {
    switch (cmd) {
      case 'PING':
        return { ok: true, pong: true };
      case 'SET': {
        const ttlMs = payload.ttlMs !== undefined ? payload.ttlMs : 0;
        this.store.set(payload.key, payload.value, { ttlMs });
        return { ok: true };
      }
      case 'GET':
        return { ok: true, value: this.store.get(payload.key) };
      case 'DEL':
        return { ok: true, deleted: this.store.del(payload.key) };
      case 'SCAN':
        return { ok: true, ...this.store.scan(payload) };
      case 'BATCH': {
        const b = this.store.batch();
        for (const op of (payload.ops || [])) {
          if (op.type === 'DEL') b.del(op.key);
          else b.put(op.key, op.value, { ttlMs: op.ttlMs || 0 });
        }
        const seq = this.store.commitBatch(b);
        return { ok: true, seq };
      }
      case 'COMPACT':
        return { ok: true, runs: this.store.compact(payload) };
      case 'STATS':
        return {
          ok: true,
          stats: {
            ...this.store.stats(),
            activeConnections: this.sockets.size,
            requestsServed: this.requestsServed || 0
          }
        };
      default:
        return { ok: false, error: `Unknown command: ${cmd}`, code: 'ERR_CMD' };
    }
  }


  async listen() {
    this.server = net.createServer((socket) => {
      this.sockets.add(socket);
      const decoder = new FrameDecoder(this.maxFrameBytes || 1048576);
      const state = { authed: !this.authToken };

      socket.on('data', (chunk) => {
        try {
          const frames = decoder.push(chunk);
          for (const frame of frames) {
            const res = this._dispatch(frame.cmd, frame.payload, state);
            socket.write(encodeFrame(frame.reqId, 'RESP', res));
          }
        } catch (err) {
          socket.write(encodeFrame(0, 'RESP', { ok: false, error: err.message, code: err.code || 'ERR_WIRE' }));
          socket.destroy();
        }
      });

      socket.on('close', () => {
        this.sockets.delete(socket);
      });
      socket.on('error', () => {
        this.sockets.delete(socket);
      });
    });

    await new Promise((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(this.port, this.host, () => {
        this.server.removeListener('error', reject);
        resolve();
      });
    });
    return this.server.address();
  }

  async close() {
    if (!this.server) return;
    for (const sock of this.sockets) {
      sock.destroy();
    }
    await new Promise((resolve) => this.server.close(resolve));
    this.server = null;
  }
}
