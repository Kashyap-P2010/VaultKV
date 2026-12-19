import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { parseCliArgs, verifyDirectory } from '../src/cli.js';


test('parseCliArgs and verifyDirectory validate flags and missing dirs', () => {
  const parsed = parseCliArgs(['node', 'vaultkv', 'bench', '--ops', '100']);
  assert.equal(parsed.cmd, 'bench');
  assert.equal(parsed.flags.ops, '100');
  const miss = verifyDirectory(path.join(os.tmpdir(), 'vkv-nonexistent-dir-53'));
  assert.equal(miss.ok, false);
});
