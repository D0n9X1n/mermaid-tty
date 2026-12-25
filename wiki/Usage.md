# Usage

[Chinese (Simplified)](Usage-zh-CN)

How to install mermaid-tty, where it draws, which diagrams it draws, how to see their source, how `/btw` answers draw and show they are being answered, why a diagram falls back, how width is measured, and how to remove it.

## Install

mermaid-tty needs Claude Code 2.1.287 or later, and is tested on 2.1.326. Check your version:

```sh
claude --version
```

Add the marketplace, then install the plugin:

```sh
claude plugin marketplace add D0n9X1n/mermaid-tty
claude plugin install mermaid-tty@mermaid-tty --config theme=nord
```

Start a new Claude Code session, and you're done. The plugin has no runtime dependencies and no build step, and it registers the `/mermaid-tty` command when the session starts.

To update, run `claude plugin update mermaid-tty@mermaid-tty`, then restart Claude Code.

## Platforms and terminals

mermaid-tty runs on Windows, macOS and Linux. The runtime in `core/` and `hooks/` has no OS-specific code; CI runs the checks and real-Claude-Code end-to-end tests on all three. The test harness uses ConPTY on Windows and tmux on macOS and Linux; users need neither harness nor its dependencies.

It works only in Claude Code's CLI, in the terminal. In the desktop app, in a `-p` run or through the SDK, a reply passes through untouched and keeps that surface's own drawing, and mermaid-tty does no work at all: no pictures, no temp files.

**Terminals.** mermaid-tty never writes to the terminal itself. It hands Claude Code styled text, and Claude Code draws it, so it works in any terminal Claude Code supports, including Windows Terminal, macOS Terminal, iTerm2, Ghostty and Linux terminals.

**Colors.** The `default` theme uses your Claude Code theme's colors; the curated palettes use fixed 24-bit hex colors. Claude Code draws them at your terminal's color depth:

- In a truecolor terminal, one that sets `COLORTERM=truecolor`, you get the exact colors.
- In a 256-color terminal, you get 256-color codes.
- Inside tmux, Claude Code limits colors to 256 unless `CLAUDE_CODE_TMUX_TRUECOLOR=1` is set.

If a palette looks wrong in your terminal, try another one, or `mono`, which draws without color. See [Configuration and Themes](Configuration-and-Themes).

**Fonts.** Use a monospaced font that covers the Box Drawing block (U+2500 to U+257F) and the glyphs `►`, `◄`, `▲`, `▼`, `◇`, `●` and `◉`. For CJK labels, the font or its fallback needs CJK glyphs two columns wide.

Most box-drawing glyphs, and `▲`, `▼`, `◇` and `●`, have East Asian Ambiguous width. mermaid-tty counts them as one column. If your terminal has a setting that draws ambiguous-width characters as wide, turn it off, or a diagram's lines won't meet.

## Drawing diagrams

mermaid-tty draws a code block when all of these hold:

- It opens with three or more backticks or tildes, indented at most three spaces, and its info string is `mermaid` in any letter case, such as `Mermaid`.
- It closes with a fence of the same character, at least as long as the opening one.
- It isn't nested inside a longer code block.

Only closed blocks are drawn. A block that hasn't closed stays plain text. Claude Code draws the prose around a diagram as usual.

The diagram type comes from the block's first line, after any frontmatter and `%%` comment lines. mermaid-tty v1 draws these 13 types:

| Diagram | Header keywords |
|---|---|
| Flowchart | `flowchart`, `graph`; optionally followed by `TD`, `TB`, `BT`, `LR` or `RL` |
| Sequence | `sequenceDiagram` |
| State | `stateDiagram`, `stateDiagram-v2` |
| Class | `classDiagram`, `classDiagram-v2` |
| Entity relationship (ER) | `erDiagram` |
| Mindmap | `mindmap` |
| Gantt | `gantt` |
| Pie | `pie`, optionally `showData`, then optionally `title <text>` |
| Git graph | `gitGraph`, `gitGraph:`, `gitGraph LR:`, `gitGraph TB:` or `gitGraph BT:` |
| Timeline | `timeline`, optionally `LR` or `TD` |
| User journey | `journey` |
| XY chart | `xychart`, `xychart-beta`; optionally `vertical` or `horizontal`. The value rows show the values Mermaid encodes as bar heights and line points, whatever `showDataLabel` is. |
| Quadrant chart | `quadrantChart` |

Header keywords are case-sensitive. Any other header, `flowchart-elk` included, shows its source.

A block is drawn only if every statement in it is in its type's supported subset. If one statement isn't, the whole block shows its source: mermaid-tty never draws part of a diagram.

- Styling, interaction and accessibility statements are ignored only where that type's parser accepts them. For example, flowchart accepts `classDef`, `class`, `:::`, `style`, `linkStyle`, `click`, `accTitle` and `accDescr`; `class` is not ignored in a class diagram. The plugin theme picks the colors.
- A supported `title:` in the frontmatter is drawn as a bold row above the diagram.

**Known limits.** The frontmatter scanner reads a strict YAML subset, not arbitrary YAML. Its config supports nested mappings with one-line scalar values, not lists, flow collections, anchors or multiline values. Quoting a value makes it a string, not an equivalent numeric setting. Config is not a general way to customize the terminal layout. A config setting, from frontmatter or a directive, draws only if it is on an allowlist: settings mermaid-tty honours (`gitGraph.mainBranchName`, `gitGraph.mainBranchOrder`, `mindmap.colorBy`, `timeline.disableMulticolor`, `htmlLabels: true`), Mermaid settings it already draws (`gitGraph.showBranches: true`, `gitGraph.showCommitLabel: true`, `xyChart.showDataLabel` as `true` or `false`), and settings checked against Mermaid 12.2.0 to change only pixels: `theme` (one of Mermaid's five), `logLevel`, `markdownAutoWrap`, `pie.textPosition` from 0.5 to 1, `quadrantChart.chartWidth` and `chartHeight` from 500 to 2000, and `themeVariables.pieStrokeWidth` and `pieOuterStrokeWidth` from `0.5px` to Mermaid's default `2px`. Any other setting, or a value of another type or outside its range, falls back with `config:<key>`. That includes `wrap`; font sizes and families, which change where Mermaid hyphenates; every colour, since any colour can match the one under or over it and hide text; text sizes, since `0px` hides text; wrapping widths; and every `sequence.*` geometry setting.

A gitGraph is drawn as vertical branch lanes: time runs down for `LR` and `TB`, and up for `BT`. Auto-generated commit ids are hidden; explicit ids, messages and tags are shown. A cherry-pick is a `◎` with its tag (by default `cherry-pick:<id>`), not a line back to the source commit. A fork or merge whose lane would connect the wrong commits falls back.

The fence scanner recognizes LF, CRLF and lone CR as line endings, not Unicode line separators. A closing fence is indented at most three spaces and has only spaces or tabs after it. When the opening fence is indented, each body line loses that indentation, as CommonMark reads it; a block with a line that starts with some spaces but fewer than that indentation, or with a tab inside it, stays plain text, since Markdown renderers read such a body differently. A fence that opens on a list item's own line, such as `- ```mermaid`, stays plain text, but it is read to its closing fence or the end of its item, so a diagram after it still draws. A fence inside a list item ends where the item ends, at the first line indented less than the item's text that does not continue its paragraph; a closed one draws. A diagram is drawn only when it is certainly a code block as CommonMark reads the reply. After Markdown the scanner does not follow exactly, such as an HTML block that can span blank lines (`<pre>`, a comment), a block quote inside a list item, a quote's lazy line, or a line that may or may not belong to a table, the rest of the reply's diagrams stay source. An HTML block that opens with a block-level tag, such as `<details>`, or with another tag alone on its line, ends at the next blank line, and a diagram after it draws. An autolink such as `<https://example.com>` is not HTML. Block-quote prefixes and four-space-indented fences are not recognized as diagram fences.

## Source view

The `/mermaid-tty` command switches how replies show their diagrams:

| Command | Effect |
|---|---|
| `/mermaid-tty source` | Shows every diagram as its Mermaid source. Replies already on screen are drawn again. |
| `/mermaid-tty diagram` | Draws the diagrams again, as pictures where the terminal shows them; see Pictures below. |
| `/mermaid-tty text` | Draws the diagrams as text, even where the terminal shows pictures. |
| `/mermaid-tty` | Reports the mode: `mermaid-tty mode: diagram`, `mermaid-tty mode: source` or `mermaid-tty mode: text`. |
| `/mermaid-tty images auto` | Draws pictures where the terminal is detected to show them; see Pictures below. This is the default. |
| `/mermaid-tty images on` | Draws pictures without checking the terminal, for one the detection does not know. |
| `/mermaid-tty images off` | Never draws pictures; diagram mode draws text. |
| `/mermaid-tty images` | Reports the picture setting: `mermaid-tty images: auto`, `on` or `off`. |
| `/mermaid-tty theme <name>` | Draws in that theme at once and saves it as the `theme` option: `default`, `nord`, `dracula`, `gruvbox`, `solarized` or `mono`. See [Configuration and Themes](Configuration-and-Themes). |
| `/mermaid-tty theme` | Reports the theme in force: `mermaid-tty theme: nord`, for example. |
| `/mermaid-tty direction LR\|TB\|off` | Sets the flowchart direction Claude is asked to write, and saves it as the `direction` option. It never changes how a diagram is drawn. See [Configuration and Themes](Configuration-and-Themes). |
| `/mermaid-tty direction` | Reports the direction setting: `mermaid-tty direction: LR`, for example. |
| `/mermaid-tty crossings on\|off` | Colors each crossing line apart, or keeps every line in the theme's own colors, and saves it as the `crossings` option. See [Configuration and Themes](Configuration-and-Themes). |
| `/mermaid-tty crossings` | Reports the crossings setting: `mermaid-tty crossings: on`, for example. |
| `/mermaid-tty size full\|compact` | Shows diagram pictures at their natural size, or compact, about three quarters of it, and saves it as the `size` option. See [Configuration and Themes](Configuration-and-Themes). |
| `/mermaid-tty size` | Reports the picture size: `mermaid-tty size: compact`, for example. |

The argument is one word, or `images`, `theme`, `direction`, `crossings` or `size` and one setting, in any case. Anything else replies `usage: /mermaid-tty [source|diagram|text|images [auto|on|off]|theme [default|nord|dracula|gruvbox|solarized|mono]|direction [LR|TB|off]|crossings [on|off]|size [full|compact]]`. The mode lasts for the session. The picture setting, the theme, the crossings setting and the picture size take effect at once, redrawing the replies on screen, and are kept between sessions, as is the direction, so none of them needs a restart. In source mode, every reply goes to Claude Code's own drawing untouched.

`/copy` copies the Mermaid source in either mode. mermaid-tty changes only how a reply is drawn, and the stored reply keeps the exact source.

ctrl+o doesn't switch a diagram to its source. To read the source, run `/mermaid-tty source`.

## Side questions

`/btw <question>` asks a side question without interrupting Claude. Claude Code draws its own `/btw` answer in a panel no plugin can draw into, so a diagram there would show as source. In a terminal session, mermaid-tty answers `/btw` instead:

- It asks the question the way Claude Code's `/btw` does: over the session's own conversation, with no tools, as a one-off answer. While Claude works, it answers from the conversation as of Claude's last finished request.
- A session that has sent no request of its own yet, such as one just resumed with `--continue` or `--resume`, or one whose first reply hasn't finished, has no request for that. mermaid-tty then sends the model the conversation itself as background, since the last compaction: the newest turns, up to about 50,000 tokens, with each tool call and its result cut to 2,000 characters. Such an answer starts with nothing cached, so it costs more than one that shares Claude's request. A session with nothing said yet sends the question alone, and the model answers from what it knows, as Claude Code's `/btw` does there. An answer that reaches its 8,192-token limit ends with a note that it was cut short.
- While it answers, Claude Code shows the command as running. A prompt you send meanwhile is queued, and runs once the answer shows.
- The answer shows in a framed row of its own at the end of the transcript, as wide as the transcript, in fullscreen too: the question, dimmed, then the answer, with its diagrams drawn as in a reply and its other text as Markdown. A diagram that can't be drawn at that width shows its source, as in a reply.
- Nothing is added to the conversation: Claude never sees the question or the answer, and the transcript file doesn't keep the row, so `--continue` and `--resume` don't bring it back.
- Each `/btw` gets its own row, which scrolls with the conversation. An answer that comes back after a newer `/btw` was asked is dropped. mermaid-tty keeps each answer as long as the conversation, so its row can be drawn, and a `/clear` lets them go.
- Claude Code 2.1.313 and earlier can't place such a row. There the answer opens in a `btw` pane above the prompt, or beside the transcript in fullscreen, where Claude Code makes the pane at most 45% of the window wide, so a wide diagram shows its source. Esc closes the pane, as does its close mark, and a new `/btw` replaces the answer in it.

Claude Code's own `/btw` runs instead, as if mermaid-tty weren't installed, in source mode, outside the terminal, with no question, when the answer fails or comes back empty, when the question and answer together pass 99,000 characters, which no drawing of a plugin's holds whole, even as source (Claude Code's `/btw` then asks again), and when neither a row nor the pane can be shown. Claude Code also runs its own `/btw` when one is sent in the first moment after a session starts, before Claude Code has loaded mermaid-tty's hooks. Pressing Esc while it answers cancels the question. mermaid-tty's answers have none of the built-in panel's history, copy or fork keys.

### While a /btw is answered

While mermaid-tty answers a `/btw`, a status row under the prompt reads `mermaid-tty: answering /btw…`. Claude Code adds the plugin's name and a ⚠ mark to the row. The row goes once the answer shows, is handed to Claude Code's own `/btw`, or is cancelled. A newer `/btw` takes the row over, and an older answer that comes back late leaves it alone. A new session, a `/clear` and a plugin reload each start with no row. The row is best effort: another plugin that holds Claude Code's status calls can make it show or go out of turn (see [Architecture](Architecture)). When no `/btw` is being answered, mermaid-tty sends another clear as each `/btw` ends and as a session ends, but a show held longer can still land after it. The marker below has no such limit.

A custom status line can show the same cue instead. Set `MERMAID_TTY_BTW_STATUS=file`, for example in the `env` block of Claude Code's `settings.json`, which its status line command inherits too. mermaid-tty then shows no row of its own, so the cue appears once, and writes a marker file:

- **Path:** `$HOME/.cache/mermaid-tty/btw-<session_id>`, where `<session_id>` is the `session_id` of the status line's JSON input. The file lives under your own home, so no other user can place a link where mermaid-tty writes.
- **Ids:** only a lowercase id, `[a-z0-9_-]+`, as Claude Code's are, gets a marker. A status line must reject any other id before it opens a file: on a disk that ignores case, as macOS's does, `btw-OTHER` and `btw-other` are one file, so an uppercase id could read another session's marker. A session started with an uppercase `--session-id` shows the row instead.
- **Content:** `1` while a `/btw` is answered, and empty once it is done. mermaid-tty can't delete files, so a finished marker stays as an empty file.
- **Staleness:** read a marker as current only when it is `1` and was changed in the last 300 seconds. That way a marker left by a session that crashed, or one that couldn't be emptied, stops showing within five minutes. Its change time is also when the answer started.
- **Refresh:** a status line runs again on Claude Code's events and every `refreshInterval` seconds. A `/btw` adds no reply, so set `refreshInterval` to 1 or 2 for the cue to show while the answer runs.

If the marker can't be written, the row shows instead. On Windows the switch is ignored and the row is the cue, because Git Bash, which runs a status line there, spells the home folder differently from mermaid-tty. A new session empties its marker if one is on disk, even with the switch off. With the switch off, no marker is written.

## Pictures

In a terminal that shows pixels, mermaid-tty can draw a diagram as a picture of Mermaid's own rendering. It needs both:

- **kitty, Ghostty or SonicTerm**, run directly: `TERM` is `xterm-kitty` or `xterm-ghostty`, or `TERM_PROGRAM` is `SonicTerm` with the `xterm-256color` it sets, and not inside tmux, screen or Zellij, which pass no pixels through. For SonicTerm, mermaid-tty also lists processes with `ps` and checks that SonicTerm's own executable (`sonicterm-mac` or `sonicterm`) holds the session's terminal, so another terminal started from inside SonicTerm doesn't count even when it keeps both variables. On Windows, SonicTerm is the only terminal that counts: `TERM_PROGRAM` must be `SonicTerm`, and mermaid-tty lists processes with PowerShell and checks that `sonicterm-windows.exe` hosts the session's console. Another terminal started from inside kitty or Ghostty doesn't count either.
- **mermaid-cli** 11 or 12 on PATH: `npm i -g @mermaid-js/mermaid-cli` installs `mmdc`. mermaid-tty doesn't bundle it, so the plugin keeps no dependencies.

A new diagram is drawn as text first. `mmdc` renders it in the background, one diagram at a time, and the reply is drawn again with the picture. The picture is drawn in your mermaid-tty theme: a curated palette's colors on its own background, or, for `default`, Mermaid's dark or light theme on a transparent background to match your Claude Code theme (see Pictures in [Configuration and Themes](Configuration-and-Themes)). It renders with `securityLevel: strict` and is shown at the `size` option's size, compact by default, never wider than the available columns.

Only a diagram mermaid-tty can parse becomes a picture, so a picture never shows a type or statement the text renderer rejects, such as HTML labels, icons or image nodes. It can show a parsed diagram that is too wide to draw as text. The Chromium that `mmdc` runs gets no network, loopback included, so a diagram can't make it fetch anything. Each diagram is rendered at most once per session for each theme and terminal width: if the picture cache drops it, it goes back to text. After a `/clear`, new diagrams still get pictures.

You keep the text drawing, or the source when the text renderer can't draw it, when:

- the terminal isn't one of the above;
- the plugin theme is `mono`, or it is `default` and the Claude Code theme is neither dark nor light;
- mermaid-tty can't parse the diagram, or its source is over 50,000 characters, Mermaid's limit;
- the source has frontmatter beyond a plain `title`, a `%%{` directive, a `style`, `classDef`, `linkStyle`, `class`, `cssClass`, `click`, `link`, `call`, `callback`, `href`, `accTitle` or `accDescr` statement, a sequence `rect` or `box` colour other than `#hex`, `rgb()` or `rgba()`, an entity such as `#117;`, a space other than a plain space or tab, a control character, or anything that could name a URL or file (such as `url(`, `http:`, `file:`, `//` or a backslash);
- the SVG Mermaid draws for it uses an element or attribute outside the fixed set Mermaid's own diagrams use, or refers to anything outside itself (mermaid-tty renders the SVG first and checks it before making the picture);
- `mmdc` is missing, fails, takes over 30 seconds, or makes a picture over 2 MiB, over 255 rows tall, or too wide to read at the available width.

Each picture renders in its own `mermaid-tty.<token>.XXXXXX` folder in the system temp folder, removed as soon as it is done. When a terminal session ends, mermaid-tty also removes any folder a render still holds; when one starts or ends, it sweeps away any `mermaid-tty.*` folder over ten minutes old that a crashed session left. Nothing of a picture stays on disk once the session closes.

`claude --debug` logs why a picture wasn't used. Run `/mermaid-tty text` to keep text drawings for this session, or `/mermaid-tty images off` to keep them in every session; `/mermaid-tty diagram` and `/mermaid-tty images auto` turn pictures back on. `/mermaid-tty images on` skips the terminal check, for a terminal that shows kitty graphics but is not listed above; the other conditions still apply, and a terminal that cannot show the picture shows an empty space or its alt text. `/copy` still copies the source.

Inside tmux or RMUX, pictures need `bin/claude-tmux.py`, which ships with the plugin and runs on macOS and Linux with Python 3.9 or later (it needs a POSIX pty; RMUX on Windows needs no launcher, see below). Claude Code tracks wrapping the commands itself in [anthropics/claude-code#100146](https://github.com/anthropics/claude-code/issues/100146). Claude Code sends its kitty image commands (`ESC _ G …`) unwrapped there, and the multiplexer drops them. The launcher runs `claude` in a pty and rewraps each one as `ESC P tmux; … ESC \` (inner ESCs doubled) in Claude Code's own output, so it writes in order. It wraps only when `$TMUX` is set, the pane's effective `allow-passthrough` (`#{allow-passthrough}`) is `on` or `all`, stdin and stdout are a terminal, and the terminal underneath is kitty, Ghostty or SonicTerm (tmux 3.3 or later reports it as `#{client_termtype}`, from the attached client's XTVERSION; RMUX keeps none, so there the session's `TERM_PROGRAM`, trusted only when the session's own `update-environment` lists it). Then it sets `CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1`, and `MERMAID_TTY_TMUX_IMAGES=1`, which lets mermaid-tty's `auto` setting show pictures inside tmux; otherwise it runs `claude` unchanged. Install it with `set -g allow-passthrough on` in `~/.tmux.conf`, or `~/.rmux.conf` for RMUX, which also needs `set -ga update-environment TERM_PROGRAM` in that file, and `alias claude='python3 ~/.claude/plugins/marketplaces/mermaid-tty/bin/claude-tmux.py'`. It rewrites only a kitty command standing on its own, never one inside another control string or one already wrapped, and passes a command over 8 MiB through unchanged. It forwards SIGTERM, SIGHUP and SIGINT to Claude Code, hangs it up when the terminal's input ends, follows it into a suspend (Ctrl-Z) and back on `fg`, restores the terminal, and exits as Claude Code did. With several clients attached, or after reattaching from another terminal, start Claude Code again: the launcher decides when it starts. screen and Zellij keep text. `/mermaid-tty images on` skips mermaid-tty's own check, but without the launcher the multiplexer still drops the image commands, so the picture's place stays blank; use `auto` there.

On Windows, RMUX forwards Claude Code's kitty commands to SonicTerm itself, so no launcher is needed, but only when the RMUX server hosts the pane with OpenConsole's `conpty.dll`. RMUX 0.10.0 hosts each pane with the ConPTY built into Windows, which drops the commands, so its panes keep text. A server built to load `conpty.dll` and `OpenConsole.exe` from a `conpty` folder beside it (copied from SonicTerm's own `conpty` folder) passes them; the Terminal Multiplexers page of the [SonicTerm](https://github.com/D0n9X1n/SonicTerm) wiki shows how to check which console runtime hosts a server's panes. Then set `set -g allow-passthrough on` in `%USERPROFILE%\.rmux.conf`, restart the RMUX server, and start Claude Code in a pane with `MERMAID_TTY_TMUX_IMAGES=1` and `CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1` set. Set them only for such a pane in SonicTerm: elsewhere the image commands are dropped and the picture's place stays blank. This was checked with RMUX 0.10.0 built that way, SonicTerm 1.4.3 and mermaid-tty 1.1.4 on Windows 11.

## Fallback

When mermaid-tty can't draw a diagram exactly, it shows the original code block, unchanged. It never shows a partial or approximate drawing. A diagram falls back when:

- its header names a type mermaid-tty doesn't draw;
- a statement is outside the supported subset, or doesn't parse;
- it has `%%{` anywhere after the frontmatter, even inside a comment or quoted label, other than a line that is one whole `%%{init: …}%%` or `%%{initialize: …}%%` directive whose settings are on the config allowlist; or an inline `%%` outside double quotes;
- its frontmatter, title or config is outside the scanner's subset, or a config setting is not on the allowlist (see Known limits);
- a label or title has a character that terminals draw at differing widths;
- no step of the fit ladder fits the terminal's width, or the validator rejects every drawing;
- the reply's drawings and text together would pass 90,000 characters or 15,000 elements. Claude Code draws at most 100,000 characters of a drawing and drops the rest, and draws none of one past 20,000 elements, so such a reply shows as its source, whole, every diagram in it included. A `/btw` answer counts its question too.

Some features always fall back, by design, because a terminal can't show them as Mermaid does: `fa:` icons render as SVG or through Font Awesome CSS, `$$…$$` math needs typesetting, and `htmlLabels: false` follows different text rules. Whitespace that a diagram's lexer rejects, such as an unquoted no-break space in pie or gitGraph, fails in Mermaid too.

The reason never appears on screen. To see it, start Claude Code in debug mode:

```sh
claude --debug
```

Each uncached fallback writes `mermaid-tty fallback: <reason>` to the debug log. Use `claude --debug-file <path>` to choose the log file. Results are cached by source, width, theme and crossings setting; a reason logs again after eviction or a new session.

Reason codes can carry a source line suffix, such as `html:3`; line numbers count from the fence body's first line, including frontmatter. The table groups related codes.

| Reason | Meaning |
|---|---|
| `unknown-type`, `fallback:<keyword>`, `disabled:<type>` | Unknown header, explicitly source-only keyword, or unsupported diagram type. |
| `header`, `syntax`, `syntax:<line>` | Invalid header form (text after `sequenceDiagram` included), or a statement outside the supported subset. |
| `directive` | `%%{` after frontmatter that is not a whole-line `init` or `initialize` directive with strict JSON settings (no `null`, array, empty object or `config` key); or inline `%%` outside double quotes; or a line that is only `%%`, in a flowchart, an ER diagram or a class's `{ }`, or before a gantt, journey or timeline header: Mermaid needs a character after `%%` to read a comment. |
| `frontmatter`, `title`, `repeat:<line>`, `repeat:header` | Unsupported YAML or title form, duplicate title, id or declaration. |
| `config:htmlLabels` | An `htmlLabels` setting other than `htmlLabels` or `flowchart.htmlLabels` set to boolean `true`; Mermaid's non-HTML labels follow different text rules. |
| `config:<key>` | A config setting not on the allowlist (`wrap` from `%%{wrap}%%` included), a value of a type Mermaid rejects, an unsupported numeric-looking config scalar, or an invalid gitGraph main-branch name or order. |
| `empty`, `root:<line>`, `blank:<line>`, `label-blank-line` | Missing content, a second mindmap root, or a blank label/line the type cannot preserve. |
| `entity` | Mermaid would decode an entity or its internal entity markers rather than show the text as written. |
| `html` | Markup, sanitization, escaping or a line break cannot be reproduced in that field. |
| `markdown-string`, `markdown` | Mermaid would show Markdown other than bold and italic: a backquoted `@{ label }`, an escape, a code span, a style nested in itself, or emphasis where it is not drawn (a class name, annotation or member, an ER entity name, a state composite title). |
| `icon`, `math`, `newline` | Mermaid would substitute an icon, render math, or turn a literal `\n` into a line break where mermaid-tty draws none, such as a subgraph title. A literal `\n` in a flowchart node or edge label draws as a line break, as in Mermaid. |
| `whitespace` | Whitespace the diagram's lexer rejects, such as an unquoted no-break space in pie or gitGraph. |
| `unsupported-char U+XXXX` | A character whose terminal width is not reliable. See Width and CJK. |
| `generic` | An ER entity label or attribute column whose `~...~` pairs Mermaid shows as `<...>` would then spell a `<br>`. Other `~...~` pairs draw as `<...>` where Mermaid shows them so, and as written elsewhere. |
| `id-collision`, `id-clash` | An id collides with a node, frame or internally generated owner id. |
| `unclosed-subgraph`, `unclosed-frame`, `cluster-edge` | An unclosed block, or an edge to a cluster the graph layout cannot place. |
| `invisible-label` | A label on an invisible flowchart edge cannot be shown faithfully. |
| `style` | A flowchart `style` for an id that nothing declares, such as a subgraph's title. Mermaid adds a node for it. |
| `scope:<line>`, `mark-label:<line>` | A state crosses incompatible scopes, or a special state mark is given a description. |
| `semicolon`, `hash` | A semicolon in state text, or a hash in a sequence id, alias, title or box label, or an entity such as `#9829;`, would be parsed differently. Sequence statements split at `;`, and a `#` ends message, note and condition text, as in Mermaid. |
| `keyword`, `id`, `create`, `destroy`, `destroyed`, `inactive`, `undeclared` | A sequence message or note naming a keyword, or a number followed by a space, which Mermaid rejects; or unsupported lifecycle or activation use; or an id only `activate`, `deactivate` or `destroy` names, on which Mermaid fails. Declarations such as `participant end` or `participant 42` draw. |
| `box-color`, `box-split`, `empty-box`, `autonumber` | Unsupported sequence box declaration/grouping (including a label led by `currentColor`, a CSS-wide keyword or a system color such as `Canvas` or `Menu`, which browsers read as colors), or an autonumber start, step or shown number that is not a safe integer. Restarts and `autonumber off` draw. |
| `box-frame` | In a sequence diagram with a `box`, a frame (`rect`, `loop`, `alt` and the like) that Mermaid might draw differently: across a box border, over a lifeline its contents don't touch, or with an edge that depends on text width (a self-message, a note on or beside one lifeline, `create` or `destroy`, deep nesting). Frames inside one box or clear of every box draw. |
| `frame-extent` | In a sequence diagram without a `box`, a frame (`rect`, `loop`, `alt` and the like) that would cover a lifeline Mermaid's frame leaves out, or whose edge beside another lifeline depends on text width (a self-message's left side, a note beside a lifeline, `create` or `destroy`). |
| `branch:<line>`, `checkout:<line>`, `merge:<line>`, `pick:<line>` | Invalid gitGraph branch operation, merge or cherry-pick. |
| `link-ambiguous` | A gitGraph fork or merge would appear to connect the wrong commits. |
| `section-empty`, `section-repeat`, `empty-section`, `section:<line>` | Empty or repeated gantt sections, an empty timeline section, or mixed sectioned/unsectioned timeline periods. |
| `ref:<line>`, `start:<line>`, `date:<line>`, `order:<line>`, `ref-order:<line>`, `cycle` | Gantt reference, start/date, ordering or cyclic timing that cannot be resolved like Mermaid. |
| `format-token`, `format-ymd`, `axis-format` | Unsupported gantt date or axis format. |
| `domain`, `domain:<line>`, `length`, `series` | Invalid chart range/value, mismatched data length, or unsupported series count. |
| `too-wide`, `row-too-wide`, `word-too-wide` | The drawing or an indivisible word cannot fit. |
| `route-conflict`, `key-collision` | No unambiguous route, or quadrant keys would collide. |
| `bad-columns`, `columns-mismatch`, `step`, `unregistered:<type>`, `internal-error` | Invalid width or an internal integration failure; not ordinary unsupported Mermaid syntax. |

**The drawing would mislead.** The following validator failures mean the drawing cannot safely be shown, even if the source parsed. See [Architecture](Architecture) for the gate.

| Reason | Meaning |
|---|---|
| `label-missing`, `label-dup`, `label-misplaced`, `label-unbound` | Text is missing, repeated, misplaced or no longer attached to its node/row. |
| `emphasis` | Bold or italic is marked on a cell that is not text. |
| `edge-disconnected`, `end-misplaced`, `head-extra`, `head-on-junction`, `line-dangling` | An edge, endpoint or arrowhead is missing, misplaced, extra or ambiguous. |
| `crossing-ambiguous`, `merge-ambiguous`, `line-glyph` | A crossing, merged route or line glyph would imply the wrong connections or line style. |
| `overwrite`, `frame-broken`, `node-outside-frame`, `edge-outside-frame`, `edge-crosses-frame` | Cells conflict, a frame is open, a node is drawn outside its own subgraph's frame, an internal edge leaves its frame, or an edge crosses a frame it doesn't belong to (or crosses one more than once). |
| `label-not-adjacent`, `end-label`, `note-unbound`, `lifeline-unbound` | An edge label, cardinality, note or lifeline is not bound to its intended item. |
| `bar`, `bar-misplaced`, `bar-stray` | A bar has the wrong length, position or owner. |
| `member`, `member-unlisted`, `member-outside`, `member-misplaced` | A class member or ER attribute is missing, unlisted, outside its pill or in the wrong row/column. |
| `key-missing`, `key-dup`, `key-mismatch`, `key-unbound`, `key-unplaced`, `key-adjacent`, `key-stray`, `key-class`, `key-partial` | A legend key is absent, repeated, wrong, detached, misplaced, visually joined, unexpected or inconsistently applied. |
| `order-broken`, `glyph-wrong`, `glyph-misplaced` | Event order, a semantic mark or its position changed. |

If you see `internal-error`, report it with the diagram's source on the [GitHub repository](https://github.com/D0n9X1n/mermaid-tty).

**Text is field-specific.** The rules follow what Mermaid 12.2.0 actually displays, not just what its parser accepts, as checked in Chrome under `securityLevel: strict`:

- HTML-style fields reject entity references and markup that Mermaid decodes, removes or rewrites. Ordinary `Q&A`, `Q & A` and `a < b` can stay literal; `a<b` cannot in an HTML label. Other diagrams reject Mermaid's `#name;`/`#123;` entities and internal entity markers. Flowchart labels draw a decimal code, such as `#35;` or `#9829;`, and a name Mermaid shows, such as `#quot;`, as its character; an unknown name, a control or whitespace code, and a code that decodes to markup still fall back.
- Flowchart labels draw `A <-- text --> B` (also `<-. .->` and `<== ==>`) with two heads, mixed end marks such as `<--o` with only the head Mermaid draws, a label that starts with one quoted part such as `["a" b]` as `a b`, an `@{ … }` split over lines, opened by a line that is only `id@{`, with one `key: value` per line at one indent, and a Markdown string `` "`…`" `` as its text. Markdown bold and italic (`**b**`, `__b__`, `*i*`, `_i_`, `***both***`) draw in SGR bold and italic on exactly the characters Mermaid emphasises: in flowchart Markdown strings and `@{ label }`, state descriptions, transitions, notes and ids shown as labels, class labels, relation labels and notes, ER aliases, relation labels, subgraph titles and attribute comments, and mindmap labels. Bold and italic never stand for a role, so mono still tells roles apart by glyphs and caps. Other Markdown that changes the text still falls back: escapes, code spans, a style nested in itself, and emphasis in a class name, annotation or member, an ER entity name or a state composite title. Flowchart labels reject icon tokens such as `fa:fa-user` and `$$...$$` math, and a subgraph title also rejects a literal `\n`. Ordinary `snake_case`, `_private`, `a*b` and `C:\Users` can remain literal. An empty `accTitle:` or `accDescr:` falls back in every type except pie and gitGraph: Mermaid reads the next line as its text. A literal `\n` in a class note stays as written.
- Names follow Mermaid's own reading. A sequence participant may be several words joined by a space or a `-`, as `API Gateway` or `web-app`, and sequence keywords work in any case. A flowchart subgraph may have an unquoted title of several words. A state id has no `-` in a transition, as Mermaid rejects `in-progress --> done`; give it a description with `state "In progress" as inProgress`. In a flowchart, quote a label with an `@` in its first word, or one that starts with `-` right after a `(`. A gantt task needs a `dateFormat` statement to end at a date.
- Supported multiline fields split `<br>`, `<BR>`, `<br/>` and `<br />`. One-line fields, such as aliases and frame titles, may reject them even when Mermaid supports them. Timeline splits only lowercase `<br>`; pie slices and journey tasks/sections keep breaks literal; journey actors reject them. Titles are conservatively checked for sanitization, so any `<` falls back.
- Turning HTML labels off changes Mermaid's text rendering. Any frontmatter `htmlLabels` or nested `*.htmlLabels` value other than boolean `true` falls back, even a quoted `"true"`.
- Whitespace is not interchangeable in every grammar: pie and gitGraph reject unusual whitespace outside double quotes; mindmap and quadrant reject it in headers and blank lines. Ordinary spaces and tabs are the safest separators.
- In state, class and ER diagrams, a cardinality or other end label sits beside its own line, a cell from any other label. An entity with two relations, a fan-out or a fan-in, draws. Where three or more labelled lines leave one side of an entity in neighbouring columns, or a line crosses another right at an entity, there may be no cell that is clearly one end's, and the diagram falls back with `label-missing` or `end-label`. A state's side note and its ` ┄┄` link are kept clear of every edge, so a back edge leaving a state with a note draws around the note.

These rules sometimes fall back conservatively on text Mermaid could show unchanged. That is intentional: source is better than a misleading approximation.

## Width and CJK

mermaid-tty measures every label and row with one width function, built from the East Asian Width table of Unicode 16.0.0:

| Text | Columns |
|---|---|
| East Asian Wide and Fullwidth characters, such as `中`, `ア` and `한` | 2 each |
| Combining marks, such as U+0301, and the zero-width characters U+200B, U+200C, U+2060 and U+FEFF | 0 |
| Everything else, including ASCII, box drawing and arrows such as `─`, `┌`, `◇` and `►` | 1 each |

So CJK labels line up with the boxes around them, and no row is wider than the terminal, as long as your terminal draws ambiguous-width characters one column wide (see Platforms and terminals above).

Terminals draw some characters at differing widths. A label or title that has one of them falls back with `unsupported-char U+XXXX`: the zero-width joiner (U+200D), variation selectors such as VS15 and VS16, the regional indicators that make flags, emoji skin-tone modifiers, control characters, and the other Unicode format characters, such as U+200E.

Long labels wrap at spaces. CJK text, which has no spaces, can also wrap between two wide characters. A Latin word is never split.

**The fit ladder.** Each diagram type tries its layouts in order, and draws the first one the validator accepts:

```mermaid
flowchart LR
  N[Natural spacing] -->|no fit| T[Tighter gaps]
  T -->|no fit| W[Wrapped labels]
  W -->|if applicable| R[Horizontal graph turned vertical]
  R -->|if applicable| K[Keys with full text in a legend]
  K -->|no fit| S[Show the source]
```

This is the shared graph ladder, with conditional steps. The exact ladders are:

| Type | Steps, in order |
|---|---|
| Flowchart | `natural` → `tight` → `wrap` → `lrToTd` only for `LR`/`RL`; no keys |
| State, class, ER | `natural` → `tight` → `wrap` → `lrToTd` for `LR`/`RL` → `keyed` for supported keyable items |
| Sequence | `natural` → `tight` → `wrap` |
| Mindmap | `natural` → `compact` → `wrap` → `outline` |
| Gantt | `natural` → `keyed` → `keyedWrap` |
| Pie | `natural` → `wrap` |
| Git graph | `natural` → `wrap` |
| Timeline, `LR` or default | `natural` → `tight` → `wrap` → `lrToTd` |
| Timeline, `TD` | `natural` → `wrap` |
| Journey | `natural` → `wrap` → `oneActor` |
| XY chart, vertical or default | `natural` → `horizontal` → `wrap` |
| XY chart, horizontal | `natural` → `wrap` |
| Quadrant | `natural` → `keyed` |

Graphs and sequence diagrams try wrapping at 24, 20, 16, 12 and 8 columns. Mindmap uses those widths too, then tries an outline. Graph `lrToTd` is the fallback for a graph that cannot draw left to right: it turns `LR` into `TB` (top-down) and `RL` into `BT`, and draws it the way a top-down graph draws, natural spacing first, then tight, then wrapped. It runs only when no step can draw the graph left to right, the rescue included, and then gets a full rescue of its own, so a graph that draws top-down draws. Graph `keyed` also turns horizontal layouts vertical, after `lrToTd`. Other charts use their own available-width calculations, not that universal wrap-width list.

Keys replace eligible text in place and keep the full text in a legend: state notes; class notes and relation labels; ER comments and relation labels; gantt timings; quadrant point labels. `keyedWrap` also wraps gantt task names. Journey's `oneActor` gives each actor a separate row, and XY's `horizontal` turns a vertical plot sideways. Every ladder ends in the source when no drawing passes validation.

## Uninstall

Remove the plugin, then the marketplace:

```sh
claude plugin uninstall mermaid-tty@mermaid-tty
claude plugin marketplace remove mermaid-tty
```

To keep it installed but stop it, run `claude plugin disable mermaid-tty@mermaid-tty`; `claude plugin enable mermaid-tty@mermaid-tty` turns it back on. To read sources for a while, `/mermaid-tty source` is enough.
