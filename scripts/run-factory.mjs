#!/usr/bin/env node
// Runs the GigaLine pipeline on a target repository.
//   node scripts/run-factory.mjs --repo <path> --requirement "<one paragraph>" [--wait-minutes 25]
// - loads profiles/local.env, sets GIGALINE_HOME and the factory git identity
// - starts the reporter (pipeline once, heartbeat every 60 s) and the issue watcher
// - runs the Archon workflow for the requirement, then for every new GitHub issue that appears
// - copies Archon run transcripts into <repo>/factory-logs, writes FACTORY.md, pushes, sends `done`
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const home = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repo = resolve(opt('repo', '.'));
const requirement = opt('requirement');
const waitMinutes = Number(opt('wait-minutes', 0));
const skipMain = args.includes('--skip-main'); // resume: the requirement run already happened; only handle pending issues
if (!requirement) { console.error('--requirement is required'); process.exit(2); }

// environment
const env = { ...process.env, GIGALINE_HOME: home, FACTORY_PUSH_REF: process.env.FACTORY_PUSH_REF || 'main' };
for (const line of readFileSync(join(home, 'profiles/local.env'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (m) env[m[1]] = m[2].trim();
}
delete env.DATABASE_URL; // belongs to the model gateway; Archon would mistake it for its own database
const logs = join(repo, 'factory-logs');
mkdirSync(logs, { recursive: true });
mkdirSync(join(repo, '.archon/workflows'), { recursive: true });
copyFileSync(join(home, 'workflows/factory.yaml'), join(repo, '.archon/workflows/factory.yaml'));
const log = (m) => { const l = `${new Date().toISOString()} ${m}`; console.log(l); appendFileSync(join(logs, 'runner.log'), l + '\n'); };
const archonBin = join(homedir(), '.archon', 'bin', process.platform === 'win32' ? 'archon.exe' : 'archon');
const sh = (cmd, a, o = {}) => spawnSync(cmd === 'archon' ? archonBin : cmd, a, { cwd: repo, env, encoding: 'utf8', ...o });

// initial state (the reporter reads it)
const statePath = join(logs, 'state.json');
const repoUrl = (sh('git', ['remote', 'get-url', 'origin']).stdout || '').trim().replace(/\.git$/, '');
writeFileSync(statePath, JSON.stringify({
  stage: 'intake', status: 'working', now: 'starting', progress: { done: 0, total: 8 },
  tests: null, agents_active: 0, human_interventions: 0, usage: { by_model: [], llm_calls: 0 },
  links: { repo: repoUrl }, requirement, started_at: new Date().toISOString(),
}, null, 2) + '\n');

// background helpers
const kids = [];
const bg = (script, a = []) => {
  const c = spawn(process.execPath, [join(home, 'scripts', script), ...a], { cwd: repo, env, stdio: 'ignore' });
  kids.push(c);
  return c;
};
const reporter = bg('report.mjs', ['serve']);
const watcher = bg('issue-watcher.mjs', ['--interval-seconds', opt('watch-seconds', '180')]);

const processed = new Set();
const processedPath = join(logs, 'processed.json');
function inbox() {
  try { return JSON.parse(readFileSync(join(logs, 'inbox.json'), 'utf8')); } catch { return []; }
}

function runWorkflow(label, message) {
  log(`workflow start: ${label}`);
  const before = new Set(transcripts());
  const r = sh('archon', ['workflow', 'run', 'factory', '--no-worktree', '--cwd', repo, message], { stdio: ['ignore', 'pipe', 'pipe'] });
  writeFileSync(join(logs, `run-${label}.log`), (r.stdout || '') + '\n' + (r.stderr || ''));
  for (const t of transcripts().filter((t) => !before.has(t))) copyFileSync(t, join(logs, `transcript-${label}-${t.split(/[\\/]/).pop()}`));
  log(`workflow end: ${label} exit=${r.status}`);
  return r.status === 0;
}
function transcripts() {
  const base = join(homedir(), '.archon', 'workspaces');
  const out = [];
  const walk = (d) => { try { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : p.endsWith('.jsonl') && out.push(p); } } catch {} };
  walk(base);
  return out;
}

function pushNow() {
  sh('git', ['add', '-A']);
  sh('git', ['-c', `user.name=${env.FACTORY_GIT_NAME}`, '-c', `user.email=${env.FACTORY_GIT_EMAIL}`, 'commit', '-m', 'docs: update FACTORY.md']);
  return sh('git', ['push', 'origin', `HEAD:${env.FACTORY_PUSH_REF}`]).status === 0;
}

const ok = skipMain ? true : runWorkflow('main', requirement);

// pick up issues that arrived, waiting up to --wait-minutes for the first one
const deadline = Date.now() + waitMinutes * 60_000;
let handled = 0;
while (true) {
  const fresh = inbox().filter((i) => !processed.has(i.number));
  if (fresh.length) {
    for (const issue of fresh) {
      processed.add(issue.number);
      writeFileSync(processedPath, JSON.stringify([...processed]));
      log(`picked up issue #${issue.number}: ${issue.title}`);
      sh('git', ['pull', '--rebase', '-q']);
      runWorkflow(`issue-${issue.number}`, `GitHub issue #${issue.number}: ${issue.title}\n\n${issue.body ?? ''}`);
      handled++;
    }
    continue;
  }
  if (handled > 0 || Date.now() >= deadline) break;
  await new Promise((r) => setTimeout(r, 10_000));
}

// finish: FACTORY.md, done event, final push
const fin = sh(process.execPath, [join(home, 'scripts/finish.mjs'), '--requirement', requirement, '--repo-url', repoUrl]);
log(`finish: ${fin.status}`);
pushNow();
watcher.kill();
reporter.kill();
process.exit(ok ? 0 : 1);
