#!/usr/bin/env node
// Hand a requirement to a running factory (started with scripts/factory.mjs) from another terminal.
//   node scripts/submit.mjs "requirement text"
//   node scripts/submit.mjs --file requirements.txt
// The target repository comes from --repo or TARGET_REPO in profiles/local.env.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const home = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fail = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };

let target = opt('repo') || process.env.TARGET_REPO;
const envFile = join(home, 'profiles/local.env');
if (!target && existsSync(envFile)) target = readFileSync(envFile, 'utf8').match(/^TARGET_REPO=(.*)$/m)?.[1]?.trim();
if (!target) fail('No target repository. Pass --repo <path> or set TARGET_REPO in profiles/local.env.');
const repo = resolve(target);

const file = opt('file');
const flagValues = new Set(['--repo', '--file']);
const text = (file
  ? readFileSync(resolve(file), 'utf8')
  : args.filter((a, i) => !a.startsWith('--') && !flagValues.has(args[i - 1])).join(' ')
).replace(/^﻿/, '');
if (!text.trim()) fail('Nothing to submit. Give the requirement as text, or use --file <path>.');

const dir = join(repo, 'factory-logs', 'submissions');
mkdirSync(dir, { recursive: true });
const name = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
writeFileSync(join(dir, `${name}.json`), JSON.stringify({ text, title: file ? `file ${resolve(file)}` : undefined, submitted_at: new Date().toISOString() }, null, 2));

const lock = join(repo, 'factory-logs', 'daemon.pid');
console.log(`Submitted (${text.length} characters) to ${repo}`);
if (!existsSync(lock)) console.log('Note: no factory seems to be running there. It will be picked up when you start one: pnpm factory');
