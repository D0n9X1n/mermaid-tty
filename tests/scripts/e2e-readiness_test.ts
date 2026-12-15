import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// A resumed transcript can be painted before the plugin registers its commands.
test('A9.harness: resumed side questions wait for plugin readiness after restoring the transcript', () => {
  const source = readFileSync(new URL('../../scripts/e2e/run.ts', import.meta.url), 'utf8')
  const resumed = source.slice(source.indexOf('  if (resumed) {'), source.indexOf('  const hold = mock.holdSide()'))
  assert.match(resumed, /s = await c\.resume\(\)/)
  assert.match(resumed, /await s\.waitFor\([\s\S]*await pluginLoaded\(s\)/)
})
