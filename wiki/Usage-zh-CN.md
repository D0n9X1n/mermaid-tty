# 用法

[英文版](Usage)

本页介绍 mermaid-tty 的安装、适用界面、支持的图表、源码查看、`/btw` 回答的绘制和回答中的提示、回退原因、宽度计算和卸载方法。

## 安装

mermaid-tty 需要 Claude Code 2.1.287 或更高版本，目前在 2.1.326 上测试。查看版本：

```sh
claude --version
```

先添加插件市场，再安装插件：

```sh
claude plugin marketplace add D0n9X1n/mermaid-tty
claude plugin install mermaid-tty@mermaid-tty --config theme=nord
```

启动新的 Claude Code 会话即可使用。插件没有运行时依赖，也不需要构建；会话开始时会注册 `/mermaid-tty` 命令。

更新时，运行 `claude plugin update mermaid-tty@mermaid-tty`，然后重启 Claude Code。

## 平台与终端

mermaid-tty 支持 Windows、macOS 和 Linux。`core/` 与 `hooks/` 中的运行时代码不依赖特定操作系统；CI 在三个系统上运行检查和真实 Claude Code 端到端测试。测试框架在 Windows 上使用 ConPTY，在 macOS 和 Linux 上使用 tmux；普通用户无需安装测试框架或其依赖。

插件只在 Claude Code 的 CLI 终端中工作。在桌面应用、`-p` 运行或 SDK 中，回复不经修改，保留该界面自己的显示方式，mermaid-tty 也不做任何工作：不生成图片，不写临时文件。

**终端。** mermaid-tty 不直接向终端写入内容，而是将带样式的文字交给 Claude Code 显示。因此，它适用于 Claude Code 支持的终端，包括 Windows Terminal、macOS Terminal、iTerm2、Ghostty 和 Linux 终端。

**颜色。** `default` 使用 Claude Code 主题颜色；精选配色使用固定的 24 位十六进制颜色。Claude Code 按终端支持的色深显示：

- 真彩色终端设置 `COLORTERM=truecolor` 时，显示精确颜色。
- 256 色终端使用 256 色代码。
- 在 tmux 中，Claude Code 默认限制为 256 色，除非设置 `CLAUDE_CODE_TMUX_TRUECOLOR=1`。

如果配色在终端中不合适，可以换一种，或使用不带颜色的 `mono`。详见[配置与主题](Configuration-and-Themes-zh-CN)。

**字体。** 使用覆盖制表符号区块（U+2500 至 U+257F）及 `►`、`◄`、`▲`、`▼`、`◇`、`●`、`◉` 的等宽字体。对于 CJK 标签，字体或回退字体需要将 CJK 字符显示为两列宽。

大多数制表符号，以及 `▲`、`▼`、`◇`、`●`，属于东亚宽度不明确的字符（Ambiguous）。mermaid-tty 将它们计为一列。如果终端启用了“将宽度不明确字符显示为宽字符”的设置，请关闭，否则连线可能无法对齐。

## 绘制图表

满足以下条件时，mermaid-tty 会绘制代码块：

- 开始围栏使用至少三个反引号或波浪号，缩进最多三个空格，信息字符串为 `mermaid`，不区分大小写，例如 `Mermaid`。
- 结束围栏使用相同字符，长度不短于开始围栏。
- 代码块不嵌套在更长的代码围栏中。

只绘制已闭合的代码块。尚未闭合的代码块保持普通文本；图表周围的正文仍由 Claude Code 正常显示。

图表类型由代码块中去掉 frontmatter 和 `%%` 注释行后的第一行决定。mermaid-tty v1 绘制以下 13 种类型：

| 图表 | 首行关键字 |
|---|---|
| 流程图 | `flowchart`、`graph`；可跟 `TD`、`TB`、`BT`、`LR` 或 `RL` |
| 时序图 | `sequenceDiagram` |
| 状态图 | `stateDiagram`、`stateDiagram-v2` |
| 类图 | `classDiagram`、`classDiagram-v2` |
| 实体关系图（ER） | `erDiagram` |
| 思维导图 | `mindmap` |
| 甘特图 | `gantt` |
| 饼图 | `pie`，可跟 `showData`，然后可跟 `title <text>` |
| Git 提交图 | `gitGraph`、`gitGraph:`、`gitGraph LR:`、`gitGraph TB:` 或 `gitGraph BT:` |
| 时间线 | `timeline`，可跟 `LR` 或 `TD` |
| 用户旅程图 | `journey` |
| XY 图 | `xychart`、`xychart-beta`；可跟 `vertical` 或 `horizontal`。数值行显示 Mermaid 以柱高和折线点位置表示的数值，与 `showDataLabel` 的取值无关。 |
| 象限图 | `quadrantChart` |

首行关键字区分大小写。其他首行形式（包括 `flowchart-elk`）显示源码。

只有所有语句都属于该类型支持的子集时才绘图。任何一条语句不受支持，整个代码块都会显示源码：mermaid-tty 从不只绘制图表的一部分。

- 只有该类型解析器接受的样式、交互和无障碍语句才会被忽略。例如，流程图接受 `classDef`、`class`、`:::`、`style`、`linkStyle`、`click`、`accTitle` 和 `accDescr`；类图中的 `class` 则不会被忽略。颜色由插件主题决定。
- frontmatter 中受支持的 `title:` 会作为加粗标题显示在图表上方。

**已知限制。** frontmatter 扫描器只读取严格的 YAML 子集，不支持任意 YAML。配置支持嵌套映射和单行标量，不支持列表、流式集合、锚点或多行值。加引号会将值变成字符串，并不等价于原来的数值配置。配置也不是任意调整终端布局的接口。来自 frontmatter 或指令的配置项，只有在允许列表中才会绘制：mermaid-tty 支持的设置（`gitGraph.mainBranchName`、`gitGraph.mainBranchOrder`、`mindmap.colorBy`、`timeline.disableMulticolor`、`htmlLabels: true`），与已绘制效果相同的 Mermaid 设置（`gitGraph.showBranches: true`、`gitGraph.showCommitLabel: true`、取值为 `true` 或 `false` 的 `xyChart.showDataLabel`），以及经 Mermaid 12.2.0 验证只改变像素的设置：`theme`（Mermaid 的五个主题之一）、`logLevel`、`markdownAutoWrap`、取值 0.5 至 1 的 `pie.textPosition`、取值 500 至 2000 的 `quadrantChart.chartWidth` 与 `chartHeight`，以及取值 `0.5px` 至 Mermaid 默认值 `2px` 的 `themeVariables.pieStrokeWidth` 与 `pieOuterStrokeWidth`。其他设置、类型不符或超出范围的值会以 `config:<key>` 回退，包括 `wrap`；会改变 Mermaid 断字位置的字号与字体；所有颜色，因为任何颜色都可能与其上下层颜色相同而遮住文字；文字大小，因为 `0px` 会隐藏文字；换行宽度；以及所有 `sequence.*` 几何设置。

Git 提交图使用竖直分支泳道：`LR` 和 `TB` 的时间向下，`BT` 的时间向上。自动生成的提交 id 不显示；显式 id、消息和标签会显示。cherry-pick 使用 `◎` 和标签（默认 `cherry-pick:<id>`），不会画一条回到来源提交的连线。如果分支或合并的泳道会让人误认提交间的连接，就会回退。

围栏扫描器仅将 LF、CRLF 和单独的 CR 视为换行，不识别 Unicode 行分隔符。结束围栏最多缩进三个空格，后面只能有空格或制表符。开始围栏有缩进时，按 CommonMark 的读法，每个正文行去掉这段缩进；若有正文行开头有空格但少于这段缩进，或缩进范围内有制表符，代码块保持纯文本，因为各 Markdown 渲染器对这样的正文读法不同。在列表项本行开始的围栏（如 `- ```mermaid`）保持纯文本，但会读到其结束围栏或列表项结束为止，所以它之后的图表仍会绘制。列表项内的围栏在列表项结束处结束，即第一个缩进小于列表项文字、且不是其段落延续的行；已闭合的围栏会绘制。只有按 CommonMark 读法确定是代码块时，图表才会绘制。若回复中出现扫描器不能精确跟踪的 Markdown，例如可跨越空行的 HTML 块（`<pre>`、注释）、列表项内的块引用、引用的惰性续行，或可能属于也可能不属于表格的行，回复中之后的图表都保持源码。以块级标签（如 `<details>`）或独占一行的其他标签开头的 HTML 块在下一个空行处结束，其后的图表会绘制。`<https://example.com>` 之类的自动链接不是 HTML。带块引用前缀或缩进四个空格的围栏不会被识别为图表围栏。

## 查看源码

`/mermaid-tty` 命令切换回复中图表的显示方式：

| 命令 | 效果 |
|---|---|
| `/mermaid-tty source` | 将所有图表显示为 Mermaid 源码，屏幕上已有的回复也会重绘。 |
| `/mermaid-tty diagram` | 恢复图表显示；终端能显示图片时绘制为图片（见下文“图片”）。 |
| `/mermaid-tty text` | 以文本绘制图表，即使终端能显示图片。 |
| `/mermaid-tty` | 报告当前模式：`mermaid-tty mode: diagram`、`mermaid-tty mode: source` 或 `mermaid-tty mode: text`。 |
| `/mermaid-tty images auto` | 在检测到能显示图片的终端中绘制图片（见下文“图片”）。这是默认设置。 |
| `/mermaid-tty images on` | 不检查终端，直接绘制图片，适用于检测无法识别的终端。 |
| `/mermaid-tty images off` | 从不绘制图片；图表模式以文本绘制。 |
| `/mermaid-tty images` | 报告图片设置：`mermaid-tty images: auto`、`on` 或 `off`。 |
| `/mermaid-tty theme <name>` | 立即改用该主题绘制，并保存为 `theme` 选项：`default`、`nord`、`dracula`、`gruvbox`、`solarized` 或 `mono`。见[配置与主题](Configuration-and-Themes-zh-CN)。 |
| `/mermaid-tty theme` | 报告当前主题，例如 `mermaid-tty theme: nord`。 |
| `/mermaid-tty direction LR\|TB\|off` | 设置要求 Claude 编写流程图时使用的方向，并保存为 `direction` 选项。它不改变图表的绘制方式。见[配置与主题](Configuration-and-Themes-zh-CN)。 |
| `/mermaid-tty direction` | 报告方向设置，例如 `mermaid-tty direction: LR`。 |
| `/mermaid-tty crossings on\|off` | 用颜色区分交叉的连线，或让所有连线保持主题自身的颜色，并保存为 `crossings` 选项。详见[配置与主题](Configuration-and-Themes-zh-CN)。 |
| `/mermaid-tty crossings` | 报告交叉连线设置，例如 `mermaid-tty crossings: on`。 |
| `/mermaid-tty size full\|compact` | 以原始大小或紧凑大小（约为原始的四分之三）显示图表图片，并保存为 `size` 选项。详见[配置与主题](Configuration-and-Themes-zh-CN)。 |
| `/mermaid-tty size` | 报告图片大小，例如 `mermaid-tty size: compact`。 |

参数是一个单词，或 `images`、`theme`、`direction`、`crossings`、`size` 加一个设置，不区分大小写。其他输入会返回 `usage: /mermaid-tty [source|diagram|text|images [auto|on|off]|theme [default|nord|dracula|gruvbox|solarized|mono]|direction [LR|TB|off]|crossings [on|off]|size [full|compact]]`。模式在本次会话内有效。图片设置、主题、交叉连线设置和图片大小立即生效，重绘屏幕上的回复，并与方向设置一样在会话之间保留，因此都无需重启。源码模式下，所有回复原样交给 Claude Code 显示。

无论处于哪种模式，`/copy` 都复制 Mermaid 源码。mermaid-tty 只改变显示方式，存储的回复保留完整源码。

ctrl+o 不负责将图表切换成源码。要查看源码，请运行 `/mermaid-tty source`。

## 旁支提问

`/btw <问题>` 在不打断 Claude 的情况下提一个旁支问题。Claude Code 自带的 `/btw` 在它自己的面板里显示回答，插件无法在其中绘图，图表只能显示为源码。在终端会话中，改由 mermaid-tty 回答 `/btw`：

- 提问方式与 Claude Code 的 `/btw` 相同：基于本会话自己的对话、不使用工具、一次性回答。Claude 正在工作时，回答基于 Claude 上一次已完成请求时的对话。
- 会话若还没有发出过自己的请求，例如刚用 `--continue` 或 `--resume` 恢复的会话，或第一条回复尚未完成的会话，就没有这样的请求可用。此时 mermaid-tty 把对话本身作为背景发给模型，从上一次压缩开始：保留最新的轮次，最多约 50,000 个 token，每个工具调用及其结果截短到 2,000 个字符。这样的回答没有可用的缓存，比共享 Claude 请求的回答更贵。会话中还没有任何对话时，只发送问题本身，模型凭自身知识回答，与 Claude Code 的 `/btw` 在这种情况下的做法相同。回答达到 8,192 个 token 的上限时，结尾会注明已被截断。
- 回答期间，Claude Code 将该命令显示为正在运行。此时发送的提示会排队，等回答显示后再运行。
- 回答显示在对话末尾一个带边框的独立行中，宽度与对话区相同，全屏时也是如此：先是变暗的问题，再是回答。回答中的图表像回复中一样绘制，其余文字按 Markdown 显示。在这一宽度下无法绘制的图表与回复中一样显示源码。
- 不向对话添加任何内容：Claude 看不到这个问题，也看不到回答；对话记录文件不保存这一行，因此 `--continue` 和 `--resume` 不会恢复它。
- 每个 `/btw` 都有自己的一行，随对话一起滚动。在更新的 `/btw` 之后才返回的旧回答会被丢弃。mermaid-tty 在整个对话期间保留每个回答，以便绘制它的行；`/clear` 后不再保留。
- Claude Code 2.1.313 及更早版本无法放置这样的行。在这些版本中，回答显示在名为 `btw` 的窗格中，位于提示符上方，全屏时停靠在对话旁；Claude Code 让这个窗格最多占窗口宽度的 45%，因此较宽的图表会显示源码。按 Esc 或点击关闭标记可关闭窗格，新的 `/btw` 会替换窗格中的回答。

以下情况改由 Claude Code 自带的 `/btw` 处理，就像没有安装 mermaid-tty：源码模式、不在终端、没有问题、回答失败或为空，问题和回答合计超过 99,000 个字符（插件的任何一次绘制都无法完整容纳，即使显示为源码也不行；Claude Code 的 `/btw` 会重新提问），以及行和窗格都无法显示。会话刚启动、Claude Code 尚未加载 mermaid-tty 的钩子时发出的 `/btw`，也由 Claude Code 自带的 `/btw` 处理。回答期间按 Esc 会取消提问。mermaid-tty 的回答没有自带面板的历史、复制和分叉按键。

### /btw 回答期间

mermaid-tty 回答 `/btw` 期间，提示符下方的状态行显示 `mermaid-tty: answering /btw…`。插件名和 ⚠ 标记由 Claude Code 加在这一行上。回答显示、交给 Claude Code 自带的 `/btw`，或被取消后，这一行随即消失。新的 `/btw` 会接管这一行；之后才返回的旧回答不会动它。新会话、`/clear` 和插件重新加载后，都不会留下这一行。状态行是尽力而为的：另一个扣住 Claude Code 状态调用的插件可能让它在不该显示时显示，或在该显示时消失（见[架构](Architecture-zh-CN)）。当没有 `/btw` 正在回答时，mermaid-tty 会在每个 `/btw` 结束时以及会话结束时再发送一次清除，但被扣住更久的显示仍可能在这之后才出现。下面的标记没有这一限制。

也可以改由自定义状态栏显示同样的提示。设置 `MERMAID_TTY_BTW_STATUS=file`，例如写在 Claude Code `settings.json` 的 `env` 中，状态栏命令也会继承它。此时 mermaid-tty 不再显示自己的状态行，提示只出现一次，并改为写一个标记文件：

- **路径：** `$HOME/.cache/mermaid-tty/btw-<session_id>`，其中 `<session_id>` 是状态栏 JSON 输入中的 `session_id`。文件位于你自己的主目录下，其他用户无法在 mermaid-tty 写入的位置放置链接。
- **Id：** 只有小写 id（`[a-z0-9_-]+`，Claude Code 的 id 就是这样）才有标记。状态栏在打开文件之前必须拒绝其他任何 id：在不区分大小写的磁盘上（例如 macOS），`btw-OTHER` 和 `btw-other` 是同一个文件，因此大写 id 可能读到另一个会话的标记。用大写 `--session-id` 启动的会话改为显示状态行。
- **内容：** 回答 `/btw` 期间为 `1`，结束后为空。mermaid-tty 无法删除文件，因此结束后标记会作为空文件留下。
- **过期：** 只有内容为 `1` 且在 300 秒内修改过的标记才算有效。这样，会话崩溃后留下的标记，或未能清空的标记，最多五分钟后就不再显示。它的修改时间也就是回答开始的时间。
- **刷新：** 状态栏会在 Claude Code 的事件发生时重新运行，并且每隔 `refreshInterval` 秒运行一次。`/btw` 不会产生回复，因此请把 `refreshInterval` 设为 1 或 2，回答期间才能看到提示。

标记无法写入时，改为显示状态行。在 Windows 上，此开关不起作用，提示始终是状态行，因为在那里运行状态栏的 Git Bash 对主目录的写法与 mermaid-tty 不同。新会话开始时，如果磁盘上有本会话的标记，会将其清空，即使开关已关闭。开关关闭时不会写入标记。

## 图片

在能显示像素的终端里，mermaid-tty 可以把图表绘制成 Mermaid 自身渲染的图片。需要同时满足：

- **kitty、Ghostty 或 SonicTerm**，并直接运行：`TERM` 为 `xterm-kitty` 或 `xterm-ghostty`，或 `TERM_PROGRAM` 为 `SonicTerm` 且 `TERM` 为它设置的 `xterm-256color`，且不在 tmux、screen 或 Zellij 中，它们不传递像素。对于 SonicTerm，mermaid-tty 还会用 `ps` 列出进程，确认持有当前会话终端的是 SonicTerm 自己的可执行文件（`sonicterm-mac` 或 `sonicterm`），因此从 SonicTerm 内部启动的其他终端即使保留了这两个变量也不算。在 Windows 上只有 SonicTerm 算数：`TERM_PROGRAM` 必须为 `SonicTerm`，mermaid-tty 用 PowerShell 列出进程，确认承载当前会话控制台的是 `sonicterm-windows.exe`。从 kitty 或 Ghostty 内部启动的其他终端同样不算。
- PATH 上有 **mermaid-cli** 11 或 12：`npm i -g @mermaid-js/mermaid-cli` 会安装 `mmdc`。mermaid-tty 不内置它，因此插件仍然没有依赖。

新图表先以文本绘制。`mmdc` 在后台逐个渲染，完成后回复会带着图片重绘。图片使用你的 mermaid-tty 主题绘制：精选配色使用其颜色并铺满其背景；`default` 使用与 Claude Code 主题匹配的 Mermaid 深色或浅色主题，背景透明（见[配置与主题](Configuration-and-Themes-zh-CN)中的“图片”）。图片以 `securityLevel: strict` 渲染，按 `size` 选项的大小显示（默认紧凑），且不宽于可用列宽。

只有 mermaid-tty 能解析的图表才会变成图片，因此图片不会显示文本渲染器拒绝的类型或语句，例如 HTML 标签、图标或图片节点。已解析但过宽、无法以文本绘制的图表，可以显示为图片。`mmdc` 运行的 Chromium 没有任何网络访问（包括本机回环），因此图表无法让它获取任何内容。每个图表在一个会话中，对每个主题和终端宽度最多渲染一次：如果图片缓存将其丢弃，它会回到文本绘制。`/clear` 之后，新的图表仍会显示为图片。

以下情况保留文本绘制（文本渲染器无法绘制时显示源码）：

- 终端不是上述之一；
- 插件主题为 `mono`，或主题为 `default` 且 Claude Code 主题既非深色也非浅色；
- mermaid-tty 无法解析该图表，或其源码超过 Mermaid 的上限 50,000 个字符；
- 源码含有纯文本 `title` 以外的 frontmatter、`%%{` 指令、`style`、`classDef`、`linkStyle`、`class`、`cssClass`、`click`、`link`、`call`、`callback`、`href`、`accTitle` 或 `accDescr` 语句、`#hex`、`rgb()` 或 `rgba()` 以外的时序图 `rect` 或 `box` 颜色、`#117;` 这样的实体、普通空格和制表符以外的空白、控制字符，或任何可能指向 URL 或文件的内容（如 `url(`、`http:`、`file:`、`//` 或反斜杠）；
- Mermaid 为它绘制的 SVG 使用了 Mermaid 自身图表所用固定集合以外的元素或属性，或引用了自身以外的任何内容（mermaid-tty 先渲染 SVG 并检查，再生成图片）；
- `mmdc` 缺失、失败、超过 30 秒，或生成的图片超过 2 MiB、高于 255 行，或在可用宽度下过宽而无法阅读。

每张图片都在系统临时文件夹中自己的 `mermaid-tty.<token>.XXXXXX` 文件夹里渲染，完成后立即删除。终端会话结束时，mermaid-tty 还会删除渲染仍占用的文件夹；会话开始或结束时，会清除崩溃的会话遗留的、超过十分钟的 `mermaid-tty.*` 文件夹。会话关闭后，磁盘上不会留下任何图片文件。

`claude --debug` 会记录未使用图片的原因。运行 `/mermaid-tty text` 可在本次会话中保留文本绘制，运行 `/mermaid-tty images off` 可在所有会话中保留；`/mermaid-tty diagram` 和 `/mermaid-tty images auto` 重新启用图片。`/mermaid-tty images on` 跳过终端检查，适用于能显示 kitty 图形但不在上述列表中的终端；其他条件仍然适用，无法显示图片的终端会显示空白或替代文本。`/copy` 仍然复制源码。

在 tmux 或 RMUX 中显示图片需要 `bin/claude-tmux.py`，它随插件提供，在 macOS 和 Linux 上用 Python 3.9 或更高版本运行（需要 POSIX pty；Windows 上的 RMUX 不需要启动器，见下文）。Claude Code 在 [anthropics/claude-code#100146](https://github.com/anthropics/claude-code/issues/100146) 中跟踪由它自己包裹这些命令。Claude Code 在其中发送的 kitty 图像命令（`ESC _ G …`）未经包裹，会被多路复用器丢弃。该启动器在 pty 中运行 `claude`，在 Claude Code 自身的输出中把每条命令改写为 `ESC P tmux; … ESC \`（内部 ESC 加倍），因此按顺序写出。只有当 `$TMUX` 已设置、窗格实际生效的 `allow-passthrough`（`#{allow-passthrough}`）为 `on` 或 `all`、标准输入和输出都是终端、且底层终端为 kitty、Ghostty 或 SonicTerm（tmux 3.3 及以上版本根据所连接客户端的 XTVERSION 报告为 `#{client_termtype}`；RMUX 不保存该信息，则取会话的 `TERM_PROGRAM`，且仅当该会话自身的 `update-environment` 包含它时才采信）时才包裹。此时它设置 `CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1` 和 `MERMAID_TTY_TMUX_IMAGES=1`，后者让 mermaid-tty 的 `auto` 设置在 tmux 中显示图片；否则原样运行 `claude`。安装方法：`set -g allow-passthrough on`，写入 `~/.tmux.conf`，RMUX 则写入 `~/.rmux.conf`（RMUX 还需在其中加入 `set -ga update-environment TERM_PROGRAM`），以及 `alias claude='python3 ~/.claude/plugins/marketplaces/mermaid-tty/bin/claude-tmux.py'`。它只改写单独出现的 kitty 命令，不改写位于其他控制字符串内或已包裹的命令，超过 8 MiB 的命令原样传递。它把 SIGTERM、SIGHUP 和 SIGINT 转发给 Claude Code，在终端输入结束时向其发送挂断信号，随其挂起（Ctrl-Z）并在 `fg` 后恢复，还原终端设置，并以 Claude Code 的退出方式退出。同时连接多个客户端，或从另一个终端重新连接后，请重新启动 Claude Code：启动器在启动时做出判断。screen 和 Zellij 保留文本。`/mermaid-tty images on` 会跳过 mermaid-tty 自身的检查，但没有启动器时多路复用器仍会丢弃图像命令，图片位置保持空白；在这种情况下请使用 `auto`。

在 Windows 上，RMUX 会自行把 Claude Code 的 kitty 命令转发给 SonicTerm，因此不需要启动器，但前提是 RMUX 服务器用 OpenConsole 的 `conpty.dll` 承载该窗格。RMUX 0.10.0 用 Windows 内置的 ConPTY 承载每个窗格，而它会丢弃这些命令，因此其窗格保留文本。经过构建、会从其旁边的 `conpty` 文件夹加载 `conpty.dll` 与 `OpenConsole.exe`（从 SonicTerm 自己的 `conpty` 文件夹复制）的服务器会传递这些命令；[SonicTerm](https://github.com/D0n9X1n/SonicTerm) wiki 的“终端复用器”页面说明了如何查看哪个控制台运行时承载某个服务器的窗格。然后在 `%USERPROFILE%\.rmux.conf` 中设置 `set -g allow-passthrough on`，重启 RMUX 服务器，并在设置了 `MERMAID_TTY_TMUX_IMAGES=1` 和 `CLAUDE_CODE_FORCE_TERMINAL_IMAGES=1` 的窗格中启动 Claude Code。只为 SonicTerm 中这样的窗格设置它们：在其他地方图像命令会被丢弃，图片位置保持空白。以上在 Windows 11 上用这样构建的 RMUX 0.10.0、SonicTerm 1.4.3 和 mermaid-tty 1.1.4 检查过。

## 回退

无法准确绘制时，mermaid-tty 原样显示代码块，不会给出残缺或近似的图。以下情况会回退：

- 首行指定了不支持绘制的类型；
- 语句超出支持的子集，或无法解析；
- frontmatter 之后任意位置出现 `%%{`，即使在注释或引号内；但独占一行、设置项都在配置允许列表中的 `%%{init: …}%%` 或 `%%{initialize: …}%%` 指令除外；或双引号外出现行内 `%%`；
- frontmatter、标题或配置不在扫描器支持的子集内，或某个配置项不在允许列表中（见“已知限制”）；
- 标签或标题包含不同终端可能显示为不同宽度的字符；
- 所有适配步骤都无法满足终端宽度，或所有绘制结果都未通过校验；
- 回复的图表和文字合计超过 90,000 个字符或 15,000 个元素。Claude Code 最多绘制一次绘制中的 100,000 个字符，其余部分会被丢弃；超过 20,000 个元素的绘制则完全不显示。因此这样的回复会完整显示源码，其中的每个图表都是如此。`/btw` 回答还会计入它的问题。

有些功能按设计始终回退，因为终端无法按 Mermaid 的方式显示：`fa:` 图标通过 SVG 或 Font Awesome CSS 显示，`$$…$$` 数学公式需要排版，`htmlLabels: false` 遵循不同的文本规则。图表词法分析器拒绝的空白字符，例如 pie 或 gitGraph 中不带引号的不换行空格，在 Mermaid 中同样会报错。

回退原因不会显示在界面上。要查看原因，请以调试模式启动 Claude Code：

```sh
claude --debug
```

每次未命中缓存的回退都会向调试日志写入 `mermaid-tty fallback: <reason>`。使用 `claude --debug-file <path>` 指定日志文件。结果按源码、宽度、主题和交叉线设置缓存；条目被淘汰或启动新会话后，会再次记录原因。

原因码可能带源码行号后缀，如 `html:3`。行号从围栏正文第一行开始，包含 frontmatter。下表将相关原因归为一组。

| 原因码 | 含义 |
|---|---|
| `unknown-type`、`fallback:<keyword>`、`disabled:<type>` | 未知首行关键字、明确只显示源码的关键字，或不支持的图表类型。 |
| `header`、`syntax`、`syntax:<line>` | 首行形式无效（包括 `sequenceDiagram` 之后还有文字），或语句超出支持的子集。 |
| `directive` | frontmatter 之后出现的 `%%{` 不是独占一行、设置为严格 JSON 的 `init` 或 `initialize` 指令（不得含 `null`、数组、空对象或 `config` 键），或双引号外出现行内 `%%`；或流程图、ER 图、类的 `{ }` 中只有 `%%` 的行，以及 gantt、journey、timeline 首行之前只有 `%%` 的行：Mermaid 要求 `%%` 后至少有一个字符才视为注释。 |
| `frontmatter`、`title`、`repeat:<line>`、`repeat:header` | 不支持的 YAML 或标题形式，或标题、id、声明重复。 |
| `config:htmlLabels` | 除取值为布尔值 `true` 的 `htmlLabels` 或 `flowchart.htmlLabels` 外的任何 `htmlLabels` 设置；Mermaid 的非 HTML 标签采用不同的文本规则。 |
| `config:<key>` | 不在允许列表中的配置项（包括 `%%{wrap}%%` 设置的 `wrap`）、Mermaid 不接受的值类型、不支持的类似数值的配置标量，或无效的 gitGraph 主分支名称或顺序。 |
| `empty`、`root:<line>`、`blank:<line>`、`label-blank-line` | 缺少内容、出现第二个思维导图根节点，或该类型无法保留的空标签或空行。 |
| `entity` | Mermaid 会解码实体或内部实体标记，而不是原样显示。 |
| `html` | 无法在该字段中重现标记、净化、转义或换行效果。 |
| `markdown-string`、`markdown` | Mermaid 会显示粗体和斜体以外的 Markdown：反引号包裹的 `@{ label }`、转义、代码片段、同种样式的嵌套，或不绘制强调的位置（类名、注解或成员，ER 实体名，状态图复合状态标题）中的强调。 |
| `icon`、`math`、`newline` | Mermaid 会替换图标、渲染数学公式，或在 mermaid-tty 不画换行的位置（如子图标题）将字面的 `\n` 转为换行。流程图节点或连线标签中的字面 `\n` 会像 Mermaid 一样画成换行。 |
| `whitespace` | 图表词法分析器不接受的空白，例如饼图或 gitGraph 中引号外的不换行空格。 |
| `unsupported-char U+XXXX` | 该字符在终端中的宽度不可靠，详见“宽度与 CJK”。 |
| `generic` | ER 实体标签或属性列中的 `~...~` 被 Mermaid 显示为 `<...>` 后会拼出 `<br>`。其他 `~...~` 在 Mermaid 显示为 `<...>` 的位置画成 `<...>`，其余位置原样显示。 |
| `id-collision`、`id-clash` | id 与节点、边框或内部生成的所有者 id 冲突。 |
| `unclosed-subgraph`、`unclosed-frame`、`cluster-edge` | 块未闭合，或图布局无法放置指向簇的连线。 |
| `invisible-label` | 无法忠实显示不可见流程图连线上的标签。 |
| `style` | 流程图的 `style` 指向没有任何语句声明的 id，例如子图的标题。Mermaid 会为它添加一个节点。 |
| `scope:<line>`、`mark-label:<line>` | 状态跨越不兼容的作用域，或给特殊状态标记添加了描述。 |
| `semicolon`、`hash` | 状态图文本中的分号，或时序图 id、别名、标题、分组框标签中的井号，或 `#9829;` 这样的实体，会被解析为其他含义。时序图语句在 `;` 处拆分，消息、注释和条件文本在 `#` 处结束，与 Mermaid 一致。 |
| `keyword`、`id`、`create`、`destroy`、`destroyed`、`inactive`、`undeclared` | 时序图消息或注释使用了关键字，或后跟空格的数字（Mermaid 会拒绝）；或不支持的生命周期或激活用法；或只出现在 `activate`、`deactivate`、`destroy` 中的 id（Mermaid 会失败）。`participant end`、`participant 42` 这样的声明可以绘制。 |
| `box-color`、`box-split`、`empty-box`、`autonumber` | 不支持的时序图分组框声明或分组（包括以 `currentColor`、CSS 全局关键字或 `Canvas`、`Menu` 等系统颜色开头的标签，浏览器会将其读作颜色），或自动编号的起始值、步长或显示的编号不是安全整数。重新开始编号和 `autonumber off` 可以绘制。 |
| `box-frame` | 在含 `box` 的时序图中，Mermaid 可能以不同方式绘制的框（`rect`、`loop`、`alt` 等）：跨越分组框边框、覆盖其内容未涉及的生命线，或边缘取决于文字宽度（自消息、位于单条生命线上或旁边的注释、`create` 或 `destroy`、深层嵌套）。完全位于一个分组框内或与所有分组框分离的框可以绘制。 |
| `frame-extent` | 在不含 `box` 的时序图中，会覆盖 Mermaid 的框未覆盖的生命线的框（`rect`、`loop`、`alt` 等），或其靠近另一条生命线的边缘取决于文字宽度（自消息的左侧、位于生命线旁的注释、`create` 或 `destroy`）。 |
| `branch:<line>`、`checkout:<line>`、`merge:<line>`、`pick:<line>` | 无效的 gitGraph 分支操作、合并或 cherry-pick。 |
| `link-ambiguous` | gitGraph 分支或合并会看起来连接了错误的提交。 |
| `section-empty`、`section-repeat`、`empty-section`、`section:<line>` | 甘特图分区为空或重复，时间线分区为空，或时间线混用了有分区和无分区的时段。 |
| `ref:<line>`、`start:<line>`、`date:<line>`、`order:<line>`、`ref-order:<line>`、`cycle` | 甘特图的引用、开始时间、日期、顺序或循环时间依赖无法按 Mermaid 的方式解析。 |
| `format-token`、`format-ymd`、`axis-format` | 不支持的甘特图日期或坐标轴格式。 |
| `domain`、`domain:<line>`、`length`、`series` | 图表范围或数值无效、数据长度不匹配，或系列数量不受支持。 |
| `too-wide`、`row-too-wide`、`word-too-wide` | 图表或不可拆分的词无法放入当前宽度。 |
| `route-conflict`、`key-collision` | 找不到无歧义的路径，或象限图中的短键会冲突。 |
| `bad-columns`、`columns-mismatch`、`step`、`unregistered:<type>`、`internal-error` | 宽度无效或内部集成错误，并非普通的不支持语法。 |

**绘图会产生误导。** 以下校验失败意味着即使源码能够解析，也不能安全地显示绘图结果。校验关卡详见[架构](Architecture-zh-CN)。

| 原因码 | 含义 |
|---|---|
| `label-missing`、`label-dup`、`label-misplaced`、`label-unbound` | 文字缺失、重复、错位，或脱离了所属节点或行。 |
| `emphasis` | 非文字单元格被标记为粗体或斜体。 |
| `edge-disconnected`、`end-misplaced`、`head-extra`、`head-on-junction`、`line-dangling` | 连线、端点或箭头缺失、错位、多余或有歧义。 |
| `crossing-ambiguous`、`merge-ambiguous`、`line-glyph` | 交叉、合并路径或线条字形会暗示错误的连接或线型。 |
| `overwrite`、`frame-broken`、`node-outside-frame`、`edge-outside-frame`、`edge-crosses-frame` | 单元格冲突、边框未闭合、节点画在其所属子图边框之外、内部连线越出了所属边框，或连线穿过了与其两端都无关的边框（或多次穿过同一边框）。 |
| `label-not-adjacent`、`end-label`、`note-unbound`、`lifeline-unbound` | 连线标签、基数、注释或生命线没有绑定到正确对象。 |
| `bar`、`bar-misplaced`、`bar-stray` | 条形的长度、位置或所有者错误。 |
| `member`、`member-unlisted`、`member-outside`、`member-misplaced` | 类成员或 ER 属性缺失、未声明、越出节点框，或位于错误的行列。 |
| `key-missing`、`key-dup`、`key-mismatch`、`key-unbound`、`key-unplaced`、`key-adjacent`、`key-stray`、`key-class`、`key-partial` | 图例短键缺失、重复、错误、脱离对象、错位、视觉上粘连、多余或使用不一致。 |
| `order-broken`、`glyph-wrong`、`glyph-misplaced` | 事件顺序、具有语义的标记或其位置发生变化。 |

如果遇到 `internal-error`，请附上图表源码，到 [GitHub 仓库](https://github.com/D0n9X1n/mermaid-tty)报告。

**不同字段有不同的文本规则。** 规则以 Mermaid 12.2.0 的实际显示结果为准，而不只是以能否解析为准，均在 Chrome 中以 `securityLevel: strict` 核对：

- HTML 类字段拒绝 Mermaid 会解码、删除或改写的实体引用和标记。普通的 `Q&A`、`Q & A` 和 `a < b` 可以保持原样；HTML 标签中的 `a<b` 则不行。其他图表拒绝 Mermaid 的 `#name;`、`#123;` 实体及内部实体标记。流程图标签把十进制编码（如 `#35;`、`#9829;`）和 Mermaid 会显示的名称（如 `#quot;`）画成对应字符；未知名称、控制字符或空白编码，以及解码后成为标记的编码仍会回退。
- 流程图把 `A <-- text --> B`（以及 `<-. .->`、`<== ==>`）画成双箭头；`<--o` 之类的混合端标记只画 Mermaid 所画的箭头端；以一段引号开头的标签如 `["a" b]` 画成 `a b`；跨多行的 `@{ … }`（首行只有 `id@{`，每行一个 `key: value`，缩进一致）；Markdown 字符串 `` "`…`" `` 画出其文字。Markdown 粗体和斜体（`**b**`、`__b__`、`*i*`、`_i_`、`***both***`）以 SGR 粗体和斜体画在 Mermaid 强调的字符上：流程图的 Markdown 字符串和 `@{ label }`，状态图的描述、转换、注释以及作为标签显示的 id，类图的标签、关系标签和注释，ER 图的别名、关系标签、子图标题和属性注释，以及思维导图标签。粗体和斜体从不表示角色，所以 mono 主题仍靠字形和端帽区分角色。其他改变文字的 Markdown 仍会回退：转义、代码片段、同种样式的嵌套，以及类名、注解或成员、ER 实体名、状态图复合状态标题中的强调。流程图标签拒绝 `fa:fa-user` 之类的图标标记和 `$$...$$` 数学公式，子图标题还拒绝字面的 `\n`。普通的 `snake_case`、`_private`、`a*b` 和 `C:\Users` 可以保持原样。除饼图和 gitGraph 外，空的 `accTitle:` 或 `accDescr:` 会回退：Mermaid 会把下一行读作其文字。类图注释中的字面 `\n` 原样显示。
- 名称按 Mermaid 自己的读法处理。时序图参与者可以是用空格或 `-` 连接的多个单词，如 `API Gateway` 或 `web-app`，时序图关键字不区分大小写。流程图子图可以使用由多个单词组成的不带引号的标题。状态 id 在转换中不能含 `-`，因为 Mermaid 拒绝 `in-progress --> done`；请用 `state "In progress" as inProgress` 为它添加描述。在流程图中，第一个单词含 `@` 的标签，或紧跟在 `(` 之后以 `-` 开头的标签，需要加引号。甘特图任务若以日期结束，需要 `dateFormat` 语句。
- 支持多行的字段会在 `<br>`、`<BR>`、`<br/>` 和 `<br />` 处换行。别名、边框标题等单行字段即使在 Mermaid 中支持换行，也可能回退。时间线只按小写 `<br>` 换行；饼图切片及用户旅程的任务、分区保留换行标记原文；旅程中的参与者则拒绝这些标记。标题采用保守的净化检查，任何 `<` 都会回退。
- 关闭 HTML 标签会改变 Mermaid 的文本渲染。frontmatter 中的 `htmlLabels` 或嵌套 `*.htmlLabels` 只接受布尔值 `true`；其他值都会回退，包括加引号的 `"true"`。
- 不同语法中的空白并非都可互换：饼图和 gitGraph 拒绝双引号外的特殊空白；思维导图和象限图拒绝首行或空白行中的特殊空白。使用普通空格和制表符作为分隔符最稳妥。
- 在状态图、类图和 ER 图中，基数或其他端标签紧挨着它自己的线，与其他标签至少隔一格。有两个关系的实体（扇出或扇入）可以绘制。若三条以上带标签的线从实体同一侧的相邻列引出，或某条线恰在实体处与另一条线交叉，可能没有明确属于某一端的格子，图表会以 `label-missing` 或 `end-label` 回退。状态的侧边注释及其 ` ┄┄` 连线不会被任何边穿过，所以从带注释的状态出发的回边会绕开注释绘制。

某些 Mermaid 本可原样显示的文本也会被保守地回退。这是有意的：显示源码胜过给出可能误导的近似图。

## 宽度与 CJK

mermaid-tty 使用同一个宽度函数测量所有标签和行，数据来自 Unicode 16.0.0 的东亚宽度表：

| 文本 | 列数 |
|---|---|
| 东亚宽字符和全角字符（W/F），如 `中`、`ア`、`한` | 每个 2 列 |
| 组合标记（如 U+0301）及零宽字符 U+200B、U+200C、U+2060、U+FEFF | 0 列 |
| 其他字符，包括 ASCII、制表符号和 `─`、`┌`、`◇`、`►` 等箭头或标记 | 每个 1 列 |

只要终端将宽度不明确的字符显示为一列，CJK 标签就能与周围边框对齐，且每行都不会超出终端宽度。详见前面的“平台与终端”。

某些字符在不同终端中的宽度不同。标签或标题包含以下字符时，会以 `unsupported-char U+XXXX` 回退：零宽连接符（U+200D）、VS15 和 VS16 等变体选择符、构成旗帜的区域指示符、表情肤色修饰符、控制字符，以及 U+200E 等其他 Unicode 格式字符。

长标签在空格处换行。没有空格的 CJK 文本也可以在相邻的两个宽字符之间换行；拉丁字母组成的词不会被拆开。

**逐级适配。** 每种图表按顺序尝试自己的布局，显示第一个通过校验的结果：

```mermaid
flowchart LR
  N[自然间距] -->|放不下| T[缩小间距]
  T -->|放不下| W[标签换行]
  W -->|适用时| R[横向图改为纵向]
  R -->|适用时| K[短键代替原文并附完整图例]
  K -->|放不下| S[显示源码]
```

这是共享图布局的适配顺序，其中部分步骤有适用条件。各类型的完整顺序如下：

| 类型 | 按顺序尝试的步骤 |
|---|---|
| 流程图 | `natural` → `tight` → `wrap` → 仅 `LR`/`RL` 使用 `lrToTd`；不使用短键 |
| 状态图、类图、ER 图 | `natural` → `tight` → `wrap` → `LR`/`RL` 使用 `lrToTd` → 有可替换项时使用 `keyed` |
| 时序图 | `natural` → `tight` → `wrap` |
| 思维导图 | `natural` → `compact` → `wrap` → `outline` |
| 甘特图 | `natural` → `keyed` → `keyedWrap` |
| 饼图 | `natural` → `wrap` |
| Git 提交图 | `natural` → `wrap` |
| 时间线，`LR` 或默认 | `natural` → `tight` → `wrap` → `lrToTd` |
| 时间线，`TD` | `natural` → `wrap` |
| 用户旅程图 | `natural` → `wrap` → `oneActor` |
| XY 图，纵向或默认 | `natural` → `horizontal` → `wrap` |
| XY 图，横向 | `natural` → `wrap` |
| 象限图 | `natural` → `keyed` |

共享图布局和时序图依次尝试按 24、20、16、12、8 列换行。思维导图也使用这些宽度，然后尝试大纲布局。共享图布局的 `lrToTd` 是无法从左到右绘制时的回退：它将 `LR` 转为 `TB`（从上到下），将 `RL` 转为 `BT`，并按从上到下的图的方式绘制，先用自然间距，再用紧凑间距，最后换行。只有任何步骤（包括补救）都无法从左到右绘制时，它才会运行，并有自己的完整补救，因此能从上到下绘制的图就会绘制；`keyed` 也会将横向布局改为纵向，在 `lrToTd` 之后。其他图表根据自身可用宽度计算，不统一使用这组换行宽度。

短键在原位替代符合条件的文本，并在图例中保留全文：状态图注释，类图注释和关系标签，ER 注释和关系标签，甘特图时间信息，以及象限图数据点标签。`keyedWrap` 还会让甘特图任务名换行。旅程图的 `oneActor` 将每个参与者单独放在一行；XY 图的 `horizontal` 将纵向图转为横向。所有适配步骤都未通过校验时，最终显示源码。

## 卸载

先移除插件，再移除插件市场：

```sh
claude plugin uninstall mermaid-tty@mermaid-tty
claude plugin marketplace remove mermaid-tty
```

如果只想停用而不卸载，运行 `claude plugin disable mermaid-tty@mermaid-tty`；用 `claude plugin enable mermaid-tty@mermaid-tty` 可重新启用。只是暂时查看源码时，使用 `/mermaid-tty source` 即可。
