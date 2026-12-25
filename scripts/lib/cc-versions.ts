// The scheduled Claude Code version job (B4): which versions to test, and on which systems. No dependencies, so the
// version job needs no docs tooling; its workflow rule runs on the parsed YAML tree in docs/ci-rules.ts.
const STABLE = /^\d+\.\d+\.\d+$/
// The systems each version is tested on, as the runner images the workflow's matrix names.
export const OSES = ['ubuntu-latest', 'macos-latest', 'windows-latest'] as const
// One leg of the version job: a Claude Code version on one system.
export type Leg = { os: string; version: string }

// The legs earlier scheduled runs tested: each one that ran uploads an artifact named leg-<version>-<os>, pass or fail,
// so the Actions API's artifact list is the record, and nothing is written back to the repo. A leg that never got a
// runner uploads nothing, so it is not in the record. A retry (workflow_dispatch) names its legs retry-<version>-<os>,
// which are not the record either: a retry of an old version can't move the selection back.
export const tested = (names: string): Leg[] =>
  [...new Set(names.match(/^leg-\d+\.\d+\.\d+-\S+$/gm) ?? [])].map((name) => {
    const [, version, os] = /^leg-([\d.]+)-(\S+)$/.exec(name)!
    return { os: os!, version: version! }
  })

// The legs to test, oldest version first, of at most `limit` versions: every leg of each stable version published after
// the newest recorded one, and each leg missing from the record among the `limit` versions up to it, whose runner never
// came. With no record, only the latest version. The look back starts no earlier than the oldest record, so a version
// from before the job, or whose record expired, is never scheduled. It is also bounded, as a missing leg tested late
// outlives the rest of its version's record, which would otherwise look missing once expired.
export function untested(published: string[], done: Leg[], limit = 20): Leg[] {
  const stable = published.filter((v) => STABLE.test(v))
  const seen = new Set(done.map((leg) => `${leg.version} ${leg.os}`))
  const recorded = done.map((leg) => stable.indexOf(leg.version)).filter((i) => i >= 0)
  const from =
    recorded.length === 0 ? stable.length - 1 : Math.max(Math.min(...recorded), Math.max(...recorded) + 1 - limit)
  return stable
    .slice(Math.max(0, from))
    .map((version) => legsOf(version).filter((leg) => !seen.has(`${leg.version} ${leg.os}`)))
    .filter((legs) => legs.length > 0)
    .slice(0, limit)
    .flat()
}

// version's leg on each system.
export const legsOf = (version: string): Leg[] => OSES.map((os) => ({ os, version }))

// Whether stable version v is floor or later, each a major.minor.patch, compared part by part as numbers.
export function atLeast(v: string, floor: string): boolean {
  const a = v.split('.').map(Number)
  const b = floor.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) {
      return (a[i] ?? 0) > (b[i] ?? 0)
    }
  }

  return true
}
