// A8 no-build: in a fresh clone, with nothing installed, bare `node --test` must pass; no default-discovered test may
// need the docs parser. Those tests are named *.docs-spec.ts, outside Node's default patterns; CI runs them after
// `npm ci --prefix scripts/docs`. scripts/fresh-clone.ts runs the whole suite in a clone; the test below proves only
// that such a run would fail.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { testCount } from '../fresh-clone.ts'
const here = fileURLToPath(new URL('.', import.meta.url))
const docs = resolve(here, '../docs') + sep
const reaches = (f: string, seen = new Set<string>()): boolean =>
  !seen.has(f) &&
  !!seen.add(f) &&
  [...readFileSync(f, 'utf8').matchAll(/from '(\.[^']+)'/g)]
    .map((m) => resolve(dirname(f), m[1]!))
    .some((p) => p.startsWith(docs) || reaches(p, seen))
const files = readdirSync(here)
const specs = files.filter((f) => f.endsWith('.docs-spec.ts'))
test('A8.no-build: every test that reaches scripts/docs is a .docs-spec.ts, and no *_test.ts does', () => {
  assert.deepEqual(
    files.filter((f) => f.endsWith('_test.ts') && reaches(join(here, f))),
    [],
  )
  assert.ok(specs.length > 0 && specs.every((f) => reaches(join(here, f))), specs.join())
})
// A child of a test run inherits NODE_TEST_CONTEXT and reports to its parent instead of running; drop it, as in a fresh
// shell.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'NODE_TEST_CONTEXT'))
// The mutation's import specifier is a const, so the reaches() scan of this file's text does not take it for this
// file's own import.
const parser = '../scripts/docs/markdown.ts'
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })
test('A8.no-build: bare node --test fails in a fresh copy of the tracked files once a default test imports the docs parser', () => {
  const root = git(here, 'rev-parse', '--show-toplevel').trim()
  const dir = mkdtempSync(join(tmpdir(), 'mtty-'))
  try {
    // The repository's layout, as a clone has it: every tracked file at its own path, and no node_modules, so nothing
    // is installed. The other tests stay out: what they do cannot change this one's import.
    for (const f of git(root, 'ls-files', '-z')
      .split('\0')
      .filter((p) => p && !p.endsWith('_test.ts') && !p.split('/').includes('node_modules'))) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      copyFileSync(join(root, f), join(dir, f))
    }

    // The mutation: a default-discovered test that imports the parser fails for the missing package, not a missing
    // file.
    writeFileSync(
      join(dir, 'tests/leak_test.ts'),
      `import test from 'node:test';\nimport { parse } from '${parser}';\ntest('leak', () => { parse('# x'); });\n`,
    )
    const r = spawnSync(process.execPath, ['--test'], { cwd: dir, encoding: 'utf8', env })
    const out = r.stdout + r.stderr
    assert.notEqual(r.status, 0, out)
    assert.match(out, /Cannot find package 'mdast-util-from-markdown'/)
    assert.equal(testCount(r.stdout), 1, 'the leak is the only test that Node discovers')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
