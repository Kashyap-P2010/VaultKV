import net from 'node:net';
import { encodeFrame, FrameDecoder } from './protocol.js';
import { VaultError } from './errors.js';


export class VaultClient {
  constructor(opts = {}) {
    this.host = opts.host || '127.0.0.1';
    this.port = opts.port || 7474;
    this.timeoutMs = opts.timeoutMs || 5000;
    this.authToken = opts.authToken || null;
    this.socket = null;
    this.decoder = new FrameDecoder(opts.maxFrameBytes || 1048576);
    this.pending = new Map();
    this.nextReqId = 1;
  }

  async connect() {
    await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: this.host, port: this.port });
      const onErr = (err) => reject(err);
      sock.once('error', onErr);
      sock.once('connect', () => {
        sock.removeListener('error', onErr);
        this.socket = sock;
        sock.on('data', (chunk) => this._onData(chunk));
        sock.on('close', () => this._failAll(new VaultError('Connection closed', 'ERR_CLOSED')));
        sock.on('error', (err) => this._failAll(err));
        resolve();
      });
    });
    if (this.authToken) {
      await this.request('AUTH', { token: this.authToken });
    }
    return this;
  }

  _onData(chunk) {
    try {
      const frames = this.decoder.push(chunk);
      for (const f of frames) {
        const entry = this.pending.get(f.reqId);
        if (!entry) continue;
        this.pending.delete(f.reqId);
        clearTimeout(entry.timer);
        if (f.payload && !f.payload.ok && f.payload.error) {
          entry.reject(new VaultError(f.payload.error || 'Remote error', f.payload.code || 'ERR_REMOTE'));
        } else {
          entry.resolve(f.payload);
        }
      }
    } catch (err) {
      this._failAll(err);
    }
  }

  _failAll(err) {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  request(cmd, payload = {}) {
    if (!this.socket || this.socket.destroyed) {
      return Promise.reject(new VaultError('Client not connected', 'ERR_NOT_CONNECTED'));
    }
    const reqId = this.nextReqId++;
    const pkt = encodeFrame(reqId, cmd, payload);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new VaultError(`Request ${cmd} timed out`, 'ERR_TIMEOUT'));
      }, this.timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      this.socket.write(pkt);
    });
  }

  async ping() {
    const res = await this.request('PING');
    return Boolean(res.pong);
  }

  async set(key, value, opts = {}) {
    const res = await this.request('SET', { key: String(key), value: String(value), ttlMs: opts.ttlMs || 0 });
    return Boolean(res.ok);
  }

  async get(key) {
    const res = await this.request('GET', { key: String(key) });
    return res.value !== undefined ? res.value : null;
  }

  async del(key) {
    const res = await this.request('DEL', { key: String(key) });
    return Boolean(res.deleted);
  }

  async scan(opts = {}) {
    const res = await this.request('SCAN', opts);
    return { items: res.items || [], nextCursor: res.nextCursor || null };
  }

  async flush() {
    const res = await this.request('FLUSH');
    return Boolean(res.flushed);
  }

  async stats() {
    const res = await this.request('STATS');
    return res.stats;
  }

  async close() {
    this._failAll(new VaultError('Client closed', 'ERR_CLOSED'));
    if (this.socket && !this.socket.destroyed) {
      await new Promise((resolve) => {
        this.socket.once('close', resolve);
        this.socket.end();
      });
    }
    this.socket = null;
  }
}
