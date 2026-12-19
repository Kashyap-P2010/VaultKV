#!/usr/bin/env node
// CLI entrypoint supporting demo, repl, serve, bench, verify
import { runCli } from '../src/cli.js';

const code = await runCli(process.argv);
if (typeof code === 'number' && code !== 0) {
  process.exitCode = code;
}
