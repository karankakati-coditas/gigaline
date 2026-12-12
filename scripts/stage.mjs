#!/usr/bin/env node
// Marks a pipeline stage as started: updates factory-logs/state.json, appends to the decision log
// and sends a stage_change event. Run inside the target repository.
// Usage: node stage.mjs <stage> [note...]
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const STAGES = ['intake', 'understand', 'spec', 'tdd', 'implement', 'review', 'verify', 'ship'];
const [, , stage, ...note] = process.argv;
const idx = STAGES.indexOf(stage);
if (idx < 0) {
  console.error(`unknown stage: ${stage}`);
  process.exit(2);
}

mkdirSync('factory-logs', { recursive: true });
const statePath = 'factory-logs/state.json';
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
Object.assign(state, {
  stage,
  status: 'working',
  now: note.join(' ') || `running ${stage}`,
  progress: { done: idx, total: STAGES.length },
  agents_active: 1,
});
state.stages = { ...(state.stages ?? {}), [stage]: { started_at: new Date().toISOString() } };
writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
appendFileSync('factory-logs/decisions.log', `${new Date().toISOString()} stage=${stage} ${note.join(' ')}\n`);

const report = fileURLToPath(new URL('./report.mjs', import.meta.url));
spawnSync(process.execPath, [report, 'stage_change', stage, 'working'], { stdio: 'ignore' });
