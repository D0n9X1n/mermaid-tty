import test from 'node:test'
import assert from 'node:assert/strict'
import { apartFrom, split, splitFences, type Segment } from '../../hooks/fences.ts'

const F = '```mermaid\nflowchart TD\nA-->B\n```\n'
const CR = 'Hi\r\n```mermaid\r\nflowchart TD\r\nA-->B\r\n```\r\nBye'
const prose = (text: string): Segment => ({ kind: 'prose', text })
const mermaid = (text: string, body: string): Segment => ({ kind: 'mermaid', text, body })

test('A6.hook-tests: prose and fences split and re-join exactly (LF and CRLF)', () => {
  for (const r of [`Intro\n${F}Outro`, `${F}${F}`, `P1\n\n${F}\nP2`, CR]) {
    const s = splitFences(r)
    assert.equal(s.map((x) => x.text).join(''), r)
    assert.ok(
      s.some((x) => x.kind === 'mermaid'),
      r,
    )
  }

  assert.deepEqual(
    splitFences(`Intro\n${F}Outro`).map((x) => x.kind),
    ['prose', 'mermaid', 'prose'],
  )
  assert.equal((splitFences(F)[0] as { body: string }).body, 'flowchart TD\nA-->B')
})

test('A6.hook-tests: unclosed and nested fences stay prose', () => {
  assert.deepEqual(splitFences('x\n```mermaid\nflowchart TD\n'), [
    { kind: 'prose', text: 'x\n```mermaid\nflowchart TD\n' },
  ])
  const nested = '````md\n' + F + '````\n'
  assert.deepEqual(splitFences(nested), [{ kind: 'prose', text: nested }])
})

test('A6.hook-tests: whitespace-only prose between two fences is its own exact segment (LF and CRLF)', () => {
  const CF = F.replaceAll('\n', '\r\n')
  const lf = mermaid(F, 'flowchart TD\nA-->B')
  const crlf = mermaid(CF, 'flowchart TD\r\nA-->B')
  for (const [fence, seg, gap] of [
    [F, lf, '\n'],
    [F, lf, '\n\n'],
    [F, lf, ' \t\n'],
    [F, lf, '\r\n\r\n'],
    [CF, crlf, '\r\n'],
    [CF, crlf, '\r\n\r\n'],
  ] as const) {
    assert.deepEqual(splitFences(fence + gap + fence), [seg, prose(gap), seg], JSON.stringify(fence + gap))
  }
})

test('A6.hook-tests: exact segments at the edges: empty, no fence, fence first or last, no final newline, empty body, CRLF', () => {
  const body = 'flowchart TD\nA-->B'
  assert.deepEqual(splitFences(''), [])
  assert.deepEqual(splitFences('just prose\n'), [prose('just prose\n')])
  assert.deepEqual(splitFences(F + F), [mermaid(F, body), mermaid(F, body)])
  assert.deepEqual(splitFences(`Intro\n${F}Outro`), [prose('Intro\n'), mermaid(F, body), prose('Outro')])
  assert.deepEqual(splitFences(`P1\n\n${F}\nP2`), [prose('P1\n\n'), mermaid(F, body), prose('\nP2')])
  assert.deepEqual(splitFences('P\n```mermaid\nA\n```'), [prose('P\n'), mermaid('```mermaid\nA\n```', 'A')])
  assert.deepEqual(splitFences('```mermaid\n```\nZ'), [mermaid('```mermaid\n```\n', ''), prose('Z')])
  // CRLF inside a body is kept; only the body's last line end is dropped.
  assert.deepEqual(splitFences(CR), [
    prose('Hi\r\n'),
    mermaid('```mermaid\r\nflowchart TD\r\nA-->B\r\n```\r\n', 'flowchart TD\r\nA-->B'),
    prose('Bye'),
  ])
})

test('A6.hook-tests: a diagram opens on 0-3 spaces and 3+ backticks or tildes, and closes on the same char, at least as long, then blanks', () => {
  for (const [r, body] of [
    ['   ```mermaid\nA\n   ```\n', 'A'], // 3 spaces before the opener and the closer
    ['~~~mermaid\nA\n~~~\n', 'A'], // tildes
    ['```  mermaid \t\nA\n```\n', 'A'], // the info is trimmed
    ['````mermaid\nA\n```\n````\n', 'A\n```'], // a shorter closer is body; an equal one closes
    ['```mermaid\nA\n`````\n', 'A'], // a longer closer closes
    ['```mermaid\nA\n``` \t\n', 'A'], // blanks may follow the closer
    ['```mermaid\nA\n~~~\n```\n', 'A\n~~~'], // the other char does not close
    ['```mermaid\nA ```\n```\n', 'A ```'], // a fence after text does not close
    ['```mermaid\n  A  \n\n```\n', '  A  \n'], // the body keeps its blanks and loses only its last line end
  ] as const) {
    assert.deepEqual(splitFences(r), [mermaid(r, body)], JSON.stringify(r))
  }
})

test('A6.hook-tests: a reply with no closed mermaid fence is one prose segment', () => {
  for (const r of [
    '    ```mermaid\nA\n```\n', // 4 spaces: not an opener
    '``mermaid\nA\n```\n', // 2 backticks: not an opener
    '~~mermaid\nA\n~~~\n', // 2 tildes: not an opener
    'x ```mermaid\nA\n```\n', // text before the fence: not an opener
    '```mermaidx\nA\n```\n', // the info must be exactly mermaid
    '````mermaid\nA\n```\n', // the closer is shorter than the opener
    '```mermaid\nA\n~~~\n', // the closer uses the other char
    '```mermaid\nA\n    ```\n', // 4 spaces: not a closer
    '```mermaid\nA\n``` x\n', // text after the closer
    '```\n```mermaid\nA\n```\n', // a mermaid line inside a bare fence is content
    '```js\n```mermaid\nA\n```\n', // ...and inside a fence with an info
    '~~~ a`b\n```mermaid\nA\n```\n~~~\n', // a tilde opener's info may hold a backtick
  ]) {
    assert.deepEqual(splitFences(r), [prose(r)], JSON.stringify(r))
  }
})

test('A6.hook-tests: a fence closed before a diagram stays prose, and so does one left open after it', () => {
  const D = '```mermaid\nA\n```\n'
  const d = mermaid(D, 'A')
  assert.deepEqual(splitFences('```js\nx\n```\n' + D), [prose('```js\nx\n```\n'), d])
  // a backtick in a backtick info: not an opener
  assert.deepEqual(splitFences('``` a`b\n' + D), [prose('``` a`b\n'), d])
  assert.deepEqual(splitFences(D + '```mermaid\nB\n'), [d, prose('```mermaid\nB\n')])
})

// CommonMark ends a line at LF, CRLF or a lone CR, and nowhere else: U+2028 and U+2029 (JS line terminators, which `.`
// does not match) and U+0085 are ordinary characters. They may sit in an info string, never on a closer line. from code
// points: raw, they are invisible in source
const SEP = [0x2028, 0x2029, 0x85].map((c) => String.fromCharCode(c))

test('A6.hook-tests: QA repro: U+2028 in the info string of an outer fence still opens it, so its nested diagram stays prose', () => {
  const r = '````md' + SEP[0] + 'x\n```mermaid\nflowchart TD\nA-->B\n```\n````\n' // SEP[0] is U+2028
  assert.deepEqual(splitFences(r), [prose(r)])
})

test('A6.hook-tests: QA repro: a lone CR ends a line, and every segment keeps its bytes', () => {
  assert.deepEqual(splitFences('Hi\r```mermaid\rflowchart TD\rA-->B\r```\rBye'), [
    prose('Hi\r'),
    mermaid('```mermaid\rflowchart TD\rA-->B\r```\r', 'flowchart TD\rA-->B'),
    prose('Bye'),
  ])
})

test('A6.hook-tests: U+2028, U+2029 and U+0085 are plain info-string characters: the fence opens, and beside mermaid they make it no diagram', () => {
  const D = '```mermaid\nA\n```\n'
  for (const s of SEP) {
    for (const r of [
      '````md' + s + 'x\n' + D + '````\n', // an outer fence with the char in its info hides the diagram
      '~~~' + s + '\n' + D + '~~~\n', // ...and so does a tilde one
      '```mermaid' + s + '\nA\n```\n', // the info is trimmed of spaces and tabs only, so this info is not mermaid
      '```' + s + 'mermaid\nA\n```\n',
    ]) {
      assert.deepEqual(splitFences(r), [prose(r)], JSON.stringify(r))
    }

    const fence = '```' + s + 'x\nB\n```\n' // a closed fence with the char in its info, then a diagram
    assert.deepEqual(splitFences(fence + D), [prose(fence), mermaid(D, 'A')], JSON.stringify(s))
  }
})

test('A6.hook-tests: a closing run with U+2028, U+2029 or U+0085 before or after it on its line does not close (LF, CRLF, lone CR)', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    for (const s of SEP) {
      for (const bad of ['```' + s, '``` ' + s, s + '```']) {
        const r = ['```mermaid', 'A', bad, '```', ''].join(eol)
        assert.deepEqual(splitFences(r), [mermaid(r, 'A' + eol + bad)], JSON.stringify(r))
      }
    }
  }
})

test('A6.hook-tests: LF, CRLF and lone CR mixed in one reply: each is one line end, and every segment keeps its bytes', () => {
  const F1 = '```mermaid\r\nA\rB\n```\r' // opener CRLF; body CR then LF; closer CR
  const F2 = '~~~mermaid\rC\r\nD\n~~~\r\n' // opener CR; body CRLF then LF; closer CRLF
  const F3 = '````mermaid\nE\r```\r\n````\n' // a shorter run ending CRLF is body
  assert.deepEqual(splitFences('a\nb\r\nc\r' + F1 + 'mid\r\n' + F2 + '\r' + F3 + 'end'), [
    prose('a\nb\r\nc\r'),
    mermaid(F1, 'A\rB'),
    prose('mid\r\n'),
    mermaid(F2, 'C\r\nD'),
    prose('\r'),
    mermaid(F3, 'E\r```'),
    prose('end'),
  ])
})

test('A6.hook-tests: 600 seeded random replies (prose, fences, LF/CRLF/CR, U+2028/U+2029, ` and ~) split into the segments they were built from', () => {
  let seed = 20261028 // fixed, so every run checks the same replies
  const rand = () => {
    // mulberry32
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (n: number) => Math.floor(rand() * n)
  const pick = (a: string[]) => a[int(a.length)]!
  const [S, P] = SEP as [string, string]
  // Prose lines never open a fence and body lines never close one; an info is mermaid only when trimmed of spaces and
  // tabs.
  const PROSE = [
    '',
    'text',
    ' x',
    S + 'y' + P,
    '``mermaid',
    '~~',
    '    ```mermaid',
    S + '```mermaid',
    'a' + S + '~~~',
    '``` a`b',
    '```mermaid`',
  ]
  const BODY = [
    '',
    'flowchart TD',
    'A-->B',
    S + 'A' + P,
    '```mermaid',
    '~~~mermaid',
    '``` x',
    '    ```',
    '```' + S,
    '~~~' + P,
    S + '```',
    '``',
  ]
  const MERMAID = ['mermaid', ' mermaid \t', '\tmermaid']
  const OTHER = ['', 'js', 'md' + S + 'x', 'mermaid' + S, P + 'mermaid', 'mermaid' + P, 'mermaid\u0085', 'mermaidx']
  for (let n = 0; n < 600; n++) {
    const want: Segment[] = []
    let reply = ''
    let last = ''
    let from = 0
    const line = (text: string) => {
      last = pick(['\n', '\r\n', '\r'])
      if (text === '' && last === '\n' && reply.endsWith('\r')) {
        last = '\r\n'
      } // else the lone CR and this LF read as one CRLF

      reply += text + last
    }
    const blocks = int(7)
    for (let b = 0; b < blocks; b++) {
      if (rand() < 0.4) {
        line(pick(PROSE))
        continue
      }

      const ch = pick(['`', '~'])
      const other = ch === '`' ? '~' : '`'
      const len = 3 + int(3)
      const at = reply.length
      const isMermaid = rand() < 0.5
      const indent = int(4)
      line(
        ' '.repeat(indent) +
          ch.repeat(len) +
          (isMermaid ? pick(MERMAID) : pick(ch === '`' ? OTHER : [...OTHER, 'a`b'])),
      )
      const bodyAt = reply.length
      for (let k = int(4); k > 0; k--) {
        line(pick([...BODY, other.repeat(3 + int(3)), ...(len > 3 ? [ch.repeat(len - 1)] : [])]))
      }

      // Each body line loses the opener's indentation where it starts with that many spaces; no generated line starts
      // with fewer spaces or a tab, which would make the fence prose.
      const raw = reply.length > bodyAt ? reply.slice(bodyAt, reply.length - last.length) : ''
      const body = (raw.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [])
        .map((l) => (l.startsWith(' '.repeat(indent)) ? l.slice(indent) : l))
        .join('')
      if (b === blocks - 1 && rand() < 0.2) {
        continue
      } // the last fence may stay open: prose to the end

      line(' '.repeat(int(4)) + ch.repeat(len + int(2)) + pick(['', ' ', '\t', ' \t ']))
      if (isMermaid) {
        if (at > from) {
          want.push(prose(reply.slice(from, at)))
        }

        want.push(mermaid(reply.slice(at), body))
        from = reply.length
      }
    }

    if (reply && rand() < 0.3) {
      // no final line end
      reply = reply.slice(0, -last.length)
      if (from > reply.length) {
        const end = want.at(-1)!
        end.text = end.text.slice(0, -last.length)
        from = reply.length
      }
    }

    if (from < reply.length) {
      want.push(prose(reply.slice(from)))
    }

    const got = splitFences(reply)
    assert.equal(got.map((x) => x.text).join(''), reply, JSON.stringify(reply))
    assert.deepEqual(got, want, JSON.stringify(reply))
  }
})

test('a fence opened on a list item is read to its closer, so the diagram after it still draws', () => {
  const D = '```mermaid\nflowchart LR\nC --> D\n```'
  const d = mermaid(D, 'flowchart LR\nC --> D')
  for (const item of [
    '- ```mermaid\n  flowchart LR\n  A --> B\n  ```\n\n',
    '* ```js\n  x\n  ```\n\n',
    '1. ```mermaid\n   A --> B\n   ```\n\n',
    '  10) ~~~mermaid\n      A --> B\n      ~~~\n\n',
  ]) {
    assert.deepEqual(splitFences(item + D), [prose(item), d], JSON.stringify(item))
  }
})

test('a list item fence ends with its item, at the first line indented less than the item', () => {
  const r = '- ```js\nfoo\n```mermaid\nA\n```\n'
  assert.deepEqual(splitFences(r), [prose('- ```js\nfoo\n'), mermaid('```mermaid\nA\n```\n', 'A')])
})

test('an indented fence loses the opener indentation from each body line, as CommonMark reads it', () => {
  for (const [r, body] of [
    ['  ```mermaid\n  mindmap\n  root\n     child\n  ```\n', 'mindmap\nroot\n   child'],
    ['   ```mermaid\n   mindmap\nroot\n      child\n```\n', 'mindmap\nroot\n   child'],
    ['  ```mermaid\r\n  A\r\n\r\n  B\r\n  ```\r\n', 'A\r\n\r\nB'],
  ] as const) {
    assert.deepEqual(splitFences(r), [mermaid(r, body)], JSON.stringify(r))
  }
})

test('an indented fence whose body Markdown renderers would read differently stays prose', () => {
  for (const r of [
    '  ```mermaid\n  mindmap\nroot\n   child\n \tgrandchild\n  ```', // a tab where the indentation comes off
    '  ```mermaid\n  mindmap\n  root\n child\n  ```\n', // a line indented less than the opener
    '   ```mermaid\n\tA\n   ```\n',
  ]) {
    assert.deepEqual(splitFences(r), [prose(r)], JSON.stringify(r))
  }
})

test('the info string mermaid matches in any letter case', () => {
  for (const r of ['```Mermaid\nA\n```\n', '~~~MERMAID\nA\n~~~\n', '``` mErMaId\nA\n```\n']) {
    assert.deepEqual(splitFences(r), [mermaid(r, 'A')], JSON.stringify(r))
  }

  for (const r of ['```mermaıd\nA\n```\n', '```MERMAİD\nA\n```\n']) {
    assert.deepEqual(splitFences(r), [prose(r)], JSON.stringify(r))
  }
})

test('a fence after a list item fence, still inside the item, is its content and never a diagram', () => {
  const r = '- ```js\n  x\n  ```\n  ```mermaid\nflowchart LR\nA --> B\n```\n'
  assert.deepEqual(
    splitFences(r).filter((x) => x.kind === 'mermaid'),
    [],
  )
})

test('a closed fence in a list item body draws, its body without the indentation of its opener', () => {
  for (const [r, body] of [
    ['- item\n\n  ```mermaid\n  A\n  ```\n', 'A'],
    ['1. item\n   ```mermaid\n   A\n   ```\n', 'A'],
  ] as const) {
    assert.deepEqual(
      splitFences(r)
        .filter((x) => x.kind === 'mermaid')
        .map((x) => (x as { body: string }).body),
      [body],
      JSON.stringify(r),
    )
  }
})

test('an ordered item numbered other than 1 cannot interrupt a paragraph, so its fence opens no item', () => {
  const r = 'text\n2. ```js\n   x\n   ```\n~~~mermaid\nflowchart LR\nA --> B\n~~~\n'
  assert.deepEqual(
    splitFences(r).filter((s) => s.kind === 'mermaid'),
    [],
  )
})

test('a list item fence keeps blank lines, and a fence at the item boundary still draws', () => {
  const D = '```mermaid\nA\n```\n'
  assert.deepEqual(splitFences('- ```js\n\n  ```\n' + D), [prose('- ```js\n\n  ```\n'), mermaid(D, 'A')])
  assert.deepEqual(splitFences('- ```js\n' + D), [prose('- ```js\n'), mermaid(D, 'A')])
})

test('a whitespace-only body line of an indented fence loses its spaces', () => {
  const r = '  ```mermaid\n  A\n \n  B\n  ```\n'
  assert.deepEqual(splitFences(r), [mermaid(r, 'A\n\nB')])
})

test('a reply whose Markdown the scanner cannot follow exactly draws no later diagram, as review found', () => {
  for (const r of [
    '- - ```js\n    ```\n  ```\n  ~~~mermaid\n  flowchart LR\n  A --> B\n  ~~~\n', // an item that starts an item
    '- \t```js\n  ```\n```mermaid\nflowchart LR\nA --> B\n```\n', // a tab after the marker
    'heading\n===\n2. ```js\n   ```mermaid\n   flowchart LR\n   A --> B\n   ```\n', // a setext heading
    '> quote\n2. ```js\n   ```mermaid\n   flowchart LR\n   A --> B\n   ```\n', // a list after a quote
    '- \u2028\nlazy\n  ```mermaid\nflowchart LR\nA --> B\n```\n', // U+2028 is text, not blank
    '<pre>\n```mermaid\nA\n```\n</pre>\n', // an HTML block that can run past blank lines
  ]) {
    assert.deepEqual(
      splitFences(r).filter((x) => x.kind === 'mermaid'),
      [],
      JSON.stringify(r),
    )
  }
})

test('a diagram after a block quote, a table or a heading still draws when the Markdown is plain', () => {
  const D = '```mermaid\nA\n```\n'
  for (const before of ['> note\n\n', '| a | b |\n| - | - |\n| 1 | 2 |\n\n', '# Title\n', 'Title\n===\n', '> note\n']) {
    assert.deepEqual(splitFences(before + D).filter((x) => x.kind === 'mermaid').length, 1, JSON.stringify(before))
  }
})

test('a diagram after a block-level HTML tag and a blank line draws; inside the HTML block, a fence is raw HTML', () => {
  const D = '```mermaid\nA\n```\n'
  assert.equal(
    splitFences('<details>\n<summary>x</summary>\n\n' + D + '\n</details>\n').filter((x) => x.kind === 'mermaid')
      .length,
    1,
  )
  assert.equal(splitFences('<div>\n' + D + '</div>\n').filter((x) => x.kind === 'mermaid').length, 0)
})

test('an empty list item ends at the blank line after it, so a fence below it is a top-level one', () => {
  const r = '-\n\n  ~~~\n```mermaid\nflowchart LR\nA --> B\n```\n'
  assert.deepEqual(
    splitFences(r).filter((x) => x.kind === 'mermaid'),
    [],
  )
})

test('an autolink or an inline tag in a paragraph starts no HTML block, so a diagram after it draws', () => {
  const D = '```mermaid\nA\n```\n'
  for (const before of [
    '<https://example.com>\n\n',
    '<me@example.com>\n\n',
    '- <https://example.com>\n\n',
    'Text\n<span>\n\n',
  ]) {
    assert.equal(splitFences(before + D).filter((x) => x.kind === 'mermaid').length, 1, JSON.stringify(before))
  }
})

test('a line of inline HTML read as an HTML block never hides the fence that follows it', () => {
  for (const tag of ['<span class="x">text</span>', '<x invalid=>', '<b title="x">inline</b>']) {
    const r = tag + '\n~~~js\n\n```mermaid\nflowchart LR\nA --> B\n```\n~~~\n'
    assert.deepEqual(
      splitFences(r).filter((x) => x.kind === 'mermaid'),
      [],
      JSON.stringify(r),
    )
  }
})

// The prose after the first diagram of reply, as it is drawn apart from it.
const apart = (reply: string) => {
  const r = split(reply)
  const drawn = r.segments.findIndex((s) => s.kind === 'mermaid')
  return r.segments
    .slice(drawn + 1)
    .map((_, k) => apartFrom(r, drawn, drawn + 1 + k))
    .join('')
}
const IN_ITEM = '1. a\n\n   ```mermaid\n   A\n   ```\n'

test('text after a diagram in a list item loses the indentation of the items it goes on with, and no more', () => {
  for (const [after, want] of [
    // The item's own text and its nested list.
    ['\n   text\n\n     - nested\n', '\ntext\n\n  - nested\n'],
    // The next item, and all after it, stay as written.
    ['\n   text\n2. next\n\n   more\n', '\ntext\n2. next\n\n   more\n'],
    // A code block keeps its own indentation, a tab in it included; line ends and blank lines are kept.
    ['   ```js\r\n     f()\r\n   \tg()\r\n\r\n   ```\r\n', '```js\r\n  f()\r\n\tg()\r\n\r\n```\r\n'],
    // A tab after the indentation is the columns it spans there.
    ['   \tprose\n', ' prose\n'],
    // A lazy line goes on with the item's paragraph, so the item goes on after it; a new block does not.
    ['   first\nlazy\n\n    next\n', 'first\nlazy\n\n next\n'],
    ['   first\n# Heading\n\n    code\n', 'first\n# Heading\n\n    code\n'],
    // Indented code, a heading, its underline or a heading in a nested item is no paragraph to go on with.
    ['       code\noutside\n\n    code\n', '    code\noutside\n\n    code\n'],
    ['   Title\n   ===\noutside\n\n    code\n', 'Title\n===\noutside\n\n    code\n'],
    ['   - # Done\noutside\n\n    code\n', '- # Done\noutside\n\n    code\n'],
    ['   > # Done\noutside\n\n    code\n', '> # Done\noutside\n\n    code\n'],
    ['   -\noutside\n\n    code\n', '-\noutside\n\n    code\n'],
    // Nor does a tag alone, outside the item, though inside it the paragraph would go on.
    ['   first\n<br>\n\n    code\n', 'first\n<br>\n\n    code\n'],
    ['   > quoted\n   <br>\nlazy\n\n    code\n', '> quoted\n<br>\nlazy\n\n    code\n'],
    ['   first\n   <br>\nlazy\n\n    next\n', 'first\n<br>\nlazy\n\n next\n'],
    // A line that ends a code block's item ends the block, whose closing run then says so.
    ['   ```\n   x\ny\n\n    z\n', '```\nx\n```\ny\n\n    z\n'],
  ] as const) {
    assert.equal(apart(IN_ITEM + after), want, JSON.stringify(after))
  }
})
test('text after a diagram in a nested item loses only what the items it is still in take', () => {
  const nested = '- a\n  - b\n\n    ```mermaid\n    A\n    ```\n'
  // This fence is indented four columns, so it is not drawn, and the reply is one segment of prose.
  assert.equal(split(nested).segments.length, 1)
  const inner = '- - b\n\n   ```mermaid\n   A\n   ```\n  still in the outer\n\n      code\n'
  assert.equal(apart(inner).includes('still in the outer'), true)
})
test('a code block after a diagram keeps the tabs in it, past a quote, HTML or a marker on its line too', () => {
  const code = 'all:\n   \tgo build\n'
  for (const [before, want] of [
    ['', ''],
    ['   > Build locally.\n\n', '> Build locally.\n\n'],
    ['   <details>\n\n', '<details>\n\n'],
  ] as const) {
    const after = `${before}   \`\`\`makefile\n   ${code}   \`\`\`\n`
    assert.equal(apart(IN_ITEM + after), `${want}\`\`\`makefile\nall:\n\tgo build\n\`\`\`\n`, JSON.stringify(after))
  }

  // On a list item's own line, and as indented code.
  assert.equal(apart(`${IN_ITEM}   > q\n   - \`\`\`\n     \tx\n     \`\`\`\n`), '> q\n- ```\n  \tx\n  ```\n')
  assert.equal(apart(`${IN_ITEM}\n       all:\n       \tgo\n`), '\n    all:\n    \tgo\n')
})
test('after a quote in a list item, code blocks are still followed to their real ends', () => {
  const make = '   ```makefile\n   all:\n   \tgo build\n   ```\n'
  const made = '```makefile\nall:\n\tgo build\n```\n'
  for (const [after, want] of [
    // A run indented four columns or more is content, not a closer, and stays one when a tab indents it.
    ['   ~~~text\n       ~~~\n   \tfoo\n   ~~~\n', '~~~text\n    ~~~\n\tfoo\n~~~\n'],
    ['   - x\n     ```\n     \t```\n     ```\n', '- x\n  ```\n     ```\n  ```\n'],
    // A fence left open ends with its nested item.
    [
      `   - example\n     \`\`\`text\n     Hello\n   end\n\n${make}`,
      `- example\n  \`\`\`text\n  Hello\nend\n\n${made}`,
    ],
    // Raw HTML runs past a blank line to its end, and a fence in it opens nothing.
    [`   <pre>\n\n   \`\`\`\n   </pre>\n${make}`, `<pre>\n\n\`\`\`\n</pre>\n${made}`],
    [`   <!-- note -->\n${make}`, `<!-- note -->\n${made}`],
    // An inline tag starts no HTML block, a block's tag does, and an item's end closes one.
    [`   <b>Note</b>\n   \`\`\`\n   x\n\n   \`\`\`\n${make}`, `<b>Note</b>\n\`\`\`\nx\n\n\`\`\`\n${made}`],
    ['   - x\n   <div>\n   \ty\n# Next\n', '- x\n<div>\n\ty\n\n# Next\n'],
    // A lazy line goes on with the quote's paragraph, and the item goes on after it.
    [`   > more\nlazy\n\n${make}`, `> more\nlazy\n\n${made}`],
  ] as const) {
    assert.equal(apart(`${IN_ITEM}   > q\n\n${after}`), `> q\n\n${want}`, JSON.stringify(after))
  }
})
test('text right after a quote goes on with it only where the quote ends in a paragraph', () => {
  const next = 'Run it:\n\n    npm test\n'
  // After these the text is outside the item, so its code keeps all its indentation.
  for (const quote of [
    ['> | Job | Status |', '> | --- | --- |', '> | Test | Failed |'],
    ['> Latency | Status', '> --- | ---', '> <100 ms | OK', '> <kbd>C</kbd> | Stop'],
    ['> Title', '> ==='],
    ['> <div>x</div>'],
    ['> ```', '> x', '> ```'],
    ['> > # Done'],
    ['> > # Done', '> x', '> ==='],
    ['> x', '>'],
  ]) {
    const text = quote.join('\n')
    assert.equal(apart(`${IN_ITEM}\n   ${quote.join('\n   ')}\n${next}`), `\n${text}\n${next}`, text)
  }

  // An item right after a quote starts a paragraph of its own, whose underline and table are read as such.
  for (const item of ['- Title\n  ===', '1. a | b\n   --- | ---\n   x | y']) {
    const reply = `${IN_ITEM}\n   > q\n   ${item.replaceAll('\n', '\n   ')}\n${next}`
    assert.equal(apart(reply), `\n> q\n${item}\n${next}`, item)
  }

  // After these it is still in the item, and so is the line after it.
  for (const quote of [['> x'], ['> # Done', '> x'], ['> - x'], ['> > x']]) {
    const text = quote.join('\n')
    assert.equal(apart(`${IN_ITEM}\n   ${quote.join('\n   ')}\n${next}`), `\n${text}\nRun it:\n\n npm test\n`, text)
  }
})
test('no diagram draws after a lazy line of a block quote, where this scanner is not sure of the Markdown', () => {
  const reply = '> quote\nlazy\n\n```mermaid\nA\n```\n'
  assert.equal(splitFences(reply).length, 1)
  assert.equal(splitFences(reply.replace('lazy\n', '')).length, 2)
})
test('a lone tag after a list hides no later diagram, and no example of one', () => {
  const diagram = '\n```mermaid\nA\n```\n'
  const drawn = (reply: string) => splitFences(reply).filter((s) => s.kind === 'mermaid').length
  for (const text of [
    '- a\n<br>\n## Next\n',
    '1. a\n<br/>\n2. b\n\nHere:\n',
    '- a\n  - b\n  <br>\n  - c\n',
    '- a\n<br>\n- b:\n  ```sh\n  npm test\n  ```\n\n## Next\n',
  ]) {
    assert.equal(drawn(text + diagram), 1, text)
  }

  const example = '- ````markdown\n  # x\n\n  ```mermaid\n  A\n  ```\n  ````\n'
  assert.equal(drawn(`- <sub>Note.\n</sub>\n${example}`), 0)
})
test('a lone tag after a nested item hides no fence from the text after a diagram', () => {
  const note = '   - <sub>Note.\n   </sub>\n'
  // A blank line in the diagram, or in a code block, does not make its closer an opener.
  const steps = '\n2. Test\n\n   ```sh\n   npm test\n   ```\n'
  assert.equal(apart(`1. a:\n${note}   \`\`\`mermaid\n   A\n\n   B\n   \`\`\`\n${steps}`), steps)

  const make = '   ```makefile\n   all:\n   \tnpm test\n   ```\n'
  assert.equal(
    apart(`${IN_ITEM}\n${note}   - Run:\n     \`\`\`sh\n     x\n\n     y\n     \`\`\`\n\n${make}`),
    '\n- <sub>Note.\n</sub>\n- Run:\n  ```sh\n  x\n\n  y\n  ```\n\n```makefile\nall:\n\tnpm test\n```\n',
  )
})
test('the list items a line is in are not copied for each line', () => {
  const n = 1000
  const { places } = split(`${'- '.repeat(n)}item\n${'x\n'.repeat(n)}`)
  assert.equal(new Set(places.map((p) => p.item)).size, 1)
})
test('at the top level, text after a diagram stays as written', () => {
  const reply = '```mermaid\nA\n```\n     code\n- x\n\n  y\n'
  assert.equal(apart(reply), '     code\n- x\n\n  y\n')
})
