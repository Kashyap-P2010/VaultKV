#!/usr/bin/env node
import { runCli } from '../src/cli.js';

const code = await runCli(process.argv);
if (typeof code === 'number' && code !== 0) {
  process.exitCode = code;
}
