import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MetricsCollector, toPrometheus } from '../src/metrics.js';


test('metrics collector computes p50 p95 p99 percentiles and prometheus lines', () => {
  const m = new MetricsCollector(100);
  for (let i = 1; i <= 20; i++) m.record('puts', i * 2);
  m.record('gets', 1);
  const snap = m.snapshot();
  assert.equal(snap.counts.puts, 20);
  assert.equal(snap.counts.gets, 1);
  assert.ok(snap.latency.p95Ms >= snap.latency.p50Ms);
  assert.ok(snap.latency.p99Ms >= snap.latency.p95Ms);
  const prom = toPrometheus(snap);
  assert.match(prom, /vaultkv_ops_total\{op="put"\} 20/);
  assert.match(prom, /vaultkv_latency_ms\{quantile="0\.95"\}/);
});

test('metrics collector reset zeroes counters cleanly', () => {
  const m = new MetricsCollector();
  m.record('dels', 5);
  m.reset();
  assert.equal(m.snapshot().counts.dels, 0);
});
