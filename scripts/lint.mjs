// Minimal dependency-free lint: syntax-check every .mjs script and verify JSON files parse.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const skip = new Set(['node_modules', '.git', 'factory-logs']);
let failures = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (skip.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else check(p);
  }
}

function check(file) {
  if (file.endsWith('.mjs')) {
    const r = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    if (r.status !== 0) {
      failures++;
      console.error(`syntax error: ${file}\n${r.stderr}`);
    }
  } else if (file.endsWith('.json')) {
    try {
      JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      failures++;
      console.error(`invalid JSON: ${file}: ${e.message}`);
    }
  }
}

walk(root);
if (failures) process.exit(1);
console.log('lint ok');
