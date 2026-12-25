// B4/B5/B7 workflow rules: inspect the YAML tree, sharing its fail-closed parser and SHA-pin checks.
import { need, readWorkflow } from './workflow-tree.ts'
type Step = {
  id?: string
  run?: string
  uses?: string
  shell?: string
  if?: string
  env?: Record<string, string>
  with?: Record<string, unknown>
}
type Job = {
  steps?: Step[]
  strategy?: { 'fail-fast'?: boolean; matrix?: { os?: string[] } }
  'runs-on'?: string
  permissions?: Record<string, string>
}
// A job's steps that are objects; none when it has no steps list. A malformed step is skipped here, so the rule that
// needs it reports it missing rather than throwing.
const steps = (job?: Job): Step[] =>
  Array.isArray(job?.steps) ? job.steps.filter((s) => s && typeof s === 'object') : []
// Every job of a workflow; none when it has no jobs map.
const jobs = (value: any): Job[] => Object.values(value?.jobs ?? {})
// Whether a step of job runs command. A string must be one whole line of a run script, trimmed, so a command that only
// appears inside a longer line does not count; a regex is tested against the whole script, and anchors with /m.
const hasRun = (job: Job, command: string | RegExp) =>
  steps(job).some(
    (s) =>
      typeof s?.run === 'string' &&
      (typeof command === 'string' ? s.run.split('\n').some((line) => line.trim() === command) : command.test(s.run)),
  )
// Whether s uses actions/<name> pinned to a full commit SHA: a tag or branch could move under the workflow.
const action = (s: Step, name: string) => new RegExp(`^actions/${name}@[0-9a-f]{40}$`).test(s?.uses ?? '')
// The rules every cross-platform job meets: each of the three OSes runs to the end even when another fails, on Node 26
// from the pinned setup action, with an exact Claude Code version from npm. The versions job leaves out the OS list and
// the version, as both come from the legs under test (scripts/lib/cc-versions.ts).
const MATRIX: [string, (j: Job) => unknown][] = [
  ['fail-fast: false', (j) => j.strategy?.['fail-fast'] === false],
  [
    '3-OS matrix',
    (j) => JSON.stringify(j.strategy?.matrix?.os) === '["ubuntu-latest","macos-latest","windows-latest"]',
  ],
  ['runs-on matrix.os', (j) => j['runs-on'] === '${{ matrix.os }}'],
  [
    'Node 26 via pinned actions/setup-node',
    (j) => steps(j).some((s) => action(s, 'setup-node') && String(s.with?.['node-version']) === '26'),
  ],
  ['pinned Claude Code from npm', (j) => hasRun(j, /^npm install -g @anthropic-ai\/claude-code@\d+\.\d+\.\d+\s*$/m)],
]
// ci.yml's problems: unreadable YAML, then each missing rule. It runs once for each commit of a pull request and once
// for main, with a read-only token, cancels superseded runs, and its check, e2e and gallery jobs each run their own
// scripts.
export function ciErrors(yml: string): string[] {
  const { errors, value } = readWorkflow('ci.yml', yml)
  const w = value as any
  const check: Job = w?.jobs?.check ?? {}
  const e2e: Job = w?.jobs?.e2e ?? {}
  const gallery: Job = w?.jobs?.gallery ?? {}
  return [
    ...errors,
    ...need('ci.yml', w, [
      [
        'pull_request trigger on every PR',
        (w) =>
          Object.hasOwn(w.on, 'pull_request') &&
          (w.on.pull_request === null || Object.keys(w.on.pull_request).length === 0),
      ],
      [
        // On every branch, it would run a pull request's commits a second time.
        'push trigger on main only',
        (w) => JSON.stringify(w.on.push) === '{"branches":["main"]}',
      ],
      [
        'read-only workflow token',
        (w) =>
          w.permissions.contents === 'read' && Object.values(w.permissions).every((v) => v === 'read' || v === 'none'),
      ],
      [
        'concurrency that cancels superseded runs',
        (w) => w.concurrency.group === 'ci-${{ github.ref }}' && w.concurrency['cancel-in-progress'] === true,
      ],
    ]),
    ...need('ci.yml check job', check, [
      ...MATRIX,
      [
        'the code style gate after its tooling',
        (j) => hasRun(j, 'npm ci --prefix scripts/style') && hasRun(j, 'node scripts/style/run.ts'),
      ],
      ['check.sh under bash', (j) => steps(j).some((s) => s.run === 'bash scripts/check.sh' && s.shell === 'bash')],
      [
        'GH_TOKEN for the GitHub render cross-check (D15d)',
        (j) => steps(j).some((s) => s.run === 'bash scripts/check.sh' && s.env?.GH_TOKEN === '${{ github.token }}'),
      ],
      [
        'GH_TOKEN on every check-docs step (D15d)',
        (j) =>
          steps(j)
            .filter((s) => s.run === 'node scripts/check-docs.ts')
            .every((s) => s.env?.GH_TOKEN === '${{ github.token }}'),
      ],
    ]),
    ...need('ci.yml e2e job', e2e, [
      ...MATRIX,
      [
        'tmux on Linux',
        (j) =>
          steps(j).some(
            (s) => s.if === "runner.os == 'Linux'" && s.run === 'sudo apt-get update && sudo apt-get install -y tmux',
          ),
      ],
      ['tmux on macOS', (j) => steps(j).some((s) => s.if === "runner.os == 'macOS'" && s.run === 'brew install tmux')],
      ['e2e tooling on every OS', (j) => steps(j).some((s) => !s.if && s.run === 'npm ci --prefix scripts/e2e')],
      [
        'C.UTF-8 on Linux',
        (j) =>
          steps(j).some(
            (s) =>
              s.run?.startsWith('node scripts/e2e/run.ts') &&
              s.env?.LC_ALL === "${{ runner.os == 'Linux' && 'C.UTF-8' || '' }}",
          ),
      ],
      ['A9 run', (j) => hasRun(j, /^node scripts\/e2e\/run\.ts(?:\s|$)/)],
      ['the hooks type check, on the types A9 left', (j) => hasRun(j, 'node scripts/typecheck.ts --hooks')],
    ]),
    ...need('ci.yml gallery job', gallery, [
      ['gallery render', (j) => hasRun(j, /^node scripts\/render-gallery\.ts(?:\s|$)/)],
      ['artifact upload', (j) => steps(j).some((s) => action(s, 'upload-artifact'))],
    ]),
    // npm ci only where its tooling runs: e2e installs scripts/e2e and check scripts/docs; any other install would put
    // packages in a job that runs none of them.
    ...Object.entries(w?.jobs ?? {}).flatMap(([name, job]) =>
      steps(job as Job)
        .filter(
          (s) =>
            /\bnpm ci\b/.test(s.run ?? '') &&
            !(
              (name === 'e2e' && s.run === 'npm ci --prefix scripts/e2e') ||
              (name === 'check' && s.run === 'npm ci --prefix scripts/docs') ||
              (name === 'check' && s.run === 'npm ci --prefix scripts/style')
            ),
        )
        .map(() => 'ci.yml: npm ci outside its tooling job'),
    ),
  ]
}
// release.yml's problems: unreadable YAML, then each missing rule. A v* tag publishes only once the wiki for that
// commit has published and the tag matches plugin.json; the notes come from the tag's own history and are checked once
// published, then A9 runs against the copy installed from the marketplace.
export function releaseErrors(yml: string): string[] {
  const { errors, value } = readWorkflow('release.yml', yml)
  const w = value as any
  const release: Job = w?.jobs?.release ?? {}
  return [
    ...errors,
    ...need('release.yml', w, [
      ['v* tag trigger', (w) => JSON.stringify(w.on.push.tags) === '["v*"]' && Object.keys(w.on.push).length === 1],
      [
        'read-only workflow token',
        (w) =>
          w.permissions.contents === 'read' && Object.values(w.permissions).every((v) => v === 'read' || v === 'none'),
      ],
    ]),
    ...need('release.yml release job', release, [
      [
        'job-scoped contents: write and actions: read',
        (j) => j.permissions?.contents === 'write' && j.permissions?.actions === 'read',
      ],
      [
        'publish-wiki run for the tagged commit',
        (j) =>
          hasRun(
            j,
            /^conclusion="\$\(gh api "repos\/\$\{GITHUB_REPOSITORY\}\/actions\/workflows\/publish-wiki\.yml\/runs\?branch=main&head_sha=\$\{GITHUB_SHA\}&per_page=1" -q '\.workflow_runs\[0\]\.conclusion'\)"$/m,
          ),
      ],
      ['publish-wiki concluded success', (j) => hasRun(j, 'test "$conclusion" = success')],
      ['tag check', (j) => hasRun(j, 'node scripts/check-release.ts tag "$GITHUB_REF_NAME"')],
      [
        "notes generated from the tag's issues and PRs",
        (j) => hasRun(j, 'python3 scripts/release-notes.py "$GITHUB_REF_NAME" > "$RUNNER_TEMP/release-notes.md"'),
      ],
      [
        'full history for the notes',
        (j) =>
          steps(j).some(
            (s) => action(s, 'checkout') && s.with?.['fetch-depth'] === 0 && s.with?.['fetch-tags'] === true,
          ),
      ],
      [
        'notes check on the published release',
        (j) =>
          hasRun(j, 'gh release view "$GITHUB_REF_NAME" --json body -q .body | node scripts/check-release.ts notes -'),
      ],
      [
        'a release a re-run finds is kept',
        (j) => hasRun(j, /^gh release view "\$GITHUB_REF_NAME" [^\n]*\|\|\n\s*gh release create "\$GITHUB_REF_NAME" /m),
      ],
      ['GitHub marketplace install', (j) => hasRun(j, 'claude plugin marketplace add D0n9X1n/mermaid-tty')],
      [
        'A9 against the installed copy',
        (j) => hasRun(j, /^node scripts\/e2e\/run\.ts --installed "\$CLAUDE_CONFIG_DIR"(?:\s|$)/),
      ],
    ]),
  ]
}
// B4: the scheduled job runs A9 on every newly published Claude Code version, one leg per OS and version. Each leg's
// artifact, pass or fail, is the record of what was tested: the list job reads the artifact names, and no job writes to
// the repo.
export function versionsErrors(yml: string): string[] {
  const { errors, value } = readWorkflow('claude-code-versions.yml', yml)
  const w = value as any
  const list: Job = w?.jobs?.list ?? {}
  const a9: Job & { strategy?: { matrix?: { include?: unknown } } } = w?.jobs?.a9 ?? {}
  const writers = Object.entries<any>(w?.jobs ?? {}).filter(([, j]) => j?.permissions?.contents === 'write')
  return [
    ...errors,
    ...need('claude-code-versions.yml', w, [
      [
        'a schedule of a few hours',
        (w) => w.on.schedule.length === 1 && /^\d+ \*\/\d+ \* \* \*$/.test(w.on.schedule[0].cron),
      ],
      ['workflow_dispatch with a version input', (w) => Object.hasOwn(w.on.workflow_dispatch.inputs, 'version')],
      [
        'read-only workflow token',
        (w) =>
          w.permissions.contents === 'read' && Object.values(w.permissions).every((v) => v === 'read' || v === 'none'),
      ],
      ['actions: read, to list past legs', (w) => w.permissions.actions === 'read'],
    ]),
    ...need('claude-code-versions.yml list job', list, [
      ['tested versions from the artifact names', (j) => hasRun(j, /actions\/artifacts/)],
      ['untested-leg list', (j) => hasRun(j, /^legs="\$\(node scripts\/cc-versions\.ts list /m)],
    ]),
    ...need('claude-code-versions.yml a9 job', a9, [
      ...MATRIX.filter(([rule]) => !['3-OS matrix', 'pinned Claude Code from npm'].includes(rule)),
      ['at most three legs at once', (j) => j.strategy?.['max-parallel'] === 3],
      [
        'the listed legs, each an OS and a version',
        (j) => JSON.stringify(j.strategy.matrix) === '{"include":"${{ fromJSON(needs.list.outputs.legs) }}"}',
      ],
      ['that version from npm', (j) => hasRun(j, 'npm install -g "@anthropic-ai/claude-code@${{ matrix.version }}"')],
      [
        'A9 per version',
        (j) => hasRun(j, /^node scripts\/e2e\/run\.ts --claude-version "\$\{\{ matrix\.version \}\}"(?:\s|$)/),
      ],
      [
        'a result per leg',
        (j) =>
          steps(j).some(
            (s) =>
              s.if === 'always()' &&
              action(s, 'upload-artifact') &&
              s.with?.name ===
                "${{ github.event_name == 'schedule' && 'leg' || 'retry' }}-${{ matrix.version }}-${{ matrix.os }}",
          ),
      ],
    ]),
    ...(w?.permissions?.contents === 'write' || writers.length
      ? ['claude-code-versions.yml: contents: write; the version job writes nothing to the repo']
      : []),
    ...(w?.jobs?.record ? ['claude-code-versions.yml: a record job; the leg artifacts are the record'] : []),
  ]
}
// The runner image each value of runner.os stands for.
const IMAGES: Readonly<Record<string, string>> = { Linux: 'ubuntu-', macOS: 'macos-', Windows: 'windows-' }
// Whether a job or step runs on one of the job's systems at least, and fails its run when it fails: no
// continue-on-error, and no condition but one on the OS that names a system the job has.
const counts = (x: Step | Job, job: Job) => {
  const { if: when, 'continue-on-error': ignored } = x as { if?: unknown; 'continue-on-error'?: unknown }
  if (ignored !== undefined || when === undefined) {
    return ignored === undefined
  }

  const image = IMAGES[/^runner\.os == '(\w+)'$/.exec(String(when))?.[1] ?? '']
  const { os = [], exclude } = (job.strategy?.matrix ?? {}) as { os?: string[]; exclude?: unknown }
  if (exclude !== undefined) {
    // A matrix that leaves some legs out may leave this system's out.
    return false
  }

  const systems = job['runs-on'] === '${{ matrix.os }}' ? os : [job['runs-on']]
  return image !== undefined && systems.some((os) => typeof os === 'string' && os.startsWith(image))
}
// The ids of the steps that can cover a check. Coverage must never silently accept IDs extracted from unreadable YAML
// or a shell script, nor a step that is switched off or whose failure is ignored.
export function stepIds(...ymls: string[]): Set<string> {
  return new Set(
    ymls.flatMap((yml) => {
      const { unreadable, value } = readWorkflow('workflow', yml)
      if (unreadable.length) {
        throw new Error(unreadable.join('\n'))
      }

      return jobs(value)
        .filter((j) => counts(j, j))
        .flatMap((j) => steps(j).filter((s) => counts(s, j)))
        .flatMap((s) => (typeof s.id === 'string' ? [s.id] : []))
    }),
  )
}
