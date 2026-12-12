#!/usr/bin/env node
// Writes FACTORY.md in the target repository from FACTORY.md.template, marks the job done
// and sends the `done` event. Run inside the target repository.
// Usage: node finish.mjs [--requirement "<text>"] [--repo-url <https url>]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (n, d = '') => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const here = (p) => fileURLToPath(new URL(p, import.meta.url));

mkdirSync('factory-logs', { recursive: true });
const statePath = 'factory-logs/state.json';
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
const stages = state.stages ?? {};
const now = new Date().toISOString();

const decisions = existsSync('factory-logs/decisions.log') ? readFileSync('factory-logs/decisions.log', 'utf8').trim() : 'none recorded';
const usage = Array.isArray(state.usage?.by_model) ? state.usage.by_model : Object.entries(state.usage?.by_model ?? {}).map(([model, v]) => ({ model, ...v }));
const vars = {
  requirement: opt('requirement', state.requirement ?? ''),
  repo: opt('repo-url', state.links?.repo ?? ''),
  started: state.started_at ?? '',
  finished: now,
  decisions: '```\n' + decisions + '\n```',
  tests: state.tests ? `${state.tests.passed} passed, ${state.tests.failed} failed` : 'not recorded',
  human_interventions: String(state.human_interventions ?? 0),
  usage: usage.length ? usage.map((m) => `- ${m.model}: ${JSON.stringify(m)}`).join('\n') : 'not recorded',
};
for (const s of ['intake', 'understand', 'spec', 'tdd', 'implement', 'review', 'verify', 'ship']) vars[s] = stages[s] ? 'done' : 'skipped';

let md = readFileSync(here('../FACTORY.md.template'), 'utf8');
md = md.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '');
writeFileSync('FACTORY.md', md);

Object.assign(state, { status: 'done', stage: 'ship', now: 'job complete', progress: { done: 8, total: 8 }, agents_active: 0, finished_at: now });
writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
spawnSync(process.execPath, [here('./report.mjs'), 'done'], { stdio: 'inherit' });
console.log('FACTORY.md written');
