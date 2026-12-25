import test from 'node:test'
import assert from 'node:assert/strict'
import { atLeast, legsOf, tested, untested, type Leg } from '../lib/cc-versions.ts'
const P = ['2.1.306', '2.1.307', '2.2.0-beta.1', '2.1.308', '2.1.309', '2.1.310']
const all = (...versions: string[]): Leg[] => versions.flatMap(legsOf)
const without = (legs: Leg[], os: string, version: string) =>
  legs.filter((leg) => !(leg.os === os && leg.version === version))
test('every leg of the stable versions after the newest tested one, oldest first; prereleases skipped; capped', () => {
  assert.deepEqual(legsOf('2.1.306'), [
    { os: 'ubuntu-latest', version: '2.1.306' },
    { os: 'macos-latest', version: '2.1.306' },
    { os: 'windows-latest', version: '2.1.306' },
  ])
  assert.deepEqual(untested(P, all('2.1.307', '2.1.308')), all('2.1.309', '2.1.310'))
  assert.deepEqual(untested(P, []), all('2.1.310'))
  assert.deepEqual(untested(P, all('2.1.306'), 2), all('2.1.307', '2.1.308'))
  assert.deepEqual(untested(P, all('2.1.310')), [])
  assert.deepEqual(untested([], []), [])
})
test('the tested legs are the leg-<version>-<os> artifacts, each once, pass or fail; other artifacts are not', () => {
  const names = 'leg-2.1.306-ubuntu-latest\nleg-2.1.306-ubuntu-latest\nleg-2.1.308-windows-latest\ngallery\nleg-x-y\n'
  assert.deepEqual(tested(names), [
    { os: 'ubuntu-latest', version: '2.1.306' },
    { os: 'windows-latest', version: '2.1.308' },
  ])
  // A retry's legs are retry-<version>-<os>: they are not the record, so a retry never moves the selection.
  assert.deepEqual(tested('retry-2.1.0-ubuntu-latest\nleg-2.1.20-ubuntu-latest\n'), [
    { os: 'ubuntu-latest', version: '2.1.20' },
  ])
  assert.deepEqual(tested('retry-2.1.0-ubuntu-latest\n'), [])
  assert.deepEqual(tested(''), [])
})
test('a leg that never got a runner is tested again, alone, after any newer version', () => {
  const done = without(all('2.1.307', '2.1.308', '2.1.309'), 'macos-latest', '2.1.308')
  assert.deepEqual(untested(P, done), [...all('2.1.310'), { os: 'macos-latest', version: '2.1.308' }])
  // Once it has run, nothing of that version is left.
  assert.deepEqual(untested(P, all('2.1.307', '2.1.308', '2.1.309')), all('2.1.310'))
})
test('a system with no runners for many versions never holds up a new one', () => {
  const pub = Array.from({ length: 21 }, (_, i) => `2.1.${i}`)
  const done = all(...pub.slice(0, 20)).filter((leg) => leg.os !== 'ubuntu-latest')
  assert.deepEqual(untested(pub, done).slice(0, 4), [...all('2.1.20'), { os: 'ubuntu-latest', version: '2.1.0' }])
})
test('a missing leg is looked for only among the last versions tested, and never before the oldest record', () => {
  const pub = Array.from({ length: 30 }, (_, i) => `2.1.${i}`)
  // 2.1.0 is recorded on one system only, its other records expired first: too far back to test again.
  assert.deepEqual(untested(pub, [{ os: 'macos-latest', version: '2.1.0' }, ...all(...pub.slice(10))]), [])
  // The versions before the first one the job tested are not missing legs.
  assert.deepEqual(untested(pub, all('2.1.28', '2.1.29')), [])
})
test('a failing version is tested once and never stalls the rest; expired records move the start up', () => {
  const pub = Array.from({ length: 22 }, (_, i) => `2.1.${i}`)
  const run1 = untested(pub, all('2.1.0'))
  assert.deepEqual(run1, all(...pub.slice(1, 21)))
  assert.deepEqual(untested(pub, [...all('2.1.0'), ...run1]), all('2.1.21'))
  // The first runs' artifacts expired: what is left still ends at the newest record, so nothing is retested.
  assert.deepEqual(untested(pub, all(...pub.slice(11, 21))), all('2.1.21'))
  // A retry's legs aren't the record at all: with the scheduled legs of 2.1.19 and 2.1.20 expired after a retry of
  // 2.1.0, only the latest is selected, never 2.1.1 to 2.1.20 again.
  assert.deepEqual(untested(pub, tested('retry-2.1.0-ubuntu-latest\nretry-2.1.0-macos-latest\n')), all('2.1.21'))
})
test('the CLI lists untested legs from artifact names, retries one version, and refuses anything else', async () => {
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  const { spawnSync } = await import('node:child_process')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { fileURLToPath } = await import('node:url')
  const cli = fileURLToPath(new URL('../cc-versions.ts', import.meta.url))
  const dir = mkdtempSync(join(tmpdir(), 'mtty-cc-'))
  const run = (...a: string[]) => spawnSync(process.execPath, [cli, ...a], { encoding: 'utf8' })
  try {
    const pub = join(dir, 'p.json')
    const names = join(dir, 'names.txt')
    writeFileSync(pub, JSON.stringify(P))
    writeFileSync(names, 'leg-2.1.309-ubuntu-latest\nleg-2.1.309-windows-latest\n')
    const listed = (...a: string[]) => JSON.parse(run('list', pub, ...a).stdout)
    assert.deepEqual(listed(names), [...all('2.1.310'), { os: 'macos-latest', version: '2.1.309' }])
    assert.deepEqual(listed(names, ''), listed(names))
    assert.deepEqual(listed(names, '2.1.306'), all('2.1.306'))
    assert.deepEqual(listed(join(dir, 'none.txt')), all('2.1.310'))
    for (const typo of ['v2.1.306', '2.1.306 ', '2.1', 'latest']) {
      const refused = run('list', pub, names, typo)
      assert.equal(refused.status, 2, typo)
      assert.equal(refused.stdout, '')
      assert.match(refused.stderr, /expected X\.Y\.Z/)
    }

    assert.equal(run('record').status, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
test('a version is at least a floor part by part, as numbers, not as text', () => {
  assert.equal(atLeast('2.1.314', '2.1.314'), true)
  assert.equal(atLeast('2.1.326', '2.1.314'), true)
  assert.equal(atLeast('2.1.1000', '2.1.314'), true)
  assert.equal(atLeast('2.2.0', '2.1.314'), true)
  assert.equal(atLeast('3.0.0', '2.1.314'), true)
  assert.equal(atLeast('2.1.313', '2.1.314'), false)
  assert.equal(atLeast('2.1.308', '2.1.314'), false)
  assert.equal(atLeast('2.0.999', '2.1.314'), false)
})
