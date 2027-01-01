// The taste test: fetch a leftover onto this computer and find out whether it
// still holds together. Nothing the repository wrote is ever run: no install
// scripts, no build scripts, no tests. Only the tools' own checks.
//
// On a Sprite this runs on a second, disposable Sprite (the taster) that has
// no connectors, so a stranger's repository never sits beside the fridge.

import { execFile } from 'node:child_process';
import { mkdtemp, rm, readFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const MAX_KB = 60000;           // GitHub's size figure: bigger boxes are not fetched
const FULL = /^[A-Za-z0-9_.-]{1,39}\/[A-Za-z0-9_.-]{1,100}$/;

function run(cmd, args, { cwd, timeout = 30000, env = {} } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    execFile(cmd, args, {
      cwd, timeout, killSignal: 'SIGKILL', maxBuffer: 4 * 1024 * 1024,
      env: { PATH: process.env.PATH, HOME: cwd || tmpdir(), LANG: 'C', GIT_TERMINAL_PROMPT: '0', CI: '1', npm_config_ignore_scripts: 'true', ...env },
    }, (err, stdout, stderr) => {
      resolve({
        ok: !err, code: err?.code ?? 0, timedOut: Boolean(err?.killed),
        missing: err?.code === 'ENOENT', out: String(stdout), err: String(stderr), ms: Date.now() - started,
      });
    });
  });
}

const exists = (p) => stat(p).then(() => true, () => false);
const firstLine = (s) => (s.split('\n').map((l) => l.trim()).find((l) => /error|cannot|not found|unsupported|failed|invalid/i.test(l)) || s.trim().split('\n').pop() || '').slice(0, 160);

async function node(dir) {
  const pkg = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'));
  const wants = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length;
  if (!wants) return { kind: 'Node', good: true, line: 'No ingredients to go off.', facts: ['no dependencies'] };
  // Resolve the dependency tree against today's registry. Nothing is downloaded
  // into the project and no script runs.
  const r = await run('npm', ['install', '--package-lock-only', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], { cwd: dir, timeout: 60000 });
  if (r.missing) return null;
  if (r.timedOut) return { kind: 'Node', good: null, line: 'Still resolving after a minute.', facts: [`${wants} dependencies`] };
  if (!r.ok) return { kind: 'Node', good: false, line: 'The ingredients no longer fit together.', facts: [`${wants} dependencies`, firstLine(r.err)] };
  const o = await run('npm', ['outdated', '--json', '--long'], { cwd: dir, timeout: 40000 });
  let behind = 0;
  try {
    const list = JSON.parse(o.out || '{}');
    behind = Object.values(list).filter((d) => d.latest && d.wanted && String(d.latest).split('.')[0] !== String(d.wanted).split('.')[0]).length;
  } catch { /* no list, no count */ }
  return { kind: 'Node', good: true, line: behind ? 'Still resolves, on old ingredients.' : 'Still resolves cleanly.', facts: [`${wants} dependencies`, `${behind} a major version behind`] };
}

async function python(dir) {
  const r = await run('python3', ['-m', 'compileall', '-q', '-x', '(^|/)(\\.git|node_modules|venv|\\.venv)/', '.'], { cwd: dir, timeout: 40000 });
  if (r.missing) return null;
  const v = await run('python3', ['--version'], { cwd: dir });
  const ver = (v.out || v.err).trim();
  if (r.timedOut) return { kind: 'Python', good: null, line: 'Still compiling after forty seconds.', facts: [ver] };
  if (!r.ok) return { kind: 'Python', good: false, line: 'It no longer parses on today’s Python.', facts: [ver, firstLine(r.out + r.err)] };
  return { kind: 'Python', good: true, line: 'Every file still parses.', facts: [ver] };
}

async function go(dir) {
  const r = await run('go', ['vet', './...'], { cwd: dir, timeout: 90000, env: { GOFLAGS: '-mod=mod', GOPATH: path.join(dir, '.gopath'), GOCACHE: path.join(dir, '.gocache'), CGO_ENABLED: '0' } });
  if (r.missing) return null;
  const v = await run('go', ['version'], { cwd: dir });
  const ver = v.out.trim().replace(/^go version /, '');
  if (r.timedOut) return { kind: 'Go', good: null, line: 'Still building after ninety seconds.', facts: [ver] };
  if (!r.ok) return { kind: 'Go', good: false, line: 'It no longer builds.', facts: [ver, firstLine(r.err)] };
  return { kind: 'Go', good: true, line: 'It still builds and vets clean.', facts: [ver] };
}

// Things any box can be asked, whatever it is written in.
async function generic(dir) {
  const names = await readdir(dir);
  const has = (re) => names.some((n) => re.test(n));
  const facts = [];
  facts.push(has(/^readme/i) ? 'has a label' : 'no label');
  facts.push(has(/^(test|tests|spec|__tests__)$/i) || has(/_test\.|\.test\./) ? 'was tasted once' : 'never tasted');
  if (await exists(path.join(dir, '.github', 'workflows'))) facts.push('has an oven timer');
  const grep = await run('git', ['grep', '-I', '-c', '-E', 'TODO|FIXME', '--', '.'], { cwd: dir, timeout: 15000 });
  const todos = grep.out.split('\n').map((l) => Number(l.split(':').pop()) || 0).reduce((a, b) => a + b, 0);
  if (todos) facts.push(`${todos} notes to self`);
  return facts;
}

export async function taste(full, { branch = '', sizeKb = 0 } = {}) {
  if (!FULL.test(full)) return { error: 'name' };
  if (sizeKb > MAX_KB) return { full, good: null, kind: '', line: 'Too big a pot to lift.', facts: [`${Math.round(sizeKb / 1000)} MB`], ms: 0 };
  const started = Date.now();
  const dir = await mkdtemp(path.join(tmpdir(), 'taste-'));
  try {
    const args = ['clone', '--depth', '1', '--single-branch', '--no-tags', '-c', 'core.hooksPath=/dev/null', '-c', 'protocol.file.allow=never'];
    if (branch) args.push('--branch', branch);
    const clone = await run('git', [...args, `https://github.com/${full}.git`, dir], { timeout: 45000 });
    if (!clone.ok) return { full, good: null, kind: '', line: 'Could not get the lid off.', facts: [firstLine(clone.err)], ms: Date.now() - started };

    let result = null;
    if (await exists(path.join(dir, 'package.json'))) result = await node(dir).catch(() => null);
    else if (await exists(path.join(dir, 'go.mod'))) result = await go(dir).catch(() => null);
    else if ((await readdir(dir)).some((n) => /\.py$|^pyproject\.toml$|^requirements.*\.txt$|^setup\.py$/.test(n))) result = await python(dir).catch(() => null);

    const extra = await generic(dir).catch(() => []);
    if (!result) result = { kind: '', good: null, line: 'Nothing here this kitchen knows how to taste.', facts: [] };
    return { full, ...result, facts: [...result.facts, ...extra].filter(Boolean).slice(0, 5), ms: Date.now() - started };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// node lib/taste.mjs owner/repo
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log(JSON.stringify(await taste(process.argv[2], { branch: process.argv[3] || '' }), null, 1));
}
