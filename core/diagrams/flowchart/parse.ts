// Reads a flowchart's header, nodes, shapes, labels, links and subgraphs into the graph model; its styling and
// accessibility directives draw nothing. A statement it cannot read whole fails, so the fence draws as source.
import { ALIASES, type Shape } from '../../caps.ts'
import { fail, isFail, type Fail } from '../../fail.ts'
import type { Dir, GCluster, GEdge, GNode, Graph, NodeRow } from '../../graph/model.ts'
import type { Source } from '../../source.ts'
import { decoded, labelLines, styled, type Br } from '../../text.ts'
import { unsupported } from '../../width.ts'
import { joinData, yamlValue } from './data.ts'
import { misread } from './ids.ts'
import { NAME, readLink, type Ends } from './links.ts'

// `flowchart` or `graph`, alone (top-down, as in Mermaid) or with a direction.
const HEADER = /^(flowchart|graph)( (TD|TB|BT|LR|RL))?$/
// Where Mermaid's lexer finds a direction statement: anywhere in a line, which it then reads whole as that statement;
// global, for matchAll. DIR_LINE: a line that is only one, with spaces and one ; after it.
const DIR_IN = /direction\s+(?:TB|BT|RL|LR|TD)/g
const DIR_LINE = /^direction\s+(TB|BT|RL|LR|TD)\s*;?$/
// As Mermaid's lexer reads them: an accTitle: or accDescr: statement, whose value runs to the line's end, and the
// opener of an accDescr {…} block, whose text runs to its first }, across lines. Both draw nothing. Sticky: matchAt
// tries each where a statement starts.
const ACC_LINE = /acc(?:Title|Descr)\s*:/y
const ACC_BLOCK = /accDescr\s*\{/y
// A #…; code at lastIndex: Mermaid encodes it before its lexer sees the ;, so it never ends a statement.
const CODE_AT = /#\w+;/y
// One space, as trim reads spaces.
const SPACE = /\s/
// A styling statement, which draws nothing: classDef, class, style, linkStyle or click, then a space.
const DIRECTIVE = /^(?:classDef|class|style|linkStyle|click)\s/
const ID = new RegExp(`^${NAME}`, 'u')
// A subgraph header: subgraph and spaces, then a title of several plain words, an id and what follows it, or a "title"
// alone. Words are one space apart, as Mermaid shows any run of them.
const SUBGRAPH = new RegExp(String.raw`^subgraph +(?:(${NAME}(?: ${NAME})+)|(${NAME}) *(.*)|("[^"]*"))$`, 'u')
// What starts the id of a subgraph with no name of its own: a line break, which no name in the source can hold.
const UNNAMED = '\n'
// An opener of a [title] that Mermaid's lexer reads as a shape's: [/, [\ or [|.
const SHAPED_TITLE = /^\[[/\\|]/
// What Mermaid's lexer reads as an edge's id@ where a token starts, ahead of any id or shape: a run with no space or
// quote up to an @, unless { or " follows it. So A[me@example.com] is no node, though A[write me@example.com] is.
const LINK_ID = /[^\s"]+@(?=[^{"])/y
// A :::name class at lastIndex, after a node's id or shape. It draws nothing.
const CLASS = new RegExp(String.raw`:::${NAME}`, 'uy')
// The & between two nodes of a group, spaces around it: Mermaid reads A&B as one id.
const AMP = /\s+&\s+/y
// Each opener with each closer it pairs with, longest opener first. [/ and [\ pair with either slash, and the closer
// found first decides the shape.
const BRACKETS: readonly (readonly [open: string, close: string, shape: Shape])[] = [
  ['(((', ')))', 'dcircle'],
  ['([', '])', 'stadium'],
  ['[[', ']]', 'subroutine'],
  ['[(', ')]', 'cylinder'],
  ['((', '))', 'circle'],
  ['{{', '}}', 'hexagon'],
  ['[/', '/]', 'leanR'],
  ['[/', '\\]', 'trap'],
  ['[\\', '\\]', 'leanL'],
  ['[\\', '/]', 'trapInv'],
  ['(', ')', 'round'],
  ['[', ']', 'rect'],
  ['{', '}', 'diamond'],
  ['>', ']', 'asym'],
]
// One key: value pair of an @{…} body, from lastIndex: a key, then a "…" or '…' value, whose , ; { and } are text, or a
// bare one up to the next , { or }. A quote is one only where a value starts, as in YAML: `it's ok` is a bare value.
const PAIR = /\s*([\w-]+)\s*:\s+("[^"]*"|'[^']*'|[^"',{}][^,{}]*|)\s*/y

// A node as one mention writes it: shape and lines only if the mention gives them; data if it has an @{…}.
type Mention = { id: string; end: number; shape?: Shape; lines?: string[]; data?: true }
// A node as the statements so far declare it; bare while no mention has given it a shape, a label or an @{…}.
type Decl = { id: string; shape: Shape; lines: string[]; bare: boolean }
// A link as one statement writes it: what its edges draw, its id@ if it has one, and how far it reads.
type Link = Ends & { id?: string; end: number; label: string | null }
// An open subgraph: its cluster, and each id its block mentions, in order: its statements' nodes and the subgraphs
// closed in it.
type Block = { cluster: GCluster; ids: string[] }
// What the statements so far declare: nodes by id, in first-mention order; edges in source order; clusters in the order
// their subgraphs open; the subgraphs still open, innermost last; the cluster that took each id a closed subgraph's
// block mentions; the line of an accDescr { whose } has not come, else null; what ends the statement being read: ';'
// right after its text, else a line break (misread's rest); whether a space comes before that; and the ids style
// statements name.
type State = {
  nodes: Map<string, Decl>
  edges: GEdge[]
  clusters: GCluster[]
  open: Block[]
  parent: Map<string, string>
  descr: number | null
  tail: string
  spaced: boolean
  styled: Set<string>
}

// The graph src declares, or why it cannot be drawn: 'header' (not flowchart or graph, alone or with a direction),
// 'syntax:<n>' (a statement on source line n not read whole), 'unclosed-subgraph', 'id-collision' (an edge id that a
// node, a cluster or an earlier edge also has), 'invisible-label' (a label on a ~~~ link), or a label's
// 'markdown-string' (an @{ label } in backquotes), 'markdown', 'entity', 'html' or 'unsupported-char U+XXXX'.
export function parseFlowchart(src: Source): Graph | Fail {
  const head = HEADER.exec(src.header)
  // A header HEADER does not match, such as a bad direction (`flowchart XY`), fails 'header'.
  if (!head) {
    return fail('header')
  }

  const dir = (head[3] === undefined || head[3] === 'TD' ? 'TB' : head[3]) as Dir
  const st: State = {
    nodes: new Map(),
    edges: [],
    clusters: [],
    open: [],
    parent: new Map(),
    descr: null,
    tail: '\n',
    spaced: false,
    styled: new Set(),
  }
  for (const { n, text } of joinData(src.lines)) {
    const f = line(text, st, n)
    // A step that fails 'syntax' fails with its statement's source line.
    if (f) {
      return f.reason === 'syntax' ? fail(`syntax:${n}`) : f
    }
  }
  // An accDescr { with no } fails with its line.
  if (st.descr !== null) {
    return fail(`syntax:${st.descr}`)
  }

  if (st.open.length > 0) {
    return fail('unclosed-subgraph')
  }

  // Mermaid adds a node for a style's id that nothing else declares, where class, click and linkStyle add none. It is a
  // slip in the source, such as a subgraph styled by its title, so it is not drawn as one.
  if ([...st.styled].some((id) => !st.nodes.has(id) && !st.clusters.some((c) => c.id === id))) {
    return fail('style')
  }

  const g = graph(dir, src.title, st)
  // Mermaid names a subgraph titled with several words subGraph0, subGraph1 and so on, as each closes, and a node of
  // that name is the subgraph.
  if (
    g.clusters.some((c) => c.id.startsWith(UNNAMED)) &&
    [...g.nodes, ...g.clusters].some((x) => /^subGraph\d+$/.test(x.id))
  ) {
    return fail('id-collision')
  }

  // An edge id that a node, a cluster or an earlier edge has would give two drawn things one owner, whichever came
  // first.
  const ids = new Set([...g.nodes, ...g.clusters].map((x) => x.id))
  for (const e of g.edges) {
    if (ids.has(e.id)) {
      return fail('id-collision')
    }

    ids.add(e.id)
  }

  return g
}

// Reads source line n, text, into st: null, or why it fails. In an open accDescr {…} block, the line is text up to its
// first }, after which it reads on. As Mermaid's lexer reads them, an accTitle: or accDescr: statement runs to the
// line's end and accDescr { opens a block, wherever a statement starts; and elsewhere, a line where it finds `direction
// X` is only that statement: there, it sets the innermost open subgraph's direction, TD as TB. Where a block closes,
// the rest of the line reads as a line of its own. One pass, left to right, from p: no recursion, so a line of many
// blocks cannot overflow the stack, and time linear in the line's length.
function line(text: string, st: State, n: number): Fail | null {
  const t = text.trim()
  // The start of the line's last direction X: the rest of the line from p has one iff lastDir >= p. No match of DIR_IN
  // can overlap another, so matchAll finds every start.
  let lastDir = -1
  for (const m of t.matchAll(DIR_IN)) {
    lastDir = m.index!
  }
  // fresh: p starts the line, or the rest of it after a block closed, where a direction X makes the rest one statement.
  let p = 0
  let fresh = true
  for (;;) {
    if (st.descr !== null) {
      const brace = t.indexOf('}', p)
      if (brace < 0) {
        return null
      }

      st.descr = null
      p = skipSpace(t, brace + 1)
      fresh = true
      continue
    }

    if (p >= t.length) {
      return null
    }

    if (fresh && matchAt(ACC_LINE, t, p) < 0 && matchAt(ACC_BLOCK, t, p) < 0 && lastDir >= p) {
      const d = DIR_LINE.exec(t.slice(p))?.[1]
      const b = st.open.at(-1)
      if (d === undefined || !b) {
        return fail('syntax')
      }

      b.cluster.dir = (d === 'TD' ? 'TB' : d) as Dir
      return null
    }

    fresh = false
    // The run from p: an accTitle: or accDescr: statement ends the line; an accDescr { opens a block, read from p on.
    const q = skipSpace(t, p)
    // An empty one is a parse difference: Mermaid's lexer reads the next line as its text, so it fails.
    const acc = matchAt(ACC_LINE, t, q)
    if (acc >= 0) {
      return t.slice(acc).trim() ? null : fail('syntax')
    }

    const open = matchAt(ACC_BLOCK, t, q)
    if (open >= 0) {
      st.descr = n
      p = skipSpace(t, open)
      continue
    }

    const end = runEnd(t, p)
    const s = t.slice(p, end).trim()
    st.spaced = /\s$/.test(end < t.length ? t.slice(p, end) : text)
    st.tail = t[end] === ';' && !st.spaced ? ';' : '\n'
    const f = s ? stmt(s, st) : null
    if (f) {
      return f
    }

    p = end + 1
  }
}

// Reads one statement into st: a styling directive or an id@{…} of a known edge, which draw nothing; `end`; a subgraph
// header; or nodes and links read whole. null, or why it fails.
function stmt(s: string, st: State): Fail | null {
  // Mermaid's lexer has no token for an encoded #…; code outside "…" in a directive: style A fill:#f9f;stroke:#333;
  // fails.
  if (DIRECTIVE.test(s)) {
    if (/#\w+;/.test(s.replace(/"[^"]*"/g, '')) || directiveMisread(s, st.tail) || directiveBad(s, st)) {
      return fail('syntax')
    }

    const styled = /^style\s+(\S+)/.exec(s)?.[1]
    if (styled !== undefined) {
      st.styled.add(styled)
    }

    return null
  }

  if (edgeData(s, st)) {
    return null
  }

  if (s === 'end') {
    return closeSubgraph(st)
  }
  // Mermaid's lexer reads subgraph as a keyword even where a longer word starts with it.
  if (s.startsWith('subgraph')) {
    return openSubgraph(s, st)
  }

  const end = statement(s, st)
  if (isFail(end)) {
    return end
  }

  return end < s.length ? fail('syntax') : null
}

// Whether a styling directive names an id that is no plain name (style --> B), or one the lexer would not read as that
// id: style's or click's id, classDef's or class's comma-separated ids, and class's class name. Each is read with what
// follows it; a list's , and the line's end count.
function directiveMisread(s: string, tail: string): boolean {
  const m = /^(style|classDef|class|click)\s+(\S+)(.*)$/s.exec(s)
  if (!m) {
    return false
  }

  const [, kw, list = '', after = ''] = m
  const names = kw === 'style' || kw === 'click' ? [list] : list.split(',')
  const cls = kw === 'class' ? /^\s+(\S+)/.exec(after)?.[1] : undefined
  // class takes its ids and one name, and nothing after.
  if (kw === 'class' && !/^\s+\S+\s*$/.test(after)) {
    return true
  }

  const read = (id: string, rest: string) => ID.exec(id)?.[0] !== id || misread(id, rest, 'node')
  return (
    names.some((n, k) => read(n, (k < names.length - 1 ? ',' : '') + after + tail)) ||
    (cls !== undefined && read(cls, after.trimStart().slice(cls.length) + tail))
  )
}

// A styling statement whole, as Mermaid's lexer and grammar read it. RUN is one style: characters of its style tokens,
// with commas between styles, so `4, 2` is two of them; the first is not blank. A - is one only where no link starts:
// before anything but -, > or a dot. NAMED is a curve's or a callback's name, whose tokens take commas too. linkStyle
// needs edge numbers with no space between, or default. click takes any space before its id but one character after it,
// and one after href. class is read by directiveMisread.
const RUN = String.raw`(?:[\w!#$%'+\x60?\\/:\s]|\.(?!\.*-)|-(?![->.]))+`
const STYLES = String.raw`(?!\s*,)${RUN}(?:,${RUN})*`
const NAMED = String.raw`(?:[\w!#$%&'*+\x60?\\/:,]|\.(?!\.*-)|-(?![->.]))+`
const TIP = String.raw`(?:\s+"(?!\x60)[^"]+")?`
const LINK = String.raw`(?:href\s)?"(?!\x60)[^"]+"${TIP}(?:\s+_(?:self|blank|parent|top))?`
const CALLBACK = String.raw`call\s+[^(\s][^(]*\([^)]*\)${TIP}|(${NAMED})${TIP}`
const STYLE_FORM = new RegExp(String.raw`^(?:style|classDef)\s+\S+\s(${STYLES})$`)
const LINK_FORM = new RegExp(
  String.raw`^linkStyle\s+(default|(?:0|[1-9]\d*)(?:,(?:0|[1-9]\d*))*)\s` +
    String.raw`(?:\s*interpolate\s+(${NAMED})(?:\s(${STYLES}))?|(${STYLES}))$`,
)
const CLICK_FORM = new RegExp(String.raw`^click\s+\S+\s(?:${LINK}|${CALLBACK})$`)
// A word the lexer reads as a keyword where a token starts: after a space, a colon or a comma, and any digits, # & or *
// there, each a token of its own. None can be part of a style or a name, but a name may be v.
const WORDS =
  'default|linkStyle|interpolate|classDef|class|graph|flowchart|flowchart-elk|swimlane-beta|subgraph|end' +
  '|_self|_blank|_parent|_top'
const keywordIn = (words: string) =>
  new RegExp(String.raw`(?:^|[\s:,])[\d#&*]*(?:(?:${words})\b|(?:call|href|click)(?!\S))`)
const STYLE_KEYWORD = keywordIn(`${WORDS}|v`)
const NAME_KEYWORD = keywordIn(`${WORDS}|style`)

// Whether a styling statement is in none of those forms, or is a linkStyle for an edge no statement before it has
// declared, on which Mermaid throws. A statement that ends with a link, a callback or a curve takes no space after it.
function directiveBad(s: string, st: State): boolean {
  if (/^class\s/.test(s)) {
    return false
  }

  const click = CLICK_FORM.exec(s)
  if (click) {
    return st.spaced || NAME_KEYWORD.test(click[1] ?? '')
  }

  const link = LINK_FORM.exec(s)
  if (!link) {
    const styles = STYLE_FORM.exec(s)?.[1]
    return styles === undefined || STYLE_KEYWORD.test(styles)
  }

  const [, list = '', curve = '', after, alone] = link
  const styles = after ?? alone
  return (
    NAME_KEYWORD.test(curve) ||
    (styles === undefined ? st.spaced : STYLE_KEYWORD.test(styles)) ||
    (list !== 'default' && list.split(',').some((k) => Number(k) >= st.edges.length))
  )
}

// Whether s is only id@{…}, its body read whole, for an id an edge already has. Mermaid then sets that edge's animation
// or curve, which this renderer does not draw, and adds no node. At a statement's start Mermaid lexes the id as a
// node's, so an id it misreads there is left to the node path, which fails it, though `A 1style@--> B` declared the
// edge.
function edgeData(s: string, st: State): boolean {
  const id = ID.exec(s)?.[0]
  return (
    id !== undefined &&
    st.edges.some((e) => e.id === id) &&
    s.startsWith('@{', id.length) &&
    data(s, id.length + 2)?.end === s.length &&
    !misread(id, s.slice(id.length) + st.tail, 'node')
  )
}

// Opens the subgraph header s declares: `subgraph id`, `subgraph id [title]` (title "…" or not), `subgraph "title"`,
// whose title is also its id, or `subgraph several words`, a title whose subgraph has no id the source can name. null,
// or why it fails: 'syntax' for any other form, a blank title, or an id that a subgraph or a node with a shape, a label
// or an @{…} already has; or the title's label Fail.
function openSubgraph(s: string, st: State): Fail | null {
  const m = SUBGRAPH.exec(s)
  if (!m) {
    return fail('syntax')
  }

  // As for a node's label, an @ in the first word of the id or the [title] makes it an edge's id.
  const header = s.replace(/^subgraph +/, '') + st.tail
  const [, words, name, rest = '', quoted] = m
  if (matchAt(LINK_ID, header, 0) >= 0 || (rest && matchAt(LINK_ID, rest + st.tail, 0) >= 0)) {
    return fail('syntax')
  }

  if (words !== undefined) {
    const after = (i: number) => words.slice(i) + st.tail
    const starts = [...words.matchAll(/[^ ]+/g)]
    if (starts.some((w) => misread(w[0], after(w.index + w[0].length), 'subgraph'))) {
      return fail('syntax')
    }
  }

  if (
    name !== undefined &&
    misread(name, s.slice('subgraph '.length).trimStart().slice(name.length) + st.tail, 'subgraph')
  ) {
    return fail('syntax')
  }

  const c = rest.startsWith('[') ? closer(rest, 1, [']']) : null
  if (rest && (c?.at !== rest.length - 1 || SHAPED_TITLE.test(rest))) {
    return fail('syntax')
  }

  let raw: string
  if (name === undefined) {
    raw = words ?? quoted!
  } else {
    raw = c ? rest.slice(1, c.at) : name
  }

  // Mermaid keeps any other backquote in the id or title (subgraph "A`" is id A`), so only "`…`" around it all is read.
  if (raw.includes('`') && !/^"`[^`"]+`"$/.test(raw)) {
    return fail('syntax')
  }

  const title = label(raw, 'none')
  if (isFail(title)) {
    return title
  }
  // Mermaid's id for `subgraph "…"` is the string's text, trimmed: a "`…`" loses its backquotes too. Several words get
  // an id no source text can spell, with a line break in it.
  const id = name ?? quoted?.replace(/^"`?|`?"$/g, '').trim() ?? UNNAMED + st.clusters.length
  const d = st.nodes.get(id)
  if (!title.trim() || st.clusters.some((k) => k.id === id) || (d && !d.bare)) {
    return fail('syntax')
  }

  const cluster: GCluster = { id, title, dir: null, nodes: [], clusters: [] }
  st.clusters.push(cluster)
  st.open.push({ cluster, ids: [] })
  return null
}

// Closes the innermost open subgraph. As in Mermaid's flowDb, it takes each id its block mentions that no subgraph
// closed before it took, but its own; and its id joins the block it closed in. null, or 'syntax' for an `end` with
// nothing open, or a cluster it would take that holds it.
function closeSubgraph(st: State): Fail | null {
  const b = st.open.pop()
  if (!b) {
    return fail('syntax')
  }

  const id = b.cluster.id
  for (const m of b.ids) {
    if (m === id || st.parent.has(m)) {
      continue
    }

    for (let p: string | undefined = id; p !== undefined; p = st.parent.get(p)) {
      if (p === m) {
        return fail('syntax')
      }
    }

    st.parent.set(m, id)
  }

  st.open.at(-1)?.ids.push(id)
  return null
}

// The graph st declares. Each id a cluster took is a member cluster if a subgraph has it, else a member node. A node
// whose id a cluster has is that cluster, as an edge end, and no node; order counts the nodes that remain.
function graph(dir: Dir, title: string | null, st: State): Graph {
  const ids = new Set(st.clusters.map((c) => c.id))
  for (const [m, p] of st.parent) {
    const c = st.clusters.find((k) => k.id === p)!
    if (ids.has(m)) {
      c.clusters.push(m)
    } else {
      c.nodes.push(m)
    }
  }

  const nodes = [...st.nodes.values()].filter((d) => !ids.has(d.id)).map(node)
  return { dir, title, nodes, edges: st.edges, clusters: st.clusters }
}

// The end of the run that starts at i in line: the index of the ; that closes it, or the line's length. A "…" is one
// span, and so is a #…; code, and an @{…} whose body reads whole, quotes and all; a " with no partner runs to the end
// of the line. Only " quotes outside @{…}: A[it's] is an apostrophe.
function runEnd(line: string, i: number): number {
  for (; i < line.length; i++) {
    if (line[i] === '"') {
      const close = line.indexOf('"', i + 1)
      if (close < 0) {
        return line.length
      }

      i = close
    } else if (line.startsWith('@{', i)) {
      const d = data(line, i + 2)
      if (d) {
        i = d.end - 1
      }
    } else if (line[i] === '#') {
      CODE_AT.lastIndex = i
      if (CODE_AT.test(line)) {
        i = CODE_AT.lastIndex - 1
      }
    } else if (line[i] === ';') {
      return i
    }
  }

  return line.length
}

// The index just past sticky re's match at i in text, or -1 when it does not match there.
function matchAt(re: RegExp, text: string, i: number): number {
  re.lastIndex = i
  return re.test(text) ? re.lastIndex : -1
}

// The first index from i in text that is not a space, or text's length.
function skipSpace(text: string, i: number): number {
  while (i < text.length && SPACE.test(text[i]!)) {
    i++
  }

  return i
}

// A character in an @{…} body that YAML reads as no plain text or no separator: a control other than tab, or a space
// other than U+0020, such as NBSP. JS's \s takes those spaces where YAML does not, and js-yaml rejects most controls. A
// BOM (U+FEFF) is one too; other format characters fail as the label check reports them.
const DATA_ODD = /(?!\t)[\p{Cc}\p{Zl}\p{Zp}]|(?! )\p{Zs}/u

// The pairs of the @{…} body that starts at i, in source order, and the index just past its }. null unless the body
// reads whole: pairs split by commas, one trailing comma at most, spaces, then }; each key once; each value one
// yamlValue reads; and no DATA_ODD character.
function data(text: string, i: number): { pairs: [key: string, value: string][]; end: number } | null {
  const start = i
  const pairs: [string, string][] = []
  for (;;) {
    PAIR.lastIndex = i
    const m = PAIR.exec(text)
    if (!m) {
      break
    }

    const [, key = '', value = ''] = m
    // A key must be one YAML reads as a string (no bool, null or number), each once; and every value one yamlValue
    // reads.
    if (
      !/^[A-Za-z_][\w-]*$/.test(key) ||
      /^(?:true|false|null)$/i.test(key) ||
      pairs.some(([k]) => k === key) ||
      !yamlValue(value)
    ) {
      return null
    }

    pairs.push([key, value])
    i = PAIR.lastIndex
    if (text[i] !== ',') {
      break
    }

    i++
  }

  i += /^\s*/.exec(text.slice(i))![0].length
  if (text[i] !== '}') {
    return null
  }
  // Checked up to the } the pairs end at, not the first }: a "}" value must not hide what follows it.
  const body = text.slice(start, i)
  return DATA_ODD.test(body) || body.includes(String.fromCharCode(0xfeff)) ? null : { pairs, end: i + 1 }
}

// Reads one statement into st and returns how far it read; the caller fails on any text left. A statement is G0 L1 G1
// L2 G2 …: each G one node or several joined by &, and each link joins every node of the group before it to every node
// of the group after it.
function statement(text: string, st: State): number | Fail {
  let g = group(text, 0, st)
  if (g === null) {
    return 0
  }

  if (isFail(g)) {
    return g
  }

  for (;;) {
    const l = link(text, g.end)
    if (l === null) {
      return g.end
    }

    if (isFail(l)) {
      return l
    }

    const next = group(text, l.end, st)
    if (next === null) {
      return g.end
    }

    if (isFail(next)) {
      return next
    }

    connect(st, g.ids, next.ids, l)
    g = next
  }
}

// The nodes at `at`, one or several joined by " & ", each declared into st: their ids, and how far they read. null if
// no node starts there or after an &; a label's Fail if one fails.
function group(text: string, at: number, st: State): { ids: string[]; end: number } | Fail | null {
  const ids: string[] = []
  for (;;) {
    const m = mention(text, at, st.tail)
    if (m === null || isFail(m)) {
      return m
    }

    const f = declare(st, m)
    if (f) {
      return f
    }

    ids.push(m.id)
    st.open.at(-1)?.ids.push(m.id)
    AMP.lastIndex = m.end
    if (!AMP.test(text)) {
      return { ids, end: m.end }
    }

    at = AMP.lastIndex
  }
}

// The link at `at`, as links.ts reads it: null if none Mermaid reads starts there. Its label's Fail if that fails, and
// 'invisible-label' for a label on ~~~, as how Mermaid draws one is unknown.
function link(text: string, at: number): Link | Fail | null {
  const l = readLink(text, at)
  if (!l) {
    return null
  }

  // A |label| starts a token, which an @ in its first word makes an edge id.
  if (l.pipe && /^[^\s"]*@(?:[^{"]|$)/.test(l.raw!)) {
    return fail('syntax')
  }

  const label = l.raw === undefined ? null : edgeLabel(l.raw, l.pipe === true)
  if (isFail(label)) {
    return label
  }

  if (l.style === 'invisible' && label !== null) {
    return fail('invisible-label')
  }

  return { ...l, label }
}

// Adds an edge for each pair of from × to, in source order. As Mermaid gives ids, the link's id@ names the edge from
// the last of from to the first of to; any other edge is L_<from>_<to>_<n>, n 0 for the pair's first edge, then its
// count so far plus 1. An id@ is never renamed: where Mermaid renames one that an edge already has, parseFlowchart
// fails it as id-collision.
function connect(st: State, from: string[], to: string[], l: Link): void {
  for (const f of from) {
    for (const t of to) {
      const pair = st.edges.filter((e) => e.from === f && e.to === t).length
      const id =
        l.id !== undefined && f === from.at(-1) && t === to[0] ? l.id : `L_${f}_${t}_${pair === 0 ? 0 : pair + 1}`
      st.edges.push({
        id,
        from: f,
        to: t,
        style: l.style,
        tail: l.tail,
        head: l.head,
        label: l.label,
        minlen: l.minlen,
        order: st.edges.length,
      })
    }
  }
}

// A node at `at`: its id, then at most one bracket shape or @{…}; a :::name class may follow the id or its shape. null
// if no id starts there, or its opener has no closer.
function mention(text: string, at: number, tail: string): Mention | Fail | null {
  const id = ID.exec(text.slice(at))?.[0]
  if (id === undefined) {
    return null
  }
  // An id the lexer would read as a keyword, or not at all, is not this id (ids.ts).
  if (misread(id, text.slice(at + id.length) + tail, 'node') || matchAt(LINK_ID, text + tail, at) >= 0) {
    return fail('syntax')
  }

  at += id.length
  if (text.startsWith('@{', at)) {
    const d = data(text, at + 2)
    if (!d) {
      return null
    }

    const m: Mention = { id, end: d.end, data: true }
    const v = new Map(d.pairs.map(([k, raw]) => [k, yamlValue(raw)!]))
    // icon and img make Mermaid draw another shape; a shape it does not know, or a typed label or labelType, it rejects
    // or reads otherwise (flowDb addVertex).
    if (v.has('icon') || v.has('img')) {
      return fail('syntax')
    }

    const shape = v.get('shape')
    const lbl = v.get('label')
    const type = v.get('labelType')
    if (shape) {
      const s = shape.kind === 'string' ? ALIASES.get(shape.text) : undefined
      if (!s) {
        return fail('syntax')
      }

      m.shape = s
    }

    if (lbl) {
      if (lbl.kind !== 'string' || (type && type.kind !== 'string')) {
        return fail('syntax')
      }
      // labelType text or string makes an HTML label; any other, or none, Markdown (sanitizeNodeLabelType).
      const mode = type?.kind === 'string' && (type.text === 'text' || type.text === 'string') ? 'html' : 'markdown'
      const t = lbl.text.startsWith('`') ? fail('markdown-string') : checked(lbl.text.trim(), 'any', mode)
      const ls = isFail(t) ? t : splitLabel(t)
      if (isFail(ls)) {
        return ls
      }

      m.lines = ls
    }

    return m
  }

  const open = BRACKETS.find(([o]) => text.startsWith(o, at))?.[0]
  if (open === undefined) {
    const e = classEnd(text, at, tail)
    return e < 0 ? fail('syntax') : { id, end: e }
  }

  const pairs = BRACKETS.filter(([o]) => o === open)
  const c = closer(
    text,
    at + open.length,
    pairs.map(([, close]) => close),
  )
  if (!c) {
    return null
  }

  // Mermaid's lexer reads a ( before a - as an ellipse's opener, (-.
  if (/^\(\(?-/.test(text.slice(at, c.at)) && open.length < 3) {
    return fail('syntax')
  }

  const t = label(text.slice(at + open.length, c.at))
  const ls = isFail(t) ? t : splitLabel(t)
  if (isFail(ls)) {
    return ls
  }

  const e = classEnd(text, c.at + c.close.length, tail)
  if (e < 0) {
    return fail('syntax')
  }

  return { id, end: e, shape: pairs.find(([, close]) => close === c.close)![2], lines: ls }
}

// The index past a :::name class at i, else i; -1 if the lexer would not read its name as a name.
function classEnd(text: string, i: number, tail: string): number {
  CLASS.lastIndex = i
  const m = CLASS.exec(text)
  if (!m) {
    return i
  }
  // Its name is read as an id is: A:::style or A:::end.x is a keyword.
  return misread(m[0].slice(3), text.slice(CLASS.lastIndex) + tail, 'node') ? -1 : CLASS.lastIndex
}

// The first of closes at or after i, outside "…": where it starts and which it is.
function closer(text: string, i: number, closes: readonly string[]): { at: number; close: string } | null {
  for (let quoted = false; i < text.length; i++) {
    if (text[i] === '"') {
      quoted = !quoted
    } else if (!quoted) {
      const close = closes.find((c) => text.startsWith(c, i))
      if (close !== undefined) {
        return { at: i, close }
      }
    }
  }

  return null
}

// A bracket or edge label's text, or a subgraph title, as Mermaid 12.2.0 lexes it: one non-empty "…" or "`…`" first, if
// any, then text with no ", the two joined and trimmed ("…" keeps punctuation): ["a" b] is a b. Any other " (a space or
// text before the string, a second string, an empty one, a ` or " inside "`…`") and an empty label are a parse error,
// so fail 'syntax'. A "`…`" makes the label Markdown (labelType markdown), checked in that mode: emphasis draws as
// styled says. Its <br> stay: a node splits them into lines, and an edge label keeps them for layout to split with
// labelLines. br is checked's. token: the text after the string is Mermaid's text token (a node, |…| or subgraph
// label), which stops at ( ) [ ] { }
// | and cannot start with ~~~; a text form's edge text (token false) takes any of them.
function label(raw: string, br: Br = 'any', token = true, edge = false): string | Fail {
  const md = raw.startsWith('"`')
  const m = (md ? /^"`([^`"]+)`"([^"]*)$/ : /^(?:"([^"]+)")?([^"]*)$/).exec(raw)
  if (!m || !raw || (token && (/[[\](){}|]/.test(m[2]!) || /^\s*~~~/.test(m[2]!)))) {
    return fail('syntax')
  }

  return checked(((m[1] ?? '') + m[2]).trim(), br, md ? 'markdown' : 'html', edge)
}

// An edge label as label reads it (edge: Mermaid makes each <br> a newline before marked, styled's breaks), but null if
// it is blank: a blank label would draw no cells. A blank line in it fails, as splitLabel says, so one of only <br/>
// fails too.
function edgeLabel(raw: string, token: boolean): string | null | Fail {
  const t = label(raw, 'any', token, true)
  if (isFail(t)) {
    return t
  }

  const ls = splitLabel(t)
  if (isFail(ls)) {
    return ls
  }

  return t.trim() ? t : null
}

// A label's lines, split at each <br>. A blank line among two or more, from consecutive <br/> or one leading or
// trailing the trimmed label, fails label-blank-line: a node would draw a box row with no text, and the router cannot
// place an inline edge label whose middle line is empty. One blank line is a label blank as a whole, which a node or
// edge allows.
function splitLabel(t: string): string[] | Fail {
  const ls = labelLines(t)
  return ls.length > 1 && ls.some((l) => !l.trim()) ? fail('label-blank-line') : ls
}

// Label text as Mermaid shows it, if it can be drawn: its #…; codes decoded, as decoded says; text Mermaid's HTML label
// shows otherwise fails as drawable says ('entity' or 'html'), and so does an unsupported character. br: 'any' where
// the drawing splits each <br>; 'none' for a subgraph title, which draws on one line. mode: 'markdown' for an @{ label
// }, which Mermaid's flowDb gives labelType markdown: its bold and italic draw as styled says. edge: an edge label,
// styled's breaks. In an HTML label where <br> splits, a literal \n is a <br />: Mermaid's nonMarkdownToHTML replaces
// it before decodeEntities, and draws the same SVG as for <br />. Elsewhere it falls back newline.
function checked(text: string, br: Br = 'any', mode: 'html' | 'markdown' = 'html', edge = false): string | Fail {
  if (mode === 'markdown') {
    return styled(text, br, { decode: true, breaks: edge })
  }

  const t = decoded(br === 'any' ? text.replaceAll('\\n', '<br />') : text, mode, br)
  if (isFail(t)) {
    return t
  }

  const bad = unsupported(t)
  if (bad) {
    return fail(`unsupported-char ${bad}`)
  }

  return t
}

// Declares m's node at its first mention; a later mention's shape or label replaces the one before. null, or 'syntax'
// for a mention with a shape, a label or an @{…} of an id a subgraph has.
function declare(st: State, m: Mention): Fail | null {
  const bare = !m.shape && !m.lines && !m.data
  if (!bare && st.clusters.some((c) => c.id === m.id)) {
    return fail('syntax')
  }

  const d: Decl = st.nodes.get(m.id) ?? { id: m.id, shape: 'rect', lines: [m.id], bare: true }
  if (m.shape) {
    d.shape = m.shape
  }

  if (m.lines) {
    d.lines = m.lines
  }

  d.bare &&= bare
  st.nodes.set(m.id, d)
  return null
}

// A declared node in the graph model, order its index: a diamond is a decision, and each label line a centered row.
function node(d: Decl, order: number): GNode {
  const role = d.shape === 'diamond' ? 'decision' : 'node'
  return {
    id: d.id,
    shape: d.shape,
    role,
    rows: d.lines.map((text): NodeRow => ({ text, role, align: 'center' })),
    order,
  }
}
