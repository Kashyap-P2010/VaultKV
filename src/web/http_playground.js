import http from 'node:http';
import { toPrometheus } from '../metrics.js';
import { renderPlaygroundHtml } from './template.js';


function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  res.end(body);
}

function readJsonBody(req, opts = {}) {
  const maxBody = opts.maxBodyBytes || 262144;
return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let err = false;
    req.on('data', (c) => {
      if (err) return;
      size += c.length;
      if (size > maxBody) { err = true; req.resume(); reject(new Error('Request body too large')); return; }
chunks.push(c);
    });
    req.on('end', () => {
      if (err) return;
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (!text) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}


export function createPlaygroundServer(store, opts = {}) {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/') {
        const html = renderPlaygroundHtml(opts.version || '1.0.0');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(html);
        return;
      }
      if (req.method === 'GET' && url.pathname === '/health') {
        return sendJson(res, 200, { status: 'ok', seq: store.engine.seq });
      }
      if (req.method === 'GET' && url.pathname === '/api/stats') {
        const st = store.stats();
        return sendJson(res, 200, st);
      }
      if (req.method === 'GET' && url.pathname === '/metrics') {
        const snap = store.engine && store.engine.metrics
          ? store.engine.metrics.snapshot()
          : { counts: { puts: 0, gets: 0, dels: 0, scans: 0, compacts: 0 }, latency: { p50Ms: 0, p95Ms: 0, p99Ms: 0 } };
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
        res.end(toPrometheus(snap));
        return;
      }
      if (req.method === 'GET' && url.pathname === '/api/get') {
        const key = url.searchParams.get('key');
        if (!key) return sendJson(res, 400, { error: 'Missing key query parameter' });
        const val = store.get(key);
        return sendJson(res, 200, { key, found: val !== null, value: val });
      }
      if (req.method === 'POST' && url.pathname === '/api/set') {
        const body = await readJsonBody(req, opts);
        if (!body.key) return sendJson(res, 400, { error: 'Field key is required' });
        const ttlMs = body.ttlMs ? Number.parseInt(body.ttlMs, 10) : 0;
        store.set(String(body.key), body.value !== undefined ? String(body.value) : '', ttlMs > 0 ? { ttlMs } : {});
        return sendJson(res, 200, { ok: true, key: String(body.key), seq: store.engine.seq });
      }
      if (req.method === 'DELETE' && url.pathname === '/api/del') {
        const key = url.searchParams.get('key');
        if (!key) return sendJson(res, 400, { error: 'Missing key query parameter' });
        const deleted = store.del(key);
        return sendJson(res, 200, { ok: true, key, deleted });
      }
      if (req.method === 'GET' && url.pathname === '/api/scan') {
        const prefix = url.searchParams.get('prefix') || '';
        const limit = Math.max(1, Math.min(200, Number.parseInt(url.searchParams.get('limit') || '50', 10) || 50));
        const result = store.scan({ prefix, limit });
        return sendJson(res, 200, result);
      }
      if (req.method === 'POST' && url.pathname === '/api/compact') {
        const runs = store.compact({ full: true });
        return sendJson(res, 200, { ok: true, runs });
      }
      return sendJson(res, 404, { error: 'Route not found' });
    } catch (err) {
      const code = err.message && err.message.includes('too large') ? 413 : 400;
      return sendJson(res, code, { error: err.message });
    }
  });

  return {
    server,
    listen(port = 8080, host = '127.0.0.1') {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.removeListener('error', reject);
          resolve(server.address());
        });
      });
    },
    close() {
      return new Promise((resolve) => server.close(resolve));
    }
  };
}
