#!/usr/bin/env node
// CLI entrypoint supporting demo, repl, serve, bench, verify
import { runCli } from '../src/cli.js';

try {
  const code = await runCli(process.argv);
  if (typeof code === 'number' && code !== 0) {
    process.exitCode = code;
  }
} catch (err) {
  process.stderr.write(`vaultkv error: ${err.message}\n`);
  process.exitCode = 1;
}
