# 配置与主题

[英文版](Configuration-and-Themes)

mermaid-tty 有四个选项：`theme` 用于选择所有图表的颜色；`direction` 设置要求 Claude 编写流程图时使用的方向；`crossings` 设置交叉连线是否用颜色区分；`size` 设置图表图片显示的大小。另有一个环境变量 `MERMAID_TTY_BTW_STATUS`，设置 `/btw` 回答期间的提示显示在哪里。本页列出可选值、各配色的颜色、主题着色的角色，以及交叉连线如何用颜色区分。

## theme 选项

该选项在 `.claude-plugin/plugin.json` 中定义为 `userConfig.theme`，可选值如下：

| 值 | 配色 |
|---|---|
| `default` | 跟随 Claude Code 主题：每个角色映射到一个 Claude Code 主题键。 |
| `nord` | 使用 Nord 配色。这是默认值。 |
| `dracula` | 使用 Dracula 配色。 |
| `gruvbox` | 使用 Gruvbox 配色。 |
| `solarized` | 使用 Solarized 配色。 |
| `mono` | 不使用颜色，靠端帽和字形区分角色。 |

在命令行中，将 JSON 对象通过管道传给 `claude plugin configure`：

```sh
echo '{"theme":"nord"}' | claude plugin configure mermaid-tty@mermaid-tty --values-stdin
```

使用 `--values-stdin` 时，未提供的选项保留原值。在 Claude Code 中，也可以用 `/plugin configure mermaid-tty@mermaid-tty` 设置。

不带 `--values-stdin` 可查看选项及其设置状态；加上 `--json` 可获得便于程序处理的输出：

```sh
claude plugin configure mermaid-tty@mermaid-tty
claude plugin configure mermaid-tty@mermaid-tty --json
```

mermaid-tty 在加载时读取该选项，因此用 `claude plugin configure` 修改后需要重启 Claude Code。未设置或未知的值都使用 `nord`。

要在 Claude Code 运行时切换，使用 `/mermaid-tty theme <name>`。屏幕上的回复会立即重绘，新值会保存为 `theme` 选项，效果与在 `/config` 中选择相同，之后的会话也会沿用。如果选项无法保存（例如由托管设置控制），切换只在本次会话中有效，回复中会说明。`/mermaid-tty theme` 报告当前主题。mermaid-tty 每次加载都从已保存的选项开始。

## direction 选项

`userConfig.direction` 设置要求 Claude 编写流程图时使用的方向。终端宽度大于高度，因此从左到右的流程图比从上到下的更能利用屏幕。

| 值 | 对 Claude 的要求 |
|---|---|
| `LR` | 每个流程图以 `flowchart LR` 开头，从左到右。这是默认值。 |
| `TB` | 每个流程图以 `flowchart TB` 开头，从上到下。 |
| `off` | 不作要求，由 Claude 自行选择方向。 |

该选项只影响 Claude 编写的内容，不改变图表的绘制方式。你写的图表或你要求的方向都会保留。与任何 `LR` 源码一样，从左到右的流程图在窗口放不下时，mermaid-tty 仍会从上到下绘制（见“使用”）。设为 `LR` 或 `TB` 时，mermaid-tty 会在终端绘图的会话中向系统提示词添加一节 `mermaid-tty:flowchart-direction`；设为 `off` 时不添加。

设置方式与 `theme` 相同，例如 `echo '{"direction":"TB"}' | claude plugin configure mermaid-tty@mermaid-tty --values-stdin`；也可以在 Claude Code 运行时使用 `/mermaid-tty direction LR|TB|off`，它会像 `/mermaid-tty theme` 一样保存该选项。`/mermaid-tty direction` 报告当前设置。对话的系统提示词保持首次发送时的内容，因此在对话中修改时还会添加一条供 Claude 阅读的简短说明；新对话会使用新的一节。若该说明被拒绝，回复会说明 Claude 未被告知，再次运行同一命令会重试。

## crossings 选项

`userConfig.crossings` 设置每条与其他连线交叉的边是否使用各自的颜色绘制，以便越过交叉点追踪连线。详见下文“交叉连线”。

| 值 | 交叉连线 |
|---|---|
| `on` | 每条交叉的边使用各自的颜色。这是默认值。 |
| `off` | 每个单元格保持主题自身的颜色，与给交叉连线着色之前相同。 |

设置方式与 `theme` 相同，例如 `echo '{"crossings":"off"}' | claude plugin configure mermaid-tty@mermaid-tty --values-stdin`；也可以在 Claude Code 运行时使用 `/mermaid-tty crossings on|off`。该命令立即重绘屏幕上的回复和 `/btw` 回答，并像 `/mermaid-tty theme` 一样保存该选项；保存被拒绝时，设置在本次会话内有效，回复会说明。`/mermaid-tty crossings` 报告当前设置。未设置或无法识别的值视为 `on`。

## size 选项

`userConfig.size` 设置终端能显示图片时（见[使用](Usage-zh-CN)中的“图片”）图表图片显示的大小。文本绘制保持原有大小。

| 值 | 图片 |
|---|---|
| `compact` | 约为完整大小的四分之三：每列 21.6 个图片像素，这是 mermaid-tty 在一列中能容纳且仍清晰可读的上限，超过它的图片会被视为太宽而改用文本显示。这是默认值。 |
| `full` | 图片的原始大小：每列 16 个像素。 |

两种大小下图片都不会宽于窗口：较宽的图片会像以前一样缩窄以适应，并保持比例；即使按 `compact` 的密度仍太宽而无法阅读的图片会以文本显示。`compact` 下图片绝不会比该密度更密；`full` 像以前一样按最近的列取整，因此只有一列宽的图片可能略密一些。该选项只设置图片显示的方框，因此已渲染的图片会按新大小重新显示。保存该选项会像任何选项变化一样重新加载 mermaid-tty，之后会重新渲染图片。只有一两列宽的极小图片在 `compact` 下可能多出一列，因为它的列数向上取整，以免过密。

设置方式与 `theme` 相同，例如 `echo '{"size":"full"}' | claude plugin configure mermaid-tty@mermaid-tty --values-stdin`；也可以在 Claude Code 运行时使用 `/mermaid-tty size full|compact`。该命令立即重绘屏幕上的图片，并像 `/mermaid-tty theme` 一样保存该选项；保存被拒绝时，设置在本次会话内有效，回复会说明。`/mermaid-tty size` 报告当前设置。未设置或无法识别的值视为 `compact`。

## /btw 提示

mermaid-tty 回答 `/btw` 期间会显示提示。环境变量 `MERMAID_TTY_BTW_STATUS` 设置提示显示的位置：

| 值 | 提示 |
|---|---|
| 未设置，或 `file` 以外的任何值 | 提示符下方的状态行：`mermaid-tty: answering /btw…`。这是默认值。 |
| `file` | 不显示状态行，改为写一个供自定义状态栏读取的标记文件，路径为 `$HOME/.cache/mermaid-tty/btw-<session_id>`。在 Windows 上此值不起作用，提示仍是状态行。 |

请把它设在 Claude Code 的状态栏命令也能继承的地方，例如 `settings.json` 的 `env` 中。标记的内容、过期规则以及状态栏需要的刷新间隔，见[使用](Usage-zh-CN)中的“旁支提问”。

## 配色

`default` 将角色映射到 Claude Code 主题键，让图表跟随界面主题。四种精选配色使用各项目的官方十六进制颜色；`mono` 完全不使用颜色。

| 角色 | `default` | `nord` | `dracula` | `gruvbox` | `solarized` |
|---|---|---|---|---|---|
| 节点 `node` | `suggestion` | `#88C0D0` | `#8BE9FD` | `#83A598` | `#268BD2` |
| 判断 `decision` | `warning` | `#EBCB8B` | `#F1FA8C` | `#FABD2F` | `#B58900` |
| 连线 `edge` | `inactive` | `#D8DEE9` | `#F8F8F2` | `#928374` | `#93A1A1` |
| 箭头 `arrow` | `claude` | `#BF616A` | `#FF79C6` | `#FB4934` | `#CB4B16` |
| 标签 `label` | `text` | `#A3BE8C` | `#50FA7B` | `#B8BB26` | `#EEE8D5` |
| 边框 `frame` | `permission` | `#B48EAD` | `#BD93F9` | `#D3869B` | `#D33682` |
| 注释 `note` | `subtle` | `#5E81AC` | `#FFB86C` | `#FE8019` | `#2AA198` |
| 标题 `title` | `text` | `#D08770` | `#FF5555` | `#EBDBB2` | `#6C71C4` |
| 数值 `value` | `success` | `#81A1C1` | `#6272A4` | `#458588` | `#859900` |
| 填充节点框内的文字 | `inverseText` | `#2E3440` | `#282A36` | `#282828` | `#002B36` |
| 背景 | 无 | `#2E3440` | `#282A36` | `#282828` | `#002B36` |
| 次背景（仅图片） | 无 | `#3B4252` | `#44475A` | `#3C3836` | `#073642` |

除 `mono` 外，节点框和判断框都带填充：标签及填充单元格使用角色颜色作为背景，文字使用“填充节点框内的文字”颜色。端帽仍使用角色颜色。`mono` 不填充背景。

文本绘图不会铺满配色中的背景色：它显示在终端自身的背景上，只有节点框带填充。图片则会铺满背景色（见下文“图片”）。`scripts/check-palettes.ts` 还检查每个次背景与背景足够接近又能看出区别，OKLab 距离在 0.03 到 0.2 之间，并要求填充节点框内的文字与 `node` 和 `decision` 颜色的对比度至少为 3:1。表中的背景色是各精选配色的校验基准：`scripts/check-palettes.ts` 要求每个角色与该背景的对比度至少为 3:1，任意两个角色颜色、任意两个系列颜色的 OKLab 距离至少为 0.08。因此，终端背景接近该配色背景时效果最好。`default` 和 `mono` 不参与此项检查。

泳道、分支、分区和数据系列等使用 `s1` 至 `s8`，按源码顺序循环取色：

| 系列 | `default` | `nord` | `dracula` | `gruvbox` | `solarized` |
|---|---|---|---|---|---|
| 系列 `s1` | `suggestion` | `#88C0D0` | `#8BE9FD` | `#83A598` | `#268BD2` |
| 系列 `s2` | `success` | `#A3BE8C` | `#50FA7B` | `#B8BB26` | `#859900` |
| 系列 `s3` | `warning` | `#EBCB8B` | `#F1FA8C` | `#FABD2F` | `#B58900` |
| 系列 `s4` | `error` | `#D08770` | `#FFB86C` | `#FE8019` | `#CB4B16` |
| 系列 `s5` | `merged` | `#B48EAD` | `#FF79C6` | `#FB4934` | `#93A1A1` |
| 系列 `s6` | `claude` | `#81A1C1` | `#BD93F9` | `#D3869B` | `#D33682` |
| 系列 `s7` | `permission` | `#BF616A` | `#FF5555` | `#458588` | `#6C71C4` |
| 系列 `s8` | `planMode` | `#5E81AC` | `#6272A4` | `#928374` | `#2AA198` |

## 图片

在能显示图片的终端里（见[使用](Usage-zh-CN)中的“图片”），每张图片都使用与文本绘图相同的主题：

- **精选配色**（`nord`、`dracula`、`gruvbox`、`solarized`）基于 Mermaid 的 `base` 主题绘制，每种颜色都取自配色，并铺满配色自己的背景。
  - 流程图节点依次使用系列颜色 `s1` 到 `s8`，每个节点有各自的文字颜色和更深的边框，使图片呈现整套配色。其他图表的节点和参与者用 `node` 填充，边框为其更深的色调。连线、线条和画布上的文字用 `edge`。注释用 `note`，时序图的激活条用 `decision`。
  - 连线标签是节点颜色的小块。子图、状态组和甘特图分段用次背景填充，用 `frame` 描边。
  - 饼图、git、旅程图、时间线、思维导图和图表系列依次使用 `s1` 到 `s8`。旅程图的分段颜色向背景色调和，使任务文字保持清晰。
- **`default`** 沿用 Mermaid 自身的深色或浅色主题，跟随你的 Claude Code 主题，背景透明。流程图节点、饼图、git、时间线、思维导图和图表使用 Claude Code 的颜色。
- **`mono`** 不绘制图片。

Mermaid 给流程图的判断节点和其他节点相同的填充色，时序图的箭头颜色与其连线相同，图片也一样。图表中写明的时序图 `rect` 或 `box` 颜色按原样绘制。

流程图的颜色来自 mermaid-tty 写入 Mermaid 配置本身的 CSS：只作用于流程图节点的选择器和 `#rrggbb` 颜色。图表源码本身仍不能设置任何样式。

`hooks/picture-theme.ts` 为每种外观生成 Mermaid 配置，`goldens/pictures/` 保存审阅过的结果。它选择的每种颜色都是 `#rrggbb`。它选择的每种文字和线条颜色，与其所在底色的对比度都至少为 3:1，与文本绘图的下限相同。若某个角色的颜色在某种填充上达不到这一要求（例如 dracula 次背景上的标题），文字改用配色中最清晰的颜色。`node scripts/render-picture-gallery.ts OUT_DIR [MMDC]` 在每种外观下各绘制一张内容丰富的各类图表，供人工审阅，并标出文字对比度低于 3:1 的图片。

## 角色

图表绘制的每个单元格都有角色，主题按角色着色。七个角色覆盖图的主要部分：

| 角色 | 着色对象 |
|---|---|
| `node` | 节点框及其端帽：流程图节点、时序图参与者。 |
| `decision` | 判断框：流程图中以 `{text}` 表示的菱形。 |
| `edge` | 连线：流程图的边、时序图的消息线。 |
| `arrow` | 连线端点：箭头 `►`、`◄`、`▲`、`▼`，圆端 `o`，叉端 `x`，以及时序图异步消息端点 `)`。 |
| `label` | 连线标签和消息标签。 |
| `frame` | 边框及标题：子图，时序图的 `alt`、`opt`、`loop`、`par`、`critical`、`break` 块，以及参与者分组框。 |
| `note` | 时序图注释、`rect` 块及生命线。 |

另外两个角色用于图外文字：

- `title`：图表标题，在所有主题中都加粗。
- `value`：显示的数值，例如甘特图任务的时间信息。

按系列着色的元素使用 `s1` 至 `s8`，而不是上述角色。详见前面的“配色”。

**单色主题。** `mono` 没有颜色，也不填充节点框，仅靠绘图本身区分角色：

- 各节点形状使用独有的端帽，与 Mermaid 的括号相呼应：`[ … ]` 矩形、`( … )` 圆角、`([ … ])` 体育场形、`[[ … ]]` 子程序、`[( … )]` 圆柱、`(( … ))` 圆形、`{ … }` 判断、`{{ … }}` 六边形、`/ … /` 和 `\ … \` 平行四边形、`/ … \` 和 `\ … /` 梯形，以及 `> … ]` 非对称形。端帽组合各不相同，所有主题都会绘制。
- 线条粗细和虚实表示连线类型：普通实线使用 `─`、`│`，粗线使用 `━`、`┃`，虚线使用 `┄`、`┆`。
- 端点靠字形而非颜色区分：`►`、`◄`、`▲`、`▼` 指向连接的节点，`o` 表示圆端，`x` 表示叉端。
- 时序图注释在所有主题中都有点线端帽 `┆ … ┆`，在 `mono` 下也能与消息标签区分。
- 标题加粗，边框标题位于上边框内。

## 交叉连线

流程图、状态图、类图或 ER 图中出现连线交叉时，每条与其他连线交叉的边都使用各自的颜色绘制，箭头也一样。这样就能越过 `┼` 从起点一直追到终点。其他图表保持上面的颜色；`crossings` 选项为 `off` 时，所有图表也都如此。

- **哪些单元格。** 一条边独有的线段和它的端点（箭头，或 `△`、`◆` 等类图标记）使用它的颜色。多条边共用的单元格保持 `edge` 或 `arrow` 颜色：`┼` 本身、同一节点出发的边合并的主干，以及多条边共用的端点。标签和基数（ER 图与类图都一样）保持各自角色的颜色。
- **哪些颜色。** 颜色足够时，每条交叉的边按源码中的顺序各取一种新颜色。交叉的边多于颜色时颜色会重复使用，但不会分给与该颜色的边交叉或相接的边；找不到这样的颜色时，该边保持 `edge` 颜色。
- **配色。** 每个主题有自己的连线颜色。它们都与 `node`、`label`、`edge`、`arrow` 的颜色拉开距离，着色后的连线仍然一眼看出是连线；`scripts/check-palettes.ts` 像检查角色一样检查它们：

| 主题 | 连线颜色 |
|---|---|
| `default` | `merged`、`success`、`ide`、`planMode` |
| `nord` | `#EBCB8B`、`#B48EAD`、`#D08770` |
| `dracula` | `#F1FA8C`、`#BD93F9`、`#FFB86C`、`#FF5555` |
| `gruvbox` | `#FABD2F`、`#D3869B`、`#FE8019` |
| `solarized` | `#B58900`、`#D33682`、`#6C71C4`、`#2AA198` |
| `mono` | 无：所有连线都不着色 |

只有颜色改变：布局、字形以及哪些图能绘制都与之前相同。kitty、Ghostty 和 SonicTerm 中的图片由 Mermaid 自己绘制，保持它的颜色。
