#!/usr/bin/env node
import { inspectRuntime } from './lib/runtime-inventory.mjs';
const args = process.argv.slice(2);
if (args.includes('--help')) {
  console.log('Usage: node scripts/inspect-runtime-data.mjs --db EXISTING_DB [--uploads DIRECTORY] [--test-pic DIRECTORY]\nRead-only. Does not migrate, seed, reconcile or delete. JSON goes to stdout.');
} else {
  try {
    const options = {};
    const flags = { '--db': 'dbPath', '--uploads': 'uploadDir', '--test-pic': 'testPicDir' };
    for (let i = 0; i < args.length; i += 2) {
      if (!flags[args[i]] || !args[i+1] || args[i+1].startsWith('--')) throw new Error('Invalid arguments; use --help');
      options[flags[args[i]]] = args[i+1];
    }
    if (!options.dbPath || options.dbPath === ':memory:') throw new Error('--db must name an existing database');
    console.log(JSON.stringify(inspectRuntime(options), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
