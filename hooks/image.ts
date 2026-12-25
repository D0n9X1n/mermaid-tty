// Pictures of Mermaid's own rendering, for a terminal that shows pixels: mermaid-cli (mmdc, if it is on PATH) draws a
// fence to a PNG in the background, and the next draw of the reply uses it. A draw never waits on mmdc: a miss answers
// undefined (the text drawing stands) and queues one render, at most one running at a time. Safety, in layers: a source
// goes to mmdc only when hooks/safe.ts (layer B) finds no way in it to style, configure, fetch or load anything and
// core parses it; Chromium under mmdc runs with no network, loopback included (puppeteerConfig); mmdc's Mermaid config
// holds only securityLevel strict and the look's theme and #rrggbb colors; and the authority, layer A (hooks/svg.ts),
// checks the SVG mmdc draws for the source before a second run makes the PNG. Termination: each source, look and width
// is rendered at most once per store, so a picture the bounded cache drops stays text rather than rendering again, and
// a batch of renders redraws once. No JSX and no Node, so node --test can import it and the engine can load it.
import { parseFail } from '../core/render.ts'
import type { Images } from './mode.ts'
import { mmdcTheme, pictureTheme, type Look } from './picture-theme.ts'
import { showsPixels } from './pixels.ts'
import { unsafeReason } from './safe.ts'
import { svgUnsafe } from './svg.ts'

export type Picture = { png: string; columns: number; rows: number }
export type { Look }
export type Limits = { entries: number; bytes: number; tried: number }
export type Pictures = {
  limits: Limits
  cache: Map<string, Picture>
  bytes: number
  tried: Set<string>
  inflight: Set<string>
  // The temp dirs a render made and has not yet removed, so the session's end can remove them.
  dirs: Set<string>
  // Named into every temp dir this store makes, mermaid-tty.<token>.XXXXXX, so the session's end can sweep one it was
  // still making.
  token: string
  // Temp dirs being made right now: the session's end waits for them before it sweeps.
  making: Set<Promise<unknown>>
  // Set when the session ends: no render starts after, and one that finds it set on its new dir removes the dir.
  closed: boolean
  tail: Promise<void>
  // Set when a render of the batch now running made a picture, or when a request was turned away for a full queue:
  // either way the replies are drawn again once the queue is empty.
  fresh: boolean
  missed: boolean
  pixels?: Promise<boolean>
  mmdc?: Promise<number | string>
  noMmdc?: boolean
  idle(): Promise<void>
}

const QUEUE = 8 // renders waiting or running; a request past that is asked again later
const CSS = 8
const SCALE = 2
const PX = CSS * SCALE // CSS px per column, drawn at 2x: 16 PNG px a column
// mmdc's page is 12 CSS px a column, wider than the 8 shown, and Mermaid shrinks a diagram wider than its page to fit:
// so a picture inside 90% of the page (its margins take the rest) is drawn at its own size and scaled down by at most
// 2/3; a wider one was shrunk, perhaps past reading, and the text drawing stands.
const PAGE = 12
const FULL = 0.9
// The densities a picture is shown at, in PNG px a column. full: its natural size, rounded to the nearest column as it
// always was, so a picture a column or so wide may round a little denser. compact: the densest the plugin reads
// clearly, about three quarters of full. A picture wider than COMPACT a column in the room it has, never more than an
// Image's 255 columns, is too wide to read, and compact rounds up, so no compact picture is ever denser than COMPACT.
export const FULL_SIZE = PX
export const COMPACT = PAGE * SCALE * FULL
const MAX_PNG = 2 * 1024 * 1024 // what an Image's { png } takes, decoded
const MAX_SVG = 4 * 1024 * 1024 // what $.fs.read reads
const MAX_SOURCE = 50000 // Mermaid's maxTextSize: past it, mmdc draws an error picture and exits 0
const MMDC_MS = 30000
const SHORT_MS = 5000
const PROBE_MS = 10000

// Chromium's launch flags under mmdc: every request goes to a proxy at the discard port, loopback included (Chromium
// bypasses the proxy for loopback unless told <-loopback>), no host name resolves, and nothing is prefetched or sent in
// the background; WebRTC sends no UDP outside the proxy. The page is 12 CSS px a column: mmdc 12 sizes its page by
// defaultViewport, mmdc 11 by -w.
export const puppeteerConfig = (columns: number) => ({
  args: [
    '--proxy-server=127.0.0.1:9',
    '--proxy-bypass-list=<-loopback>',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--dns-prefetch-disable',
    '--disable-background-networking',
    '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  ],
  defaultViewport: { width: columns * PAGE, height: 600 },
})

// The Mermaid config mmdc gets with -c: securityLevel strict, the look's theme and its colors, and the journey colors
// Mermaid takes from diagram config (hooks/picture-theme.ts); nothing else.
export const mermaidConfig = (look: Look) => pictureTheme(look).config

// The arguments that differ by mmdc's major version: before 12, -w sizes the page; from 12, an SVG gets
// --no-font-embed, and a PNG nothing more.
function versionArgs(o: { format: 'svg' | 'png'; columns: number; major: number }): string[] {
  if (o.major < 12) {
    return ['-w', String(o.columns * PAGE)]
  }

  return o.format === 'svg' ? ['--no-font-embed'] : []
}

// mmdc's argv for one run: an SVG or the PNG of the source on stdin, on the same page, config and look. mmdc before 12
// takes -w; 12 removed it and sizes its page by the puppeteer config's defaultViewport, and embeds fonts in an SVG as
// data: URLs unless told --no-font-embed.
export function mmdcArgs(o: {
  out: string
  format: 'svg' | 'png'
  look: Look
  config: string
  puppeteer: string
  columns: number
  major: number
}): string[] {
  return [
    'mmdc',
    '-i',
    '-',
    '-o',
    o.out,
    '-e',
    o.format,
    '-b',
    pictureTheme(o.look).background,
    '-t',
    mmdcTheme(o.look),
    '-c',
    o.config,
    '-p',
    o.puppeteer,
    ...(o.format === 'png' ? ['-s', String(SCALE)] : []),
    '-q',
    ...versionArgs(o),
  ]
}

// A store's token: eight letters and digits, as a temp dir's name allows.
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const newToken = () => Array.from({ length: 8 }, () => ALNUM[Math.floor(Math.random() * ALNUM.length)]).join('')

// A store of pictures: at most `entries` kept and `bytes` of base64 PNG, and at most `tried` keys ever rendered. idle()
// resolves once no render is queued.
export function createPictures(limits: Partial<Limits> = {}): Pictures {
  const s: Pictures = {
    limits: { entries: 256, bytes: 32 * 1024 * 1024, tried: 4096, ...limits },
    cache: new Map(),
    bytes: 0,
    tried: new Set(),
    inflight: new Set(),
    dirs: new Set(),
    token: newToken(),
    making: new Set(),
    closed: false,
    tail: Promise.resolve(),
    fresh: false,
    missed: false,
    idle: async () => {
      let t: Promise<void>
      do {
        t = s.tail
        await t
      } while (t !== s.tail)
    },
  }
  return s
}

// The look a picture is drawn in, or null for none: images off or mono means none; under images auto the terminal must
// show pixels (told once per store), while images on takes that on the person's word. A curated palette paints its own
// background, so it is its own look; default draws on a transparent background, so Claude Code's theme must say dark or
// light, since a guess could draw dark lines on a dark terminal.
export async function pictureLook($: any, s: Pictures, theme: string, images: Images = 'auto'): Promise<Look | null> {
  if (images === 'off' || theme === 'mono') {
    return null
  }

  if (images === 'auto') {
    s.pixels ??= showsPixels($)
    if (!(await s.pixels)) {
      return null
    }
  }

  if (theme === 'nord' || theme === 'dracula' || theme === 'gruvbox' || theme === 'solarized') {
    return theme
  }

  try {
    const v = (await $.config.list()).find((r: any) => r.key === 'theme')?.value
    if (typeof v !== 'string') {
      return null
    }

    if (v.startsWith('dark')) {
      return 'default-dark'
    }

    return v.startsWith('light') ? 'default-light' : null
  } catch {
    return null
  }
}

// The cached picture of body in look at columns, or undefined. On a miss, a key not yet tried is queued for one render
// unless the queue is full (then a later draw asks again): only a source within Mermaid's size limit that the safety
// gate passes (`image: unsafe source (<rule>)` is logged once when it does not) and core parses, while mmdc answers. A
// failure logs `image: <why>`; a finished batch redraws ui.render once when it made a picture or turned a request away.
export function pictureFor(
  $: any,
  s: Pictures,
  body: string,
  look: Look,
  columns: number,
  log: (reason: string) => void,
): Picture | undefined {
  const key = JSON.stringify([body, look, columns])
  const hit = s.cache.get(key)
  if (hit) {
    s.cache.delete(key)
    s.cache.set(key, hit)
    return hit
  }

  const id = hash(key)
  if (s.closed || s.noMmdc || s.tried.has(id) || s.inflight.has(key) || s.tried.size >= s.limits.tried) {
    return undefined
  }

  if (s.inflight.size >= QUEUE) {
    s.missed = true
    return undefined
  }

  s.tried.add(id)
  if (body.length > MAX_SOURCE) {
    say(log, `source over ${MAX_SOURCE} characters`)
    return undefined
  }

  const unsafe = unsafeReason(body)
  if (unsafe) {
    say(log, `unsafe source (${unsafe})`)
    return undefined
  }

  if (parseFail(body)) {
    return undefined
  } // the text renderer logs why it falls back

  s.inflight.add(key)
  s.tail = s.tail.then(() => job($, s, key, body, look, columns, log)).catch(() => {})
  return undefined
}

// One queued render: the version probe first (once per store), then the picture or why not; the last of a batch
// redraws.
async function job(
  $: any,
  s: Pictures,
  key: string,
  body: string,
  look: Look,
  columns: number,
  log: (reason: string) => void,
) {
  s.mmdc ??= mmdcMajor($)
  const major = await s.mmdc
  let r: Picture | string | null
  if (s.closed) {
    r = null
  } else if (typeof major === 'string') {
    r = s.noMmdc ? null : `no usable mmdc (${major})`
    s.noMmdc = true
  } else {
    r = await draw($, s, body, look, columns, major).catch((e: unknown) =>
      oneLine(e instanceof Error ? e.message : String(e)),
    )
  }

  s.inflight.delete(key)
  if (typeof r === 'string') {
    say(log, r)
  } else if (r) {
    keep(s, key, r)
    s.fresh = true
  }

  if (s.inflight.size === 0 && (s.fresh || (s.missed && !s.noMmdc))) {
    s.fresh = false
    s.missed = false
    try {
      $.ui.invalidate('ui.render')
    } catch {}
  }
}

// mmdc's major version from `mmdc --version`, or why there is no usable mmdc.
async function mmdcMajor($: any): Promise<number | string> {
  try {
    const r = await $.process.run(['mmdc', '--version'], { timeoutMs: PROBE_MS })
    const m = /^(\d+)\.\d+/.exec(r.stdout.trim())
    return r.exitCode === 0 && m ? Number(m[1]) : `version: ${oneLine(r.stdout) || `exit ${r.exitCode}`}`
  } catch (e) {
    return oneLine(e instanceof Error ? e.message : String(e))
  }
}

// Caches a picture, most recent last, dropping the least recent past the entry or byte limit.
function keep(s: Pictures, key: string, p: Picture) {
  s.cache.set(key, p)
  s.bytes += p.png.length
  for (const [k, v] of s.cache) {
    if (s.cache.size <= s.limits.entries && s.bytes <= s.limits.bytes) {
      break
    }

    s.cache.delete(k)
    s.bytes -= v.png.length
  }
}

// The temp dir is made and removed by Node, which mmdc itself runs on, so it works where there is no mktemp or rm
// (Windows). MAKE_TEMP prints the OS temp dir, resolved so it is spelled as the dir made in it is, and a fresh
// mermaid-tty.<token>.XXXXXX dir in it (its argument, a store's token), as JSON, with / separators; REMOVE_TEMP removes
// the dir named by its argument, and only a mermaid-tty.* one.
export const MAKE_TEMP =
  "const f=require('fs'),o=require('os'),p=require('path'),u=(s)=>s.split(p.sep).join('/'),k=process.argv[1];" +
  "const ok=/^[A-Za-z0-9]{8}$/.test(k||''),t=p.resolve(o.tmpdir()),b='mermaid-tty.'+(ok?k+'.':'');" +
  'const d=f.mkdtempSync(p.join(t,b));' +
  "if(ok&&f.existsSync(p.join(t,'mermaid-tty.'+k+'.end'))){f.rmSync(d,{recursive:true,force:true});process.stdout.write('{}')}" +
  'else process.stdout.write(JSON.stringify({tmp:u(t),dir:u(d)}))'
export const REMOVE_TEMP =
  "const f=require('fs'),p=require('path'),d=process.argv[1];" +
  "if(p.basename(d).startsWith('mermaid-tty.'))f.rmSync(d,{recursive:true,force:true})"

// How old a mermaid-tty.* dir must be for a sweep to take it as left behind: far past the longest render (two mmdc runs
// and the temp dir's own steps), so another session's render in progress is never one.
export const STALE_S = 600

// SWEEP_TEMP removes, from the OS temp dir only, each mermaid-tty.* picture dir older than its first argument in
// seconds, each one named with its second, a store's token ('-' for none), and each one its other arguments name: what
// a render cut short (the session ended, the process was killed, a removal failed) left behind. With --end it first
// leaves the mark mermaid-tty.<token>.end, which MAKE_TEMP checks after it makes a dir for that token: a dir made after
// the sweep looked removes itself, so whichever runs first, the session's end leaves none. A mark goes once stale.
export const SWEEP_TEMP =
  "const f=require('fs'),o=require('os'),p=require('path'),t=p.resolve(o.tmpdir()),a=process.argv.slice(1);" +
  "const end=a.includes('--end'),[age,tok,...named]=a.filter((x)=>x!=='--end'),own=/^[A-Za-z0-9]{8}$/.test(tok);" +
  "if(end&&own)f.writeFileSync(p.join(t,'mermaid-tty.'+tok+'.end'),'');" +
  'const ours=(d)=>p.dirname(p.resolve(d))===t&&/^mermaid-tty\\.(?:[A-Za-z0-9]{8}\\.)?[A-Za-z0-9]{6}$/.test(p.basename(d));' +
  'const mark=(n)=>/^mermaid-tty\\.[A-Za-z0-9]{8}\\.end$/.test(n);' +
  "const mine=(n)=>own&&n.startsWith('mermaid-tty.'+tok+'.');" +
  'const rm=(d)=>{try{f.rmSync(d,{recursive:true,force:true})}catch{}};' +
  'for(const n of f.readdirSync(t)){const d=p.join(t,n);try{const old=Date.now()-f.statSync(d).mtimeMs>Number(age)*1000;' +
  'if((ours(d)&&(mine(n)||old))||(mark(n)&&old))rm(d)}catch{}}' +
  'for(const d of named)if(ours(d))rm(p.resolve(d))'

// Removes what pictures left in the temp dir: the dirs a render of store still holds, and any left long enough to be
// stale. Run when a session starts, for what a crashed one left, and when it ends; quiet, as a failing sweep only
// leaves what was there. At the end (ending), the store closes first, so no render starts after; the dirs being made
// are waited for, within half of timeoutMs; and every dir named with the store's token goes too.
export async function sweepTemp($: any, store?: Pictures, timeoutMs = SHORT_MS, ending = false): Promise<void> {
  let left = timeoutMs
  if (store && ending) {
    store.closed = true
    // The engine's clock, as the hooks have no timers of their own; a failing one waits no more.
    const wait = Promise.resolve()
      .then(() => $.clock.sleep(timeoutMs / 2))
      .catch(() => {})
    await Promise.race([Promise.allSettled([...store.making]), wait])
    left = timeoutMs / 2
  }

  const token = store && ending ? store.token : '-'
  try {
    const end = store && ending ? ['--end'] : []
    await $.process.run(['node', '-e', SWEEP_TEMP, String(STALE_S), token, ...end, ...(store?.dirs ?? [])], {
      timeoutMs: Math.max(100, left),
    })
  } catch {}
}

// The dir MAKE_TEMP printed, or null unless it is a mermaid-tty.[<token>.]XXXXXX dir directly inside the temp dir it
// named.
export function madeTempDir(stdout: string): string | null {
  try {
    const { tmp, dir } = JSON.parse(stdout)
    if (typeof tmp !== 'string' || typeof dir !== 'string' || tmp === '') {
      return null
    }

    const base = tmp.replace(/\/+$/, '') + '/mermaid-tty.'
    return dir.startsWith(base) && /^(?:[A-Za-z0-9]{8}\.)?[A-Za-z0-9]{6}$/.test(dir.slice(base.length)) ? dir : null
  } catch {
    return null
  }
}

// One render in a fresh temp dir, removed after: the picture, or why there is none. Two runs of mmdc on the same
// source, config and page (mmdcArgs): an SVG, checked by svgUnsafe (layer A), then only if it is clean the PNG.
async function draw(
  $: any,
  s: Pictures,
  body: string,
  look: Look,
  columns: number,
  major: number,
): Promise<Picture | string> {
  const making = $.process.run(['node', '-e', MAKE_TEMP, s.token], { timeoutMs: SHORT_MS })
  s.making.add(making)
  const made = await making.finally(() => s.making.delete(making))
  const dir = made.exitCode === 0 ? madeTempDir(made.stdout) : null
  if (!dir) {
    return 'no temp dir'
  }

  s.dirs.add(dir)
  try {
    if (s.closed) {
      return 'the session ended'
    }

    const config = `${dir}/config.json`
    const puppeteer = `${dir}/puppeteer.json`
    const svg = `${dir}/out.svg`
    const out = `${dir}/out.png`
    await $.fs.write(config, JSON.stringify(mermaidConfig(look)))
    await $.fs.write(puppeteer, JSON.stringify(puppeteerConfig(columns)))
    const mmdc = (o: string, format: 'svg' | 'png') =>
      $.process.run(mmdcArgs({ out: o, format, look, config, puppeteer, columns, major }), {
        stdin: body,
        timeoutMs: MMDC_MS,
      })
    const v = await mmdc(svg, 'svg')
    if (v.exitCode !== 0) {
      return `mmdc exited ${v.exitCode}: ${oneLine(v.stderr)}`
    }

    if ((await $.fs.stat(svg)).size > MAX_SVG) {
      return 'svg over 4 MiB'
    }

    const text = await $.fs.read(svg)
    const unsafe = typeof text === 'string' ? svgUnsafe(text) : 'unreadable'
    if (unsafe) {
      return `unsafe svg (${unsafe})`
    }

    const r = await mmdc(out, 'png')
    if (r.exitCode !== 0) {
      return `mmdc exited ${r.exitCode}: ${oneLine(r.stderr)}`
    }

    if ((await $.fs.stat(out)).size > MAX_PNG) {
      return 'png over 2 MiB'
    }

    const { base64 } = await $.fs.read(out, { as: 'bytes' })
    const size = pngSize(base64)
    if (!size) {
      return 'not a png'
    }

    // An Image is at most 255 columns, so a window wider than that shows a picture in 255.
    if (size.width > Math.min(columns, 255) * COMPACT) {
      return 'too wide to read'
    }

    const box = fit(size.width, size.height, columns)
    return box ? { png: base64, ...box } : 'over 255 rows'
  } finally {
    try {
      const removed = await $.process.run(['node', '-e', REMOVE_TEMP, dir], { timeoutMs: SHORT_MS })
      if (removed.exitCode === 0) {
        s.dirs.delete(dir)
      }
    } catch {}
  }
}

// The cells a w x h PNG takes in at most `columns`: its width at `density` PNG px a column (16, its natural size, by
// default) or less, 1 to 255 columns, and rows = round(columns * h / w / 2), cells being about 1:2. Null past 255 rows.
// Full rounds to the nearest column, as it always has; any denser size rounds up, so it is never denser than asked.
export function fit(
  w: number,
  h: number,
  columns: number,
  density: number = FULL_SIZE,
): { columns: number; rows: number } | null {
  const natural = density === FULL_SIZE ? Math.round(w / density) : Math.ceil(w / density)
  const c = Math.max(1, Math.min(255, columns, natural))
  const rows = Math.max(1, Math.round((c * h) / w / 2))
  return rows > 255 ? null : { columns: c, rows }
}

// A base64 PNG's width and height, read from its IHDR chunk; null when it is not a PNG.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10]
export function pngSize(base64: string): { width: number; height: number } | null {
  const b: number[] = []
  let acc = 0
  let bits = 0
  for (const ch of base64.slice(0, 32)) {
    const v = B64.indexOf(ch)
    if (v < 0) {
      return null
    }

    acc = (acc << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      b.push((acc >> bits) & 255)
      acc &= (1 << bits) - 1
    }
  }

  if (b.length < 24 || SIGNATURE.some((x, i) => b[i] !== x) || String.fromCharCode(...b.slice(12, 16)) !== 'IHDR') {
    return null
  }

  const u32 = (i: number) => b[i]! * 16777216 + b[i + 1]! * 65536 + b[i + 2]! * 256 + b[i + 3]!
  const width = u32(16)
  const height = u32(20)
  return width > 0 && height > 0 ? { width, height } : null
}

// A short id for a key (cyrb53), so the tried set holds no sources. A collision only leaves a diagram as text.
function hash(s: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }

  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36)
}

// A best-effort debug log line: a failing log never stops a drawing.
const say = (log: (reason: string) => void, reason: string) => {
  try {
    log(`image: ${reason}`)
  } catch {}
}

// The first non-blank line of s, at most 200 characters.
const oneLine = (s: string) => (s.split(/\r\n|\r|\n/).find((l) => l.trim()) ?? '').trim().slice(0, 200)
