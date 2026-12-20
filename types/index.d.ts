export class VaultError extends Error {
  code: string;
  constructor(message: string, code?: string);
}

export class NotFoundError extends VaultError {
  key: string;
}

export class ChecksumError extends VaultError {
  offset: number;
  expected: number;
  actual: number;
}

export class CorruptionError extends VaultError {}
export class ConflictError extends VaultError {}
export class PayloadTooLargeError extends VaultError {
  size: number;
  limit: number;
}

export interface StoreOptions {
  flushThreshold?: number;
  syncWrites?: boolean;
  bloomFpr?: number;
  blockSize?: number;
  blockCacheBytes?: number;
  l0Trigger?: number;
  l1Trigger?: number;
}

export interface ScanOptions {
  gte?: string | Buffer;
  gt?: string | Buffer;
  lte?: string | Buffer;
  lt?: string | Buffer;
  prefix?: string | Buffer;
  limit?: number;
  reverse?: boolean;
  cursor?: string;
  asString?: boolean;
}

export interface ScanItem {
  key: string;
  value: string | Buffer;
  seq: number;
}

export interface ScanResult {
  items: ScanItem[];
  nextCursor: string | null;
}

export class WriteBatch {
  put(key: string | Buffer, val: string | Buffer, opts?: { ttlMs?: number }): WriteBatch;
  del(key: string | Buffer): WriteBatch;
  readonly length: number;
  estimatedBytes(): number;
  clear(): void;
}

export class Snapshot {
  readonly seq: number;
  get(key: string | Buffer): Buffer | null;
  release(): void;
}

export class VaultTransaction {
  get(key: string | Buffer): Buffer | null;
  put(key: string | Buffer, val: string | Buffer, opts?: { ttlMs?: number }): VaultTransaction;
  del(key: string | Buffer): VaultTransaction;
  commit(): number;
  rollback(): void;
}

export class VaultStore {
  constructor(dir: string, opts?: StoreOptions);


  open(): VaultStore;
  set(key: string, value: string | Buffer, opts?: { ttlMs?: number }): boolean;
  get(key: string, asString?: boolean): string | Buffer | null;
  del(key: string): boolean;
  scan(opts?: ScanOptions): ScanResult;
  batch(): WriteBatch;
  commitBatch(batch: WriteBatch): number;
  snapshot(): Snapshot;
  beginTransaction(): VaultTransaction;
  transaction<T>(fn: (tx: VaultTransaction) => T, retries?: number): T;
  watch(prefixOrKey: string, listener: (ev: { op: string; key: string; value: string | null; seq: number }) => void): () => void;
  flush(): unknown;
  compact(opts?: { full?: boolean }): unknown[];
  stats(): Record<string, unknown>;
  close(): void;
}

export class IndexManager {
  constructor(store: VaultStore);
  define(name: string, extractor: (doc: Record<string, unknown>, key: string) => unknown): IndexManager;
  putDocument(key: string, doc: unknown, opts?: { ttlMs?: number }): number;
  deleteDocument(key: string): boolean;
  find(idxName: string, query?: { eq?: string; prefix?: string; limit?: number }): Array<{ key: string; doc: unknown }>;
  rebuild(prefix?: string): number;
}

export class VaultServer {
  constructor(store: VaultStore, opts?: { host?: string; port?: number; authToken?: string | null; idleTimeoutMs?: number; maxFrameBytes?: number });


  listen(): Promise<{ address: string; port: number }>;
  close(): Promise<void>;
}

export class VaultClient {
  constructor(opts?: { host?: string; port?: number; timeoutMs?: number; authToken?: string | null; maxFrameBytes?: number });
  connect(): Promise<VaultClient>;
  ping(): Promise<boolean>;
  set(key: string, value: string, opts?: { ttlMs?: number }): Promise<boolean>;
  get(key: string): Promise<string | null>;
  del(key: string): Promise<boolean>;
  scan(opts?: ScanOptions): Promise<ScanResult>;
  stats(): Promise<Record<string, unknown>>;
  close(): Promise<void>;
}

export interface VerifyReport {
  ok: boolean;
  sstCount: number;
  walCount?: number;
  errors: string[];
}

export function verifyDirectory(dir: string): VerifyReport;

export function runDemo(): Promise<number>;
export function runBench(ops?: number): { ops: number; writeOpsSec: number; readOpsSec: number };
export function runCli(argv?: string[]): Promise<number>;


export class MetricsCollector {
  constructor(maxSamples?: number);
  record(opName: string, durationMs?: number): void;
  reset(): void;
  snapshot(): { counts: Record<string, number>; latency: Record<string, number> };
}

export class TokenBucket {
  constructor(opts?: { capacity?: number; refillPerSec?: number; nowMs?: number });
  tryConsume(cost?: number, nowMs?: number): boolean;
  stats(): Record<string, number>;
}

export function exportBundle(store: VaultStore, outPath: string): { outPath: string; count: number; bytes: number; checksum: number };
export function restoreBundle(bundlePath: string, store: VaultStore): { restored: number; seq?: number };
export function createPlaygroundServer(store: VaultStore, opts?: { version?: string; maxBodyBytes?: number }): {
  listen(port?: number, host?: string): Promise<{ address: string; port: number }>;
  close(): Promise<void>;
};
