#!/usr/bin/env node
// Factory Floor reporter. Never throws, never blocks the pipeline.
// Commands:
//   serve                       send `pipeline` once, then a `heartbeat` every 60 s until stopped (or state.status is "done"), then `done`
//   pipeline                    send the eight stage names once
//   heartbeat                   send one heartbeat from factory-logs/state.json
//   stage_change <stage> [status]
//   human_intervention [note]
//   done
// Settings come from profiles/local.env; real environment variables take precedence
// (used to point a dry run at a local echo server).
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const STAGES = ['intake', 'understand', 'spec', 'tdd', 'implement', 'review', 'verify', 'ship'];
const TIMEOUT_MS = 5000;
const HEARTBEAT_MS = 60_000;
const MAX_PER_MINUTE = 30;

function loadEnv() {
  const out = {};
  // profiles/local.env lives in the GigaLine checkout, not in the target repo we run inside.
  const f = fileURLToPath(new URL('../profiles/local.env', import.meta.url));
  if (existsSync(f)) {
    for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (m) out[m[1]] = m[2].trim();
    }
  }
  for (const k of ['FACTORY_URL', 'FACTORY_TOKEN', 'TEAM_ID']) if (process.env[k]) out[k] = process.env[k];
  return out;
}

const cfg = loadEnv();
const sent = [];

function readState() {
  try {
    return JSON.parse(readFileSync('factory-logs/state.json', 'utf8'));
  } catch {
    return {};
  }
}

async function send(payload) {
  try {
    if (!cfg.FACTORY_URL || !cfg.FACTORY_TOKEN) return null;
    const now = Date.now();
    while (sent.length && now - sent[0] > 60_000) sent.shift();
    if (sent.length >= MAX_PER_MINUTE) return null;
    sent.push(now);
    const res = await fetch(cfg.FACTORY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.FACTORY_TOKEN}` },
      body: JSON.stringify({ team_id: cfg.TEAM_ID, ts: new Date().toISOString(), ...payload }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.status;
  } catch {
    return null; // swallow every error
  }
}

const sendPipeline = () => send({ type: 'pipeline', stages: STAGES });

const STATUSES = new Set(['working', 'blocked', 'waiting_on_human', 'done']);
const isInt = (n) => Number.isInteger(n) && n >= 0;

// Convert factory-logs/state.json into the shape Factory Floor validates.
function heartbeatPayload(s) {
  const p = { type: 'heartbeat' };
  if (s.stage) p.stage = s.stage;
  p.status = STATUSES.has(s.status) ? s.status : 'working';
  if (s.now) p.now = String(s.now);
  const pr = s.progress;
  if (typeof pr === 'number' && pr >= 0 && pr <= 1) p.progress = { done: Math.round(pr * 100), total: 100 };
  else if (pr && isInt(pr.done) && isInt(pr.total) && pr.done <= pr.total) p.progress = { done: pr.done, total: pr.total };
  if (s.tests && isInt(s.tests.passed) && isInt(s.tests.failed)) p.tests = { passed: s.tests.passed, failed: s.tests.failed };
  p.agents_active = isInt(s.agents_active) ? s.agents_active : 0;
  p.human_interventions = isInt(s.human_interventions) ? s.human_interventions : 0;
  const bm = s.usage?.by_model;
  const byModel = Array.isArray(bm) ? bm : Object.entries(bm ?? {}).map(([model, v]) => ({ model, ...(typeof v === 'object' ? v : { tokens: v }) }));
  const calls = s.usage?.llm_calls ?? byModel.reduce((n, m) => n + (isInt(m.calls) ? m.calls : 0), 0);
  p.usage = { by_model: byModel, llm_calls: isInt(calls) ? calls : 0 };
  if (typeof s.links?.repo === 'string' && /^https?:\/\//.test(s.links.repo)) p.links = { repo: s.links.repo.slice(0, 300) };
  return p;
}

const sendHeartbeat = () => send(heartbeatPayload(readState()));

const sendDone = () => send({ type: 'done', summary: readState() });

async function serve() {
  await sendPipeline();
  const daemon = process.argv.includes('--daemon'); // factory daemon: heartbeat between jobs, done is sent per job by finish.mjs
  let stopping = false;
  const stop = () => { stopping = true; };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  while (!stopping) {
    await sendHeartbeat();
    for (let waited = 0; waited < HEARTBEAT_MS && !stopping; waited += 1000) {
      await new Promise((r) => setTimeout(r, 1000));
      if (!daemon && waited % 5000 === 0 && readState().status === 'done') stopping = true;
    }
  }
  if (!daemon) await sendDone();
}

const [, , cmd, ...rest] = process.argv;
try {
  switch (cmd) {
    case 'serve': await serve(); break;
    case 'pipeline': console.log(await sendPipeline()); break;
    case 'heartbeat': console.log(await sendHeartbeat()); break;
    case 'stage_change': console.log(await send({ type: 'stage_change', stage: rest[0], status: rest[1] ?? 'running' })); break;
    case 'human_intervention': console.log(await send({ type: 'human_intervention', note: rest.join(' ') })); break;
    case 'done': console.log(await sendDone()); break;
    default: console.error('usage: report.mjs <serve|pipeline|heartbeat|stage_change|human_intervention|done>');
  }
} catch {
  // swallow every error
}
