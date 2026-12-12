#!/usr/bin/env node
// Polls open GitHub issues every 3 minutes and appends new ones to factory-logs/inbox.json.
// Usage: node scripts/issue-watcher.mjs [--repo owner/name] [--label story] [--once] [--interval-seconds 180]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const once = args.includes('--once');
const repo = opt('repo');
const label = opt('label'); // only issues carrying this label (omit for all open issues)
const interval = Number(opt('interval-seconds', 180)) * 1000;
const inboxPath = 'factory-logs/inbox.json';

function poll() {
  const a = ['issue', 'list', '--state', 'open', '--json', 'number,title,body'];
  if (repo) a.push('--repo', repo);
  if (label) a.push('--label', label);
  const r = spawnSync('gh', a, { encoding: 'utf8' });
  if (r.status !== 0) { console.error('gh issue list failed:', r.stderr.trim()); return; }
  const issues = JSON.parse(r.stdout || '[]');
  mkdirSync('factory-logs', { recursive: true });
  const inbox = existsSync(inboxPath) ? JSON.parse(readFileSync(inboxPath, 'utf8')) : [];
  const seen = new Set(inbox.map((i) => i.number));
  const fresh = issues.filter((i) => !seen.has(i.number));
  if (fresh.length) {
    const stamp = new Date().toISOString();
    writeFileSync(inboxPath, JSON.stringify([...inbox, ...fresh.map((i) => ({ ...i, picked_up_at: stamp }))], null, 2) + '\n');
    console.log(`${stamp} picked up: ${fresh.map((i) => '#' + i.number).join(', ')}`);
  }
}

poll();
if (!once) setInterval(poll, interval);
