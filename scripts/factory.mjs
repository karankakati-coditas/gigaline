#!/usr/bin/env node
// GigaLine factory: start it once, then give it requirements. Jobs run one at a time, in arrival order.
//
//   node scripts/factory.mjs [--repo <path>] [--label story] [--push-branch main] [--workflow factory]
//
// Requirement sources:
//   1. typed at the prompt:  a line of text | /file <path> | /paste (finish with a line containing only a dot)
//   2. another terminal:     node scripts/submit.mjs "text"   or   node scripts/submit.mjs --file <path>
//   3. GitHub issues on the target repo that carry the label (default "story"), polled every 3 minutes
// Prompt commands: /status  /queue  /resume  /quit  /help
//
// Settings come from profiles/local.env (TARGET_REPO, ISSUE_LABEL, FACTORY_PUSH_REF, ...); flags override them.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : d; };
const home = resolve(fileURLToPath(new URL('..', import.meta.url)));
const fail = (m) => { console.error(`ERROR: ${m}`); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stripBom = (s) => s.replace(/^﻿/, '');

// ---------- settings ----------
const env = { ...process.env, GIGALINE_HOME: home };
const envFile = join(home, 'profiles/local.env');
if (!existsSync(envFile)) fail('profiles/local.env is missing. Copy profiles/example.env and fill it in.');
for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
  if (m && !(m[1] in process.env)) env[m[1]] = m[2].trim();
}
// DATABASE_URL belongs to the model gateway; Archon would mistake it for its own database
delete env.DATABASE_URL;
const repoArg = opt('repo', env.TARGET_REPO);
if (!repoArg) fail('No target repository. Pass --repo <path> or set TARGET_REPO in profiles/local.env.');
const repo = resolve(repoArg);
const label = opt('label', env.ISSUE_LABEL ?? 'story');
const pushRef = opt('push-branch', env.FACTORY_PUSH_REF || 'main');
const workflow = opt('workflow', 'factory');
const watchSeconds = opt('watch-seconds', '180');
env.FACTORY_PUSH_REF = pushRef;

const archonBin = join(homedir(), '.archon', 'bin', process.platform === 'win32' ? 'archon.exe' : 'archon');
const run = (cmd, a, o = {}) => spawnSync(cmd === 'archon' ? archonBin : cmd, a, { cwd: repo, env, encoding: 'utf8', ...o });
const gitId = ['-c', `user.name=${env.FACTORY_GIT_NAME || 'GigaLine Bot'}`, '-c', `user.email=${env.FACTORY_GIT_EMAIL || 'gigaline-bot@users.noreply.github.com'}`];

// ---------- preflight ----------
if (!existsSync(join(repo, '.git'))) fail(`${repo} is not a git repository. Clone it first (gh repo clone <owner>/<repo> <path>).`);
const originUrl = (run('git', ['remote', 'get-url', 'origin']).stdout || '').trim();
if (!originUrl) fail('The target repository has no "origin" remote.');
const repoUrl = originUrl.replace(/\.git$/, '');

// keep the factory's own files out of the target's history without touching its .gitignore
const excludePath = join(repo, '.git', 'info', 'exclude');
if (existsSync(join(repo, '.git', 'info'))) {
  const cur = existsSync(excludePath) ? readFileSync(excludePath, 'utf8') : '';
  const add = ['factory-logs/', '.archon/', 'node_modules/'].filter((l) => !cur.split(/\r?\n/).includes(l));
  if (add.length) appendFileSync(excludePath, (cur && !cur.endsWith('\n') ? '\n' : '') + add.join('\n') + '\n');
}
const dirty = (run('git', ['status', '--porcelain']).stdout || '').trim();
if (dirty) fail(`The target repository has uncommitted changes. The factory commits everything it finds, so commit or stash them first:\n${dirty}`);

const logs = join(repo, 'factory-logs');
const subDir = join(logs, 'submissions');
mkdirSync(subDir, { recursive: true });
const lockPath = join(logs, 'daemon.pid');
if (existsSync(lockPath)) {
  const old = Number(readFileSync(lockPath, 'utf8'));
  let alive = false;
  try { process.kill(old, 0); alive = true; } catch { /* stale lock */ }
  if (alive && old !== process.pid) fail(`A factory is already running on this repository (pid ${old}). Use it, or stop it first.`);
}
writeFileSync(lockPath, String(process.pid));

const log = (m) => {
  const l = `${new Date().toISOString()} ${m}`;
  console.log(l);
  try { appendFileSync(join(logs, 'runner.log'), l + '\n'); } catch { /* ignore */ }
};

if (run('gh', ['auth', 'status']).status !== 0) fail('GitHub CLI is not logged in. Run: gh auth login');

// The gateway answers /health/liveliness even when its database is down, but then rejects every call with a 503.
// So check readiness, and when a database is configured, require it to be connected.
const wantsDb = /^DATABASE_URL=\S/m.test(readFileSync(envFile, 'utf8'));
async function gatewayState() {
  try {
    const r = await fetch('http://localhost:4000/health/readiness', { signal: AbortSignal.timeout(3000) });
    if (!r.ok) return 'down';
    const j = await r.json();
    return wantsDb && j.db !== 'connected' ? 'no-db' : 'ok';
  } catch { return 'down'; }
}
async function waitGateway(seconds) {
  for (let i = 0; i < seconds / 3; i++) { if ((await gatewayState()) === 'ok') return true; await sleep(3000); }
  return false;
}
let gw = await gatewayState();
if (gw !== 'ok') {
  log(`model gateway is ${gw === 'no-db' ? 'up but its database is disconnected' : 'not answering'}; starting its containers`);
  run('docker', ['start', 'litellm-db']);
  await sleep(4000);
  run('docker', [gw === 'no-db' ? 'restart' : 'start', 'litellm-gateway']);
  if (!(await waitGateway(90))) fail('The model gateway on :4000 is not healthy. Start Docker Desktop, then run: pnpm gateway');
}
// a killed earlier run leaves Archon records "running", which would block new runs on this repo
for (const st of ['running', 'pending', 'paused']) {
  const out = run('archon', ['workflow', 'runs', '--status', st, '--limit', '50']).stdout || '';
  for (const line of out.split(/\r?\n/)) {
    const m = line.match(/^\s+([0-9a-f]{8})\s+\w+\s+(\S+)/);
    if (m && (m[2] === workflow || m[2] === 'factory')) {
      log(`clearing stale ${st} run ${m[1]} left by an earlier session`);
      run('archon', ['workflow', 'abandon', m[1]]);
    }
  }
}

// ---------- state, background helpers ----------
const statePath = join(logs, 'state.json');
const readState = () => { try { return JSON.parse(readFileSync(statePath, 'utf8')); } catch { return {}; } };
const writeState = (s) => writeFileSync(statePath, JSON.stringify(s, null, 2) + '\n');
const idleState = (extra = {}) => ({
  status: 'waiting_on_human', now: 'waiting for a requirement', agents_active: 0,
  human_interventions: readState().human_interventions ?? 0, usage: { by_model: [], llm_calls: 0 },
  links: { repo: repoUrl }, ...extra,
});
writeState(idleState());

const children = [];
const bg = (script, a = []) => {
  const c = spawn(process.execPath, [join(home, 'scripts', script), ...a], { cwd: repo, env, stdio: 'ignore' });
  children.push(c);
  return c;
};
bg('report.mjs', ['serve', '--daemon']);
bg('issue-watcher.mjs', ['--interval-seconds', watchSeconds, ...(label ? ['--label', label] : [])]);

// ---------- queue ----------
const queue = [];
let current = null;
let paused = false;
let quitting = false;
let inputClosed = false;
const processedPath = join(logs, 'processed.json');
const seenIssues = new Set((() => { try { return JSON.parse(readFileSync(processedPath, 'utf8')); } catch { return []; } })());
const firstLine = (t) => t.split(/\r?\n/).find((l) => l.trim())?.trim().slice(0, 70) || '(empty)';
const enqueue = (job) => { queue.push(job); log(`queued [${job.source}] ${job.title}  (${queue.length} waiting)`); };
const cliJob = (text, title) => ({ id: `cli-${Date.now()}`, source: 'cli', title: title || firstLine(text), text });

function ingest() {
  // 1. submissions from other terminals
  for (const f of readdirSync(subDir).filter((n) => n.endsWith('.json')).sort()) {
    const p = join(subDir, f);
    try {
      const s = JSON.parse(stripBom(readFileSync(p, 'utf8')));
      renameSync(p, p + '.taken');
      if (!s.text?.trim()) throw new Error('empty requirement');
      enqueue({ id: `cli-${f.replace(/\.json$/, '')}`, source: 'cli', title: s.title || firstLine(s.text), text: s.text });
    } catch (e) {
      log(`ignoring bad submission ${f}: ${e.message}`);
      try { renameSync(p, p + '.bad'); } catch { /* ignore */ }
    }
  }
  // 2. GitHub issues collected by the issue watcher
  let inbox = [];
  try { inbox = JSON.parse(readFileSync(join(logs, 'inbox.json'), 'utf8')); } catch { /* none yet */ }
  for (const i of inbox) {
    if (seenIssues.has(i.number)) continue;
    seenIssues.add(i.number);
    writeFileSync(processedPath, JSON.stringify([...seenIssues]));
    enqueue({ id: `issue-${i.number}`, source: 'github', title: `#${i.number} ${i.title}`, text: `GitHub issue #${i.number}: ${i.title}\n\n${i.body ?? ''}` });
  }
}
setInterval(ingest, 2000);

// ---------- running a job ----------
function transcripts() {
  const out = [];
  const walk = (d) => { try { for (const n of readdirSync(d)) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : p.endsWith('.jsonl') && out.push(p); } } catch { /* ignore */ } };
  walk(join(homedir(), '.archon', 'workspaces'));
  return out;
}

function runWorkflow(job) {
  return new Promise((done) => {
    const before = new Set(transcripts());
    const logFile = join(logs, `run-${job.id}.log`);
    const child = spawn(archonBin, ['workflow', 'run', workflow, '--no-worktree', '--cwd', repo, job.text], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
    const onData = (d) => {
      appendFileSync(logFile, d);
      for (const l of String(d).split(/\r?\n/)) if (/^\[[\w-]+\] (Started|Completed|Failed|Skipped)/.test(l) && !/^\[mark-/.test(l)) console.log('   ' + l);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('close', (code) => {
      for (const t of transcripts().filter((x) => !before.has(x))) copyFileSync(t, join(logs, `transcript-${job.id}-${t.split(/[\\/]/).pop()}`));
      done(code === 0);
    });
  });
}

async function runJob(job) {
  log(`job start: [${job.source}] ${job.title}`);
  const pull = run('git', ['pull', '--rebase', '-q']);
  if (pull.status !== 0) log(`git pull --rebase failed (continuing): ${(pull.stderr || '').trim().slice(0, 200)}`);
  mkdirSync(join(repo, '.archon', 'workflows'), { recursive: true });
  copyFileSync(join(home, 'workflows', 'factory.yaml'), join(repo, '.archon', 'workflows', 'factory.yaml'));
  const prev = readState();
  writeState({
    stage: 'intake', status: 'working', now: `starting: ${job.title}`, progress: { done: 0, total: 8 }, tests: null,
    agents_active: 0, human_interventions: prev.human_interventions ?? 0, usage: { by_model: [], llm_calls: 0 },
    links: { repo: repoUrl }, requirement: job.text, started_at: new Date().toISOString(), stages: {},
  });
  const ok = await runWorkflow(job);
  if (!ok) {
    const s = readState();
    writeState({ ...s, status: 'blocked', now: `job failed, needs a person: ${job.title}`, agents_active: 0, human_interventions: (s.human_interventions ?? 0) + 1 });
    run(process.execPath, [join(home, 'scripts', 'report.mjs'), 'human_intervention', `job failed: ${job.title}`]);
    paused = true;
    log(`JOB FAILED: ${job.title}. Nothing was pushed by the final step. See factory-logs/run-${job.id}.log`);
    log('Queue is paused. Fix or inspect the repository, then type /resume (queued jobs continue) or /quit.');
    return;
  }
  const fin = run(process.execPath, [join(home, 'scripts', 'finish.mjs'), '--requirement', job.text, '--repo-url', repoUrl]);
  log(`FACTORY.md written (finish exit ${fin.status})`);
  run('git', ['add', '-A']);
  run('git', [...gitId, 'commit', '-q', '-m', 'docs: update FACTORY.md']);
  const push = run('git', ['push', 'origin', `HEAD:${pushRef}`]);
  log(push.status === 0 ? `job done and pushed to ${pushRef}: ${job.title}` : `job done but the final push failed: ${(push.stderr || '').trim().slice(0, 300)}`);
  writeState(idleState({ links: { repo: repoUrl } }));
}

// ---------- prompt ----------
const help = () => console.log([
  'Type a requirement and press Enter, or:',
  '  /file <path>   read a requirements text file',
  '  /paste         multi-line requirement; finish with a line containing only a dot',
  '  /status        what is running, what is waiting',
  '  /queue         list waiting jobs',
  '  /resume        continue after a failed job',
  '  /quit          finish the current job, then exit',
].join('\n'));

const status = () => {
  const s = readState();
  console.log(`current: ${current ? `[${current.source}] ${current.title} (stage ${s.stage ?? '?'})` : 'idle'}${paused ? '   PAUSED after a failure, type /resume' : ''}`);
  console.log(`waiting: ${queue.length}   target: ${repo}   push to: ${pushRef}   issues with label: ${label || '(all)'}`);
};

const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: 'gigaline> ' });
let pasting = null;
const requestQuit = () => {
  if (quitting) { console.log('Forcing exit. If a job was running, clear its stale record next start (the factory does this automatically).'); process.exit(130); }
  quitting = true;
  console.log(current ? 'Finishing the current job, then exiting (press Ctrl+C again to force).' : 'Exiting.');
  if (queue.length) log(`discarding ${queue.length} waiting job(s)`);
  queue.length = 0;
};
process.on('SIGINT', requestQuit);

rl.on('line', (raw) => {
  const line = stripBom(raw);
  if (pasting) {
    if (line.trim() === '.') { const t = pasting.join('\n'); pasting = null; if (t.trim()) enqueue(cliJob(t)); rl.setPrompt('gigaline> '); }
    else pasting.push(line);
    rl.prompt();
    return;
  }
  const text = line.trim();
  if (!text) { rl.prompt(); return; }
  if (text === '/help') help();
  else if (text === '/status') status();
  else if (text === '/queue') console.log(queue.length ? queue.map((j, i) => `${i + 1}. [${j.source}] ${j.title}`).join('\n') : 'queue is empty');
  else if (text === '/resume') { paused = false; log('resumed'); }
  else if (text === '/quit') requestQuit();
  else if (text === '/paste') { pasting = []; rl.setPrompt('paste> '); console.log('Paste the requirement; end with a line containing only a dot.'); }
  else if (text.startsWith('/file ')) {
    const p = resolve(text.slice(6).trim().replace(/^"|"$/g, ''));
    try { enqueue(cliJob(stripBom(readFileSync(p, 'utf8')), `file ${p}`)); } catch (e) { console.log(`cannot read ${p}: ${e.message}`); }
  } else if (text.startsWith('/')) console.log('unknown command; type /help');
  else enqueue(cliJob(text));
  rl.prompt();
});
rl.on('close', () => {
  inputClosed = true;
  if (process.stdin.isTTY) requestQuit();
});

// ---------- go ----------
console.log(`\nGigaLine factory is on.\n  target repo : ${repo}\n  origin      : ${repoUrl}\n  pushes to   : ${pushRef}\n  GitHub      : issues labelled "${label || '(any)'}" are pulled every ${watchSeconds}s\n  gateway     : http://localhost:4000 (up)\n`);
help();
ingest();
if (process.stdin.isTTY) rl.prompt();

while (true) {
  if (!current && !paused && queue.length && !quitting) {
    current = queue.shift();
    try { await runJob(current); } catch (e) { log(`job crashed: ${e.stack || e}`); paused = true; }
    current = null;
    if (process.stdin.isTTY) rl.prompt();
    continue;
  }
  // batch mode: input was piped and is finished, so leave once the work is done
  if (!current && (quitting || (inputClosed && !process.stdin.isTTY && (paused || !queue.length)))) break;
  await sleep(1000);
}

for (const c of children) { try { c.kill(); } catch { /* ignore */ } }
try { unlinkSync(lockPath); } catch { /* ignore */ }
log('factory stopped');
process.exit(0);
