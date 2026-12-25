// A node:test reporter for fresh-clone.ts: each file that Node's test discovery ran, one per line, /-separated and
// relative to the current directory. entryFile is that file; file is where the test was written, which can be a helper.
// A file that reported no test of its own gets a record with file only. Real paths, since a temp dir can be a link, or
// a short name on Windows.
import { realpathSync } from 'node:fs'
import { relative } from 'node:path'

type TestEvent = { type: string; data: { file?: string; entryFile?: string } }

export default async function* discovered(events: AsyncIterable<TestEvent>): AsyncGenerator<string> {
  const root = realpathSync.native(process.cwd())
  const seen = new Set<string>()
  for await (const { type, data } of events) {
    const file = data.entryFile ?? data.file
    if ((type === 'test:pass' || type === 'test:fail') && file !== undefined && !seen.has(file)) {
      seen.add(file)
      yield `${relative(root, realpathSync.native(file)).replaceAll('\\', '/')}\n`
    }
  }
}
