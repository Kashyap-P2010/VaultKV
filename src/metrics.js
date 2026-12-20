function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}


export class MetricsCollector {
  constructor(maxSamples = 512) {
    this.maxSamples = Math.max(16, maxSamples);
    this.samples = [];
    this.counts = { puts: 0, gets: 0, dels: 0, scans: 0, compacts: 0 };
  }

  record(opName, durationMs = 0) {
    if (Object.hasOwn(this.counts, opName)) {
      this.counts[opName] += 1;
    }
    if (durationMs >= 0) {
      if (this.samples.length >= this.maxSamples) this.samples.shift();
      this.samples.push(Number(durationMs));
    }
  }

  recordSince(opName, startMs) {{
    this.record(opName, Math.max(0, performance.now() - startMs));
  }}

  reset() {
    this.samples.length = 0;
    for (const k of Object.keys(this.counts)) this.counts[k] = 0;
  }

  snapshot() {
    const sorted = this.samples.slice().sort((a, b) => a - b);
    const total = sorted.reduce((acc, v) => acc + v, 0);
    return {
      counts: { ...this.counts },
      latency: {
        samples: sorted.length,
        minMs: sorted.length ? sorted[0] : 0,
        maxMs: sorted.length ? sorted[sorted.length - 1] : 0,
        avgMs: sorted.length ? Math.round((total / sorted.length) * 100) / 100 : 0,
        p50Ms: percentile(sorted, 50),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99)
      }
    };
  }
}

export function toPrometheus(snap, prefix = 'vaultkv') {
  const lines = [
    `# TYPE ${prefix}_ops_total counter`,
    `${prefix}_ops_total{op="put"} ${snap.counts.puts}`,
    `${prefix}_ops_total{op="get"} ${snap.counts.gets}`,
    `${prefix}_ops_total{op="del"} ${snap.counts.dels}`,
    `${prefix}_ops_total{op="scan"} ${snap.counts.scans}`,
    `${prefix}_ops_total{op="compact"} ${snap.counts.compacts}`,
    `# TYPE ${prefix}_latency_ms summary`,
    `${prefix}_latency_ms{quantile="0.5"} ${snap.latency.p50Ms}`,
    `${prefix}_latency_ms{quantile="0.95"} ${snap.latency.p95Ms}`,
    `${prefix}_latency_ms{quantile="0.99"} ${snap.latency.p99Ms}`
  ];
  return `${lines.join('\n')}\n`;
}
