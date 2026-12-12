// Fails if any forbidden name appears in tracked files or commit messages.
// Author names/emails and the repository owner are not checked: they are outside what the factory writes.
// The list comes from the FORBIDDEN_NAMES environment variable (comma-separated) or from
// profiles/local.env. It is never stored in the repository.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

function fromLocalEnv() {
  const f = 'profiles/local.env';
  if (!existsSync(f)) return '';
  const m = readFileSync(f, 'utf8').match(/^FORBIDDEN_NAMES=(.*)$/m);
  return m ? m[1].trim() : '';
}

const names = (process.env.FORBIDDEN_NAMES || fromLocalEnv())
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (!names.length) {
  if (process.env.REQUIRE_FORBIDDEN_NAMES === '1') {
    console.error('FORBIDDEN_NAMES is not set; refusing to pass.');
    process.exit(1);
  }
  console.log('forbidden-name check skipped: no names configured');
  process.exit(0);
}

const git = (args) => {
  try {
    return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  } catch (e) {
    return e.status === 1 ? '' : (() => { throw e; })();
  }
};

let hits = 0;
for (const name of names) {
  const files = git(['grep', '-il', '--fixed-strings', name]).trim();
  const log = git(['log', '--all', '--format=%s%n%b'])
    .toLowerCase()
    .includes(name.toLowerCase());
  if (files) { hits++; console.error('forbidden name found in files:\n' + files.replace(/^/gm, '  ')); }
  if (log) { hits++; console.error('forbidden name found in commit history'); }
}
if (hits) process.exit(1);
console.log('forbidden-name check ok');
