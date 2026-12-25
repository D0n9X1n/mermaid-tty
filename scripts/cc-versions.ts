// The version job's CLI. `list PUBLISHED_JSON ARTIFACT_NAMES [VERSION]` prints the legs to test, each { os, version },
// as a JSON array for the workflow's matrix: ARTIFACT_NAMES holds one artifact name per line, as the Actions API lists
// the repo's artifacts, and each leg-<version>-<os> among them is a leg already tested. VERSION, from
// workflow_dispatch, retries just that one, on every system. Any other VERSION exits 2: falling back to the usual list
// could test nothing and still pass as a retry.
import { existsSync, readFileSync } from 'node:fs'
import { legsOf, tested, untested } from './lib/cc-versions.ts'
const [mode, published = '', artifacts = '', version = ''] = process.argv.slice(2)
const read = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8') : '')
if (mode !== 'list') {
  console.error('usage: node scripts/cc-versions.ts list PUBLISHED_JSON ARTIFACT_NAMES [VERSION]')
  process.exit(2)
}

if (version !== '' && !/^\d+\.\d+\.\d+$/.test(version)) {
  console.error(`version ${JSON.stringify(version)}: expected X.Y.Z, such as 2.1.326`)
  process.exit(2)
}

const legs = version === '' ? untested(JSON.parse(read(published) || '[]'), tested(read(artifacts))) : legsOf(version)
console.log(JSON.stringify(legs))
