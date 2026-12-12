#!/usr/bin/env node
// Quality gates, run against a target repository.
// Usage: node scripts/gate.mjs <baseline|task|final|test-integrity> [--repo <path>] [options]
//   baseline        pnpm install, database reset, typecheck, tests, build
//   task            --tests "<filter>" : the task's tests, then all tests and the type check
//   final           fresh clone of the target, baseline there, then Playwright
//   test-integrity  --base <ref> --locked "tests,openspec/specs" : locked tests unchanged, no new skip/only
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const [, , cmd, ...rest] = process.argv;
const opt = (name, fallback) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : fallback;
};
const repo = resolve(opt('repo', process.cwd()));
const win = process.platform === 'win32';

function run(cwd, command, args = [], { soft = false } = {}) {
  console.log(`\n$ ${[command, ...args].join(' ')}   (in ${cwd})`);
  const r = spawnSync(command, args, { cwd, stdio: 'inherit', shell: win });
  if (r.status !== 0 && !soft) {
    console.error(`gate failed at: ${command} ${args.join(' ')}`);
    process.exit(r.status || 1);
  }
  return r.status === 0;
}

function hasScript(cwd, name) {
  const p = join(cwd, 'package.json');
  if (!existsSync(p)) return false;
  return Boolean(JSON.parse(readFileSync(p, 'utf8')).scripts?.[name]);
}

function baseline(cwd) {
  run(cwd, 'pnpm', ['install']);
  if (hasScript(cwd, 'db:reset')) run(cwd, 'pnpm', ['db:reset']);
  run(cwd, 'pnpm', ['-r', '--if-present', 'typecheck']);
  run(cwd, 'pnpm', ['-r', '--if-present', 'test']);
  run(cwd, 'pnpm', ['-r', '--if-present', 'build']);
}

function git(cwd, args) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`);
  return r.stdout;
}

switch (cmd) {
  case 'baseline':
    baseline(repo);
    break;
  case 'task': {
    const filter = opt('tests');
    if (filter) run(repo, 'pnpm', ['-r', '--if-present', 'test', '--', filter]);
    run(repo, 'pnpm', ['-r', '--if-present', 'test']);
    run(repo, 'pnpm', ['-r', '--if-present', 'typecheck']);
    break;
  }
  case 'final': {
    const url = git(repo, ['remote', 'get-url', 'origin']).trim();
    const dir = mkdtempSync(join(tmpdir(), 'gigaline-final-'));
    run(dir, 'git', ['clone', url, 'target']);
    const fresh = join(dir, 'target');
    baseline(fresh);
    const hasPw = ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs'].some((f) => existsSync(join(fresh, f)));
    if (hasPw) {
      run(fresh, 'npx', ['playwright', 'install', 'chromium']);
      run(fresh, 'npx', ['playwright', 'test']);
    } else {
      console.log('no Playwright config in target; skipping browser tests');
    }
    break;
  }
  case 'test-integrity': {
    const base = opt('base', 'HEAD~1');
    const locked = opt('locked', 'tests,openspec/specs').split(',').map((s) => s.trim()).filter(Boolean);
    const changed = git(repo, ['diff', '--name-status', `${base}...HEAD`, '--', ...locked]).trim();
    const bad = [];
    // Locked files may be added only by the test-writer stage; any modify/delete/rename is a violation.
    for (const line of changed.split('\n').filter(Boolean)) if (!line.startsWith('A')) bad.push(`locked file changed: ${line}`);
    const added = git(repo, ['diff', '--unified=0', `${base}...HEAD`]).split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++'));
    const skipRe = /\b(it|test|describe)\.(skip|only)\b|\b(xit|xdescribe|fit|fdescribe)\(/;
    for (const l of added) if (skipRe.test(l)) bad.push(`new skip/only: ${l.trim()}`);
    if (bad.length) {
      console.error(bad.join('\n'));
      process.exit(1);
    }
    console.log('test-integrity ok');
    break;
  }
  default:
    console.error('usage: gate.mjs <baseline|task|final|test-integrity> [--repo path]');
    process.exit(2);
}
