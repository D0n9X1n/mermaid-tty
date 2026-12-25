import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readWorkflow } from '../docs/workflow-tree.ts'
import { versionsErrors } from '../docs/ci-rules.ts'
const SHA = 'a'.repeat(40)
const NODE = `      - uses: actions/setup-node@${SHA} # v7.1.0\n        with:\n          node-version: 26\n`
const VERS =
  "on:\n  schedule:\n    - cron: '41 */4 * * *'\n  workflow_dispatch:\n    inputs:\n      version:\n        required: false\n\npermissions:\n  contents: read\n  actions: read\n\njobs:\n" +
  '  list:\n    outputs:\n      legs: ${{ steps.untested.outputs.legs }}\n    steps:\n      - id: untested\n        run: |\n          gh api "repos/r/actions/artifacts" > b\n          legs="$(node scripts/cc-versions.ts list a b)"\n' +
  '  a9:\n    needs: list\n    strategy:\n      fail-fast: false\n      max-parallel: 3\n      matrix:\n' +
  '        include: ${{ fromJSON(needs.list.outputs.legs) }}\n    runs-on: ${{ matrix.os }}\n    steps:\n' +
  NODE +
  '      - run: npm install -g "@anthropic-ai/claude-code@${{ matrix.version }}"\n      - id: a9-version\n        run: node scripts/e2e/run.ts --claude-version "${{ matrix.version }}"\n' +
  `      - if: always()\n        uses: actions/upload-artifact@${SHA} # v7.0.2\n        with:\n          name: \${{ github.event_name == 'schedule' && 'leg' || 'retry' }}-\${{ matrix.version }}-\${{ matrix.os }}\n`
test('the version workflow passes, and each clause is required', () => {
  assert.deepEqual(versionsErrors(VERS), [])
  for (const [from, to, want] of [
    ["'41 */4 * * *'", "'41 4 * * 1'", 'schedule'],
    ['    inputs:\n      version:\n        required: false\n', '', 'version input'],
    ['fail-fast: false', 'fail-fast: true', 'fail-fast'],
    ['max-parallel: 3', 'max-parallel: 9', 'at most three legs at once'],
    [' --claude-version "${{ matrix.version }}"', '', 'A9 per version'],
    ['contents: read\n', 'contents: write\n', 'writes nothing to the repo'],
    ['  actions: read\n', '', 'actions: read'],
    ['repos/r/actions/artifacts', 'repos/r/branches', 'artifact names'],
    ['      - if: always()\n        uses: actions/upload', '      - uses: actions/upload', 'a result per leg'],
    ['${{ fromJSON(needs.list.outputs.legs) }}', '[{ os: ubuntu-latest, version: 2.1.308 }]', 'the listed legs'],
    ['"@anthropic-ai/claude-code@${{ matrix.version }}"', '@anthropic-ai/claude-code@latest', 'that version from npm'],
    [
      '  a9:\n    needs: list\n',
      '  a9:\n    needs: list\n    permissions:\n      contents: write\n',
      'writes nothing to the repo',
    ],
    ['scripts/cc-versions.ts list a b', 'scripts/other.ts list a b', 'untested-leg list'],
  ]) {
    assert.ok(
      versionsErrors(VERS.replace(from, () => to)).some((e) => e.includes(want)),
      want,
    )
  }
})
const real = () => readFileSync(new URL('../../.github/workflows/claude-code-versions.yml', import.meta.url), 'utf8')
test('the real version workflow passes, keeps the runner context out of job env, and check-docs runs its rule', () => {
  assert.deepEqual(versionsErrors(real()), [])
  for (const [id, j] of Object.entries<any>((readWorkflow('claude-code-versions.yml', real()).value as any).jobs)) {
    assert.ok(!JSON.stringify(j.env ?? {}).includes('runner.'), `${id}: runner context in job env`)
  }

  assert.match(
    readFileSync(new URL('../check-docs.ts', import.meta.url), 'utf8'),
    /versionsErrors\(read\('\.github\/workflows\/claude-code-versions\.yml'\)\)/,
  )
})
test('a record job, which would write a ledger back to the repo, fails the rule', () => {
  const rec = '  record:\n    needs: [list, a9]\n    steps:\n      - run: git push origin HEAD:claude-code-tested\n'
  assert.ok(versionsErrors(VERS + rec).some((e) => e.includes('the leg artifacts are the record')))
})
