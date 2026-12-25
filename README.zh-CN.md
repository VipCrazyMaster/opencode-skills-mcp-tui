# 🧩 opencode-skills-mcp-tui

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://github.com/VipCrazyMaster/opencode-skills-mcp-tui/stargazers"><img src="https://img.shields.io/github/stars/VipCrazyMaster/opencode-skills-mcp-tui?style=flat" alt="GitHub stars"></a>
</p>

一个面向 [OpenCode](https://opencode.ai) 终端界面的 **MCP 服务器 + Skills 合并折叠侧边栏插件**：在同一个双标签折叠栏和同一个 `MCP & Skills` 管理弹窗里，查看 MCP 状态与调用、点击状态重连、查看技能状态、预览 `SKILL.md` 及其 token 估算、插入 `@技能` 附件，还可从本机目录导入技能或把它移入可恢复的回收目录。

> 基于 [aihaipeng](https://github.com/aihaipeng) 的 [opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui)（MIT）扩展。本分支新增 MCP 标签、MCP/SKILL 合并折叠栏、带白名单本地技能导入/移入回收的 `MCP & Skills` 管理弹窗、活动指示动画、点击行消除已用蓝点标记、点击状态文字重连，以及原版 MCP 管理入口。

![MCP & Skills 侧边栏演示](assets/demo.gif)

## ✨ 功能

### 合并的 MCP & Skills 侧边栏

| SKILL 标签 | MCP 标签 |
| --- | --- |
| ![合并侧边栏 — SKILL 标签](assets/sidebar-skill.png) | ![合并侧边栏 — MCP 标签](assets/sidebar-mcp.png) |

- **单一折叠栏**：MCP 与 SKILL 合并为一个 `SkillsMcpBar`，只在 `sidebar.content` 挂载一次（`prepend`）。默认**收起**（`▶`），默认激活 **`MCP`** 标签。
- **按终端本地记忆**：折叠状态与当前标签保存在插件的本地 `prefs` memory（`ctx.storage.memory("prefs")`）中，热重载保留，但按终端独立、不在 TUI 实例间同步。旧版持久化的 **`mcpView` 键已不再读写**；磁盘上残留的旧 `mcpView` 值无害，回滚到旧版插件时旧版仍能找到自己的值。
- **单行彩色胶囊徽章标题栏**：
  - 单行排版：`▼`/`▶` 折叠开关、紫色 **MCP** 胶囊徽章（标准 Unicode 图标 `⧉`，`U+29C9`，叠加方块；右侧带小号数量胶囊）、空白间隔（无分隔符字符）、绿色 **SKILL** 胶囊徽章（标准 Unicode 图标 `❖`，`U+2756`，四菱形组合；同样带数量胶囊）、MCP 状态点槽、弹性空白、muted **`│`** 竖线分隔、**`↻`** 刷新按钮与右对齐的 **`⚙`** 齿轮。标题栏只有一行高；徽章没有外边框，下方也不绘制任何内容——无论选中还是未选中，每个徽章都自带彩色底纹。
  - 徽章文字标签就是 `MCP` / `SKILL`；数量以纯数字显示在标签右侧的小胶囊里（例如 `10`、`84`），不再用括号。当前激活徽章的文字加粗。`MCP` 数量为已配置 MCP 服务器总数（0 个服务器显示 `0`）。`SKILL` 数量为当前 **Display scope** 在 SKILL 标签下列出的全部条目数（包含折叠在 `more` 行后的行），不是仅当前可见行数（0 条显示 `0`；`Show sidebar` 为 `off` 时不渲染整个 SKILL 徽章）。
  - **MCP 徽章（紫色系）**：**选中**（当前标签）使用高亮实底 `selectedBg = theme.hue.accent[200]`，hover 用 `mixRgba(selectedBg, theme.hue.accent[300], 0.25)`，高对比前景 `pickContrastColor(selectedBg, [theme.background.base, theme.text.base, theme.hue.accent[900]])`，数量胶囊背景 `mixRgba(selectedBg, theme.hue.accent[600], 0.32)`、前景 `pickContrastColor(countBg, [theme.background.base, theme.text.base, theme.hue.accent[900], theme.hue.accent[100]])`，标签**加粗**。**未选中**使用暗底 `unselectedBg = mixRgba(theme.background.base, theme.hue.accent[400], 0.30)`，hover 用 `mixRgba(unselectedBg, theme.hue.accent[400], 0.20)`，原始前景 `pickContrastColor(unselectedBg, [theme.hue.accent[200], theme.hue.accent[800], theme.hue.accent[900]])` 与 `unselectedBg` 按 0.35 混合降权（仅 65% 可见度；hover 为 0.15），数量胶囊背景 `mixRgba(hovered ? hoverBg : unselectedBg, theme.hue.accent[600], 0.35)`、前景沿用同一降权色，标签不加粗。图标 `⧉`（`U+29C9`，叠加方块；标准 Unicode，无需 Nerd Font）始终加粗并使用同一前景色。
  - **SKILL 徽章（绿色系）**：**选中**（当前标签）使用高亮实底 `selectedBg = green`（`theme.text.feedback.success.base`），hover 用 `mixRgba(selectedBg, theme.text.base, 0.15)`，高对比前景 `pickContrastColor(selectedBg, [theme.background.base, theme.text.base])`，数量胶囊背景 `mixRgba(selectedBg, theme.background.base, 0.32)`、前景 `pickContrastColor(countBg, [theme.background.base, theme.text.base])`，标签**加粗**。**未选中**使用暗底 `unselectedBg = mixRgba(theme.background.base, green, 0.26)`，hover 用 `mixRgba(unselectedBg, green, 0.20)`，原始前景 `pickContrastColor(unselectedBg, [green, mixRgba(green, theme.text.base, 0.55)])` 与 `unselectedBg` 按 0.35 混合降权（仅 65% 可见度；hover 为 0.15），数量胶囊背景 `mixRgba(hovered ? hoverBg : unselectedBg, green, 0.35)`、前景沿用同一降权色，标签不加粗。图标 `❖`（`U+2756`，四菱形组合；标准 Unicode，无需 Nerd Font）始终加粗并使用同一前景色。
  - 高亮实底始终跟随 `activeTab`：点击任一徽章会选中该标签（高亮移到新激活的标签、原标签变暗）；点击已激活的徽章保持选中且不会折叠侧边栏；hover 只轻微调整背景/前景，不改变选中身份。
  - **状态点**：0 个服务器时，或至少配置了一个服务器且全部 `connected` 时，槽位留空（仅为空格占位，不显示 `•`）；任一服务器 `failed` → 红色（`feedback.error.base`）；否则任一 `needs_auth` → 黄色（`feedback.warning.base`）；否则任一 `disabled`/`pending` → muted（优先级 `failed` → `needs_auth` → `disabled`/`pending`）。槽宽保持不变，齿轮位置不移动。标题栏不新增 `Connected` 文字。
  - **`⚙`** 齿轮为 muted、固定 2 列宽并右对齐；hover 背景 `background.raised.base`、前景 `text.base`。
  - **刷新按钮**：齿轮前依次是 muted 的 1 列 `│` 竖线（`U+2502`）和 2 列宽的 `↻` 刷新按钮（`U+21BB`，字符右对齐）；二者均为标准 Unicode，实测 1 列宽，无需特殊字体。竖线无点击行为，鼠标移入会清除标签 hover。刷新按钮默认 `text.muted`，hover 用 `text.base` / `background.raised.base`；刷新进行中 `↻` 会替换为共用的 100ms braille 旋转帧（`SPINNER_FRAMES`，每帧 1 列宽，前景保持 muted），并保证至少 400ms 可见反馈，刷新结束后恢复 `↻`。点击刷新会对当前 location 执行 MCP 状态 `invalidate` + `sync`，并 invalidate + 重新扫描技能（`skill.invalidate` + `refreshSkills`，内部同时 sync skill 与 agent）；刷新期间重复点击被忽略，成功静默，失败显示错误 toast `Failed to refresh MCP and skills: …`。
- **徽章内边距与宽度**：每个徽章只有**左侧 padding**（`padX`）；数量胶囊贴齐徽章右边缘，胶囊自身右侧 1 格 padding 构成徽章尾部，不再有额外外层右 padding。两个标题栏图标（`⧉` `U+29C9`、`❖` `U+2756`）均为标准 Unicode（无需 Nerd Font），在 OpenTUI 渲染器中实测均为 1 列宽；标题栏还固定预留 1 列 `│` 竖线与 2 列 `↻` 刷新按钮（均为标准 Unicode，字符 1 列宽）。按实测标题栏宽度（扣除栏右侧 1 列 padding 后的 header 宽度）确定性降级，取第一个能放下的档位：
  | 档位 | 排版 | 徽章间隔 | 自然宽度说明 |
  | --- | --- | --- | --- |
  | `wide` | 图标 + 标签 + 数量胶囊（`⧉ MCP 8`、`❖ SKILL 12`） | 2 列空白 | 2 位计数在宽度 36 放得下（3 位 38） |
  | `medium` | 图标 + 标签 + 数量胶囊 | 1 列空白 | 2 位计数在宽度 35 放得下（3 位 37） |
  | `compact` | 标签 + 数量胶囊（去掉图标） | 1 列空白 | 2 位计数在宽度 31 放得下（3 位 33） |
  | `minimal` | 仅标签（去掉图标与数量） | 1 列空白 | 宽度 21 放得下 |
  | 兜底 | 仅标签 | 无 | 仅在不足 21 列时使用：标签无 padding、状态点槽 1 列、最小空白为 0 |

  `Show sidebar = off` 时去掉 SKILL 徽章与间隔：2 位 MCP 计数下 wide 自然宽 21、compact 为 19。
- **展开间距**：展开时标题栏与下方 MCP/SKILL 列表第一行之间留 1 行空白间隙；收起时仍只有单行标题栏，不会多出空行。
- **鼠标行为**：
  - 点击任一徽章（`MCP` / `SKILL`）→ 选中该标签**并展开**侧边栏；点击已激活的徽章保持选中与展开，绝不会折叠。
  - 折叠/展开只由 `▼`/`▶` 按钮（或 `Toggle MCP & Skills sidebar` 命令）触发。
  - 点击**刷新**按钮 → 刷新当前 location 的 MCP 状态并重新扫描技能（见上）；hover 有高亮，竖线无动作。
  - 点击**齿轮** → 在当前标签页打开 `MCP & Skills` 管理弹窗；齿轮本身绝不会直接 dispatch `mcp.list`。
- **`Show sidebar = off`**：不渲染 SKILL 徽章（及其间隔），并强制激活 `MCP`；MCP 徽章与齿轮保留。管理弹窗不受影响——四页（含 Filter）与 SKILL 管理页始终可达（见下文「设置」一节）。
- **0 个 MCP 服务器**：MCP 徽章的数量胶囊显示 `0`；展开 MCP 标签显示空态 `No MCP servers configured`。齿轮与弹窗内的原版 MCP 入口仍可用。

### MCP 标签

- 列出当前会话位置配置的所有 MCP 服务器及其实时状态。
- **调用中**：某个 MCP 服务器有工具调用正在运行/流式输出/等待时，圆点显示为绿色点阵旋转动画。
- **已用过**：本会话调用过该服务器后，圆点变为**蓝色 `•`**（`#60a5fa`，与空闲圆点同字形）；**点击 MCP 名称/行消除已用标记**，恢复白色圆点。
- **状态颜色与文案**：

  | 状态 | 圆点 | 名称 | 状态文字 | 说明 |
  | --- | --- | --- | --- | --- |
  | `connected` | 白色 `•` | 白色 | `Connected`（灰） | 正常空闲 |
  | `failed` | 红色 | 红色 | `Error`（红，带下划线） | 连接失败；点击状态可重试 |
  | `needs_auth` | 黄色 | 黄色 | `Sign in`（黄） | 需要认证 |
  | `pending` | 灰色 | 白色 | `Connecting`（灰） | 正在连接握手 |
  | `disabled` | 灰色 | 白色 | `Disabled`（灰，带下划线） | 已断开/禁用；点击状态可重连 |

- **点击状态重连**：左键点击 `Error` 或 `Disabled` 状态下划线文字，会调用宿主的 MCP `connect` API；连接进行中重复点击会被忽略；重连失败会弹出错误 toast，并可再次点击重试。点击服务器行本身只负责消除已用标记。
- **原版 MCP 管理**：齿轮打开的是管理弹窗（停在当前标签页）；OpenCode 原生的 **MCP servers** 弹窗（与 `/mcps` 相同，可搜索、查看错误详情，选中后按 `Space` 切换 **retry / connect / disconnect / sign in**）在管理弹窗的 MCP 页通过 **`Open native MCP management`** 打开，且严格按以下顺序执行：`ctx.renderer.clearSelection()` → `ctx.ui.dialog.clear()` → `ctx.keymap.dispatch("mcp.list")`。
- 插件只调用宿主公开接口（`ctx.data`、`ctx.client.mcp.connect`、`ctx.keymap.dispatch("mcp.list")`），不修改 MCP 配置，也不自行处理认证凭据。

### SKILL 标签

- 按当前会话列出技能，并展示已加载、调用中、隐藏等状态。
- **无 meta 行、无 token 列**：列表上方不再有汇总行（不再显示 loaded / visible / registered 计数与 token 汇总），每行也没有 token 估算列。token 估算只保留在管理弹窗与技能预览弹窗中（见下文）。
- **行**：默认显示 10 行；超过时出现 `▸ N more` / `▾ Show less` 行切换剩余项。可见行数上限可在 Settings 的 `Visible skills` 设置（`5`–`15` 步长 1 循环，默认 `10`）。本次会话中切换标签或折叠/展开侧边栏后，展开状态仍保留；修改上限会立即按新条数重新切片（已展开的列表保持展开）。标题栏 **SKILL** 徽章数字仍显示当前 **Display scope** 的全部条数，而非仅可见行数。
  - 每行只展示：状态指示（空闲圆点 / 蓝色已用圆点 `•` / 工具调用运行中的绿色点阵旋转）、技能标题、4 列来源短标签。
  - **来源短标签**（恒为 4 字符）：
    | 标签 | 含义 |
    | --- | --- |
    | `proj` | 本地项目技能，位于直接一级 `<workspace>/.opencode/skills/<name>/SKILL.md` |
    | `user` | 本地用户技能，位于直接一级 `~/.config/opencode/skills/<name>/SKILL.md` |
    | `plug` | 插件/npm 技能（路径含 `node_modules` 或 `~/.cache/opencode`） |
    | `core` | 内置技能（路径含 `builtin`） |
    | `ext ` | 外部/未知技能（4 列宽度带尾随空格，实义 external） |
  - 侧边栏列表不显示任何 token 估算，也不触发文件采样或任何懒采样。管理弹窗的 SKILL 列表显示 SKILL.md 正文大小估算（`~N`，例如 `~1.2k`），详情页保留静态清单估算；`list entry`、`load cost`、`total cost` 只在技能预览弹窗的 `stats:` 行中出现，打开预览时按需采样技能文件。
- **子 Agent 聚合**：当前会话派生的子 Agent 加载或调用技能时，状态会聚合到父会话的 SKILL 标签（置顶、蓝色已用圆点、绿色旋转）；隐藏技能被加载后也会出现。
- **蓝色圆点 `•`** 标记当前阶段加载过（用过）的技能；**点击技能行可消除该会话中的蓝色已用标记**，同时按设置执行预览或 `@提及`。
- **绿色点阵旋转动画** 表示该技能的工具调用正在运行/流式输出/等待中；调用结束后恢复蓝色已用圆点。
- 只读预览 `SKILL.md`：主题化 Markdown 渲染、支持选择/复制文本、Ctrl+点击 HTTP(S) 链接打开浏览器。
- 通过可配置的鼠标键从侧边栏向输入框插入原生技能附件（`@skill-id`）。

### MCP & Skills 管理弹窗

可由齿轮（当前激活标签页）、`/skills-sidebar`（Settings 页）或 `Open MCP & Skills manager` 命令（当前激活标签页）打开；以居中的大尺寸宿主弹窗展示。

| MCP 页 | SKILL 页 |
| --- | --- |
| ![管理弹窗 — MCP 页](assets/manager-mcp.png) | ![管理弹窗 — SKILL 页](assets/manager-skill.png) |

- **顶部导航**：四页 **`MCP | SKILL | Filter | Settings`** 与右侧 `esc`。弹窗顶部没有独立的标题文字；“MCP & Skills” 只是文档与命令标题中使用的功能/弹窗名称。`tab` / `shift+tab` 按 `MCP → SKILL → Filter → Settings` 循环切换；`esc` 关闭弹窗（在 SKILL 子视图中先返回列表）。
- **`Show sidebar = off` 不限制弹窗**：四页（含 Filter）、`tab` 循环与 SKILL 管理页（列出完整 `registered` 集合）在两种状态下都可访问。
- **Modal 键盘层**：单一静态 modal 层，固定 10 条 inline 命令（无命令 id）——`escape`、`tab`、`shift+tab`、`up,ctrl+p`、`down,ctrl+n`、`home`、`end`、`left`、`right`、`return`——全部通过各命令的 `enabled` 动态启停。导入表单路径输入框聚焦时禁用 `left`/`right`；Filter 页文本编辑态仅保留 `escape`（取消编辑）与 `return`（完成），其余 modal 命令全部禁用，让 `<input>` 接收输入与光标键。
- **所有子视图都是弹窗内的页面状态机**（`list → detail → confirm-trash / add`），不会叠加第二层弹窗。
- **busy 期间**（导入或移入回收进行中）所有键盘与鼠标操作无效，footer 显示 `Working…`。
- **Footer 提示**：显示状态 notice 时按类型着色——error（红）、warning（黄）、success（绿）、info（muted）；否则显示当前页面/子视图的操作提示。

| 场景 | 键位 |
| --- | --- |
| 任意页 | `tab` / `shift+tab` 循环 `MCP → SKILL → Filter → Settings`；`esc` 关闭（SKILL 子视图：返回列表；Filter 文本编辑态先取消编辑）；也可用鼠标点导航项或 `esc` |
| Settings | `↑`/`↓`（或 `ctrl+p` / `ctrl+n`）、`home`/`end` 选择；`←`/`→` 改值；`enter` 正向循环改值。提示：`↑/↓ select · ←/→ / enter change · tab next page` |
| MCP | `↑`/`↓`、`home`/`end` 选择服务器或最后一行 `Open native MCP management`；`enter` 在 `failed`/`disabled` 服务器上重试，在原生行上打开原版 MCP 管理。提示：`↑/↓ select · enter open/retry · tab next page` |
| SKILL 列表 | `↑`/`↓`、`home`/`end` 选择技能或最后一行 `+ Import skill from local directory…`；`enter` 打开详情或进入导入表单。提示：`↑/↓ select · enter open · tab next page` |
| SKILL 详情 | `←`/`→` 或 `↑`/`↓` 选择 `Move to trash` / `Back`；`enter` 确认。提示：`←/→ choose · enter confirm · esc back` |
| SKILL 移入确认 | `←`/`→` 或 `↑`/`↓` 切换；`enter` 确认（默认选中 `Cancel`）。提示：`←/→ choose · enter confirm · esc cancel` |
| SKILL 导入表单 | `tab`/`shift+tab`（或 `↑`/`↓`）循环 `path → scope → Import → Cancel`；`←`/`→` 在路径字段中移动文本光标（该字段下 modal `left`/`right` 已禁用）、在 Scope 行切换 `Project`/`User`、在按钮间切换 `Import`/`Cancel`；`enter` 在 path/scope 上提交（路径为空则显示红字错误并回到 path）、在 Import 上提交、在 Cancel 上返回。提示：`tab field · ←/→ change scope · enter import · esc back` |
| Filter | `↑`/`↓`、`home`/`end` 选择行（`MCP status`、`MCP name`、`SKILL source`、`SKILL name`、`Clear filters`）；`←`/`→` 或 `enter` 循环枚举值；`enter`/点击进入文本编辑或清空。编辑态：输入即筛选、`enter` 提交、`esc` 取消，其它 modal 键禁用。提示：`tab next page · ↑/↓ select · ←/→ / enter change · esc close` / 编辑态 `type to filter · enter done · esc cancel` |

- **MCP 页**：meta 行 `{active} active · {errors} errors · {visible}/{total} servers`（errors 统计 `failed` + `needs_auth`；`visible` 为筛选后的条数）；每个可见服务器一行（含状态文字），末尾是 `Open native MCP management` 行。`enter`/点击 `failed` 或 `disabled` 服务器调用宿主 MCP `connect` 重试；`enter`/点击原生行执行上述严格顺序的 `clearSelection → dialog.clear → dispatch("mcp.list")`。0 个匹配服务器时原生行仍可选中；筛选后为空时在其上方显示 muted 文本 `No MCP servers match current filters`。
- **SKILL 页**：顶部 muted 单行 meta 行 `N skills · proj N · user N · plug N · core N · ext N`，显示已安装/注册技能总数与各来源分类数量（五个分类即使为 0 也都显示；统计基于完整注册集合，不随 Filter 变化）。当 Filter 使可见列表变少时，前缀改为 `visible/total skills · …`，各分类数量仍为完整集合统计；未减少时保持 `N skills · …`。该行在窄宽度下截断、不折行。`proj`/`user` 仍为本地可管理、`plug`/`core`/`ext` 只读（由每行 4 列来源标签与详情页体现）；列表每行的 SKILL.md 正文大小估算列保留。
  - **列表**：当前位置注册且通过 Filter 页筛选的技能（完整 `registered` 集合，已加载但已移除的幽灵条目不会出现），每行是标题、4 列来源标签与 `~N` SKILL.md 正文大小估算（宿主提供的 content 正文 UTF-8 字节 / 4 向上取整；不含 frontmatter；content 为空显示 `~0`）；末尾为 `+ Import skill from local directory…`。筛选后为空时在导入行上方显示 muted 文本 `No skills match current filters`；详情与移入确认仍按 ID 在完整技能集合中查找目标。
  - **详情**：`name`、`source`（完整标签：`project` / `user` / `plugin` / `builtin` / `external`）、`path`、`tokens: ~N (list entry estimate)`、`model-visible: yes|no`。可删行（本地 `project`/`user` 直接一级子目录）显示 `Move to trash` 与 `Back`；只读行显示 `Read-only skill · only local proj/user skills can be moved to trash`，只有 `Back`。
  - **移入确认**：标题 `Move to trash: <name>`、`from: <skills 目录>`、恢复提示 `Move it back into the skills folder to restore.`、按钮 `Cancel`（默认选中）与 `Move to trash`。
  - **导入表单**：标签 `Source directory (absolute path or ~/)`；path 字段激活时挂载聚焦的 `<input>`（使用 `value`/`onInput`，占位符 `Absolute path or ~/...`），切到其他字段时输入框卸载、已输入路径以只读文本显示，避免误按键改路径；Scope 行显示 `Scope: Project (.opencode/skills)` 或 `Scope: User (~/.config/opencode/skills)`（默认 Project）；按钮 `Import` 与 `Cancel`。路径为空时提交会在 footer 显示 `Source directory is required` 并重新选中 path 字段。
- **Filter 页**：仅作用于管理弹窗列表的本地筛选（不写入 durable 设置）。共 5 行：`MCP status`（`All / Connected / Pending / Failed / Disabled / Needs auth`）、`MCP name`（大小写不敏感子串，空显示 `(all)`）、`SKILL source`（`All / proj / user / plug / core / ext`）、`SKILL name`（大小写不敏感子串，匹配标题或 ID，空显示 `(all)`）与 `Clear filters`（全部重置并显示 info notice `Filters cleared`）。文本行按 `enter` 或点击进入编辑并挂载内联 `<input>`；输入即时更新筛选，`enter` 提交，`esc` 取消并恢复编辑前的值；编辑态点击其它行或顶部导航会先提交当前文本再执行。筛选只影响管理弹窗的 MCP/SKILL 列表、空匹配提示与 `visible/total` meta，**不改**侧边栏列表与 header 徽章计数。筛选值保存在按终端独立的 `prefs` memory，关闭重开弹窗与插件热重载后保留，退出 TUI 后重置。

- **结果处理**：失败时留在导入表单（保留已输入路径）或返回列表（移入回收），并显示错误 notice；成功时返回列表、清空导入表单，并以绿色 success notice 显示 `res.message`——若返回 `warning: true` 则显示为**黄色 warning**（见下文「刷新核验与 warning」）。若打开着的详情/确认视图里的目标已从注册表消失，则返回列表并显示 warning `Skill is no longer registered; list refreshed`。

### 命令

| 命令 id | 面板标题 | 行为 |
| --- | --- | --- |
| `opencode-skills-mcp-tui.sider`（slash `/skills-sidebar`） | `MCP & Skills Sidebar` — “Configure the MCP & Skills sidebar” | 在 **Settings** 页打开管理弹窗 |
| `opencode-skills-mcp-tui.tab.mcp` | `Show MCP sidebar tab` | 切到 `MCP` 标签并展开侧边栏 |
| `opencode-skills-mcp-tui.tab.skill` | `Show SKILL sidebar tab` | 切到 `SKILL` 标签并展开侧边栏；仅 `Show sidebar` 为 `on` 时启用 |
| `opencode-skills-mcp-tui.toggle` | `Toggle MCP & Skills sidebar` | 折叠或展开侧边栏 |
| `opencode-skills-mcp-tui.manage` | `Open MCP & Skills manager` | 在当前激活标签页打开管理弹窗 |

除 `/skills-sidebar` 外的四条是仅在命令面板中可用的命名命令，没有默认键位。齿轮打开的是管理弹窗，不再直接 dispatch `mcp.list`；只有 MCP 页的 `Open native MCP management` 会跳到原版 MCP 管理。

## 📦 安装

要求 **OpenCode ≥ 2.0**，仅支持终端界面（TUI）；已在 OpenCode 2.6.3 上验证。

### 从 npm 安装（推荐）

正式包名为 `opencode-skills-mcp-tui`：

```bash
opencode plugin add opencode-skills-mcp-tui
```

卸载：

```bash
opencode plugin remove opencode-skills-mcp-tui
```

### 从 GitHub 安装

仓库已提交编译产物 `dist/tui.js`，无需本地构建：

```bash
opencode plugin add github:VipCrazyMaster/opencode-skills-mcp-tui
```

卸载：

```bash
opencode plugin remove github:VipCrazyMaster/opencode-skills-mcp-tui
```

### 本地仓库安装

```bash
git clone https://github.com/VipCrazyMaster/opencode-skills-mcp-tui.git
cd opencode-skills-mcp-tui
bun install
bun run compile   # 仅修改 src 后需要
```

然后把绝对路径的 `file://` URL 加入 OpenCode 配置（`opencode.json` / `opencode.jsonc`，或按你的配置方式写入 TUI 的 `cli.json`）的 `plugins` 数组，例如：

```json
{
  "plugins": ["file:///absolute/path/to/opencode-skills-mcp-tui"]
}
```

安装或重新构建后重启 TUI 生效。

## ⚙️ 设置

运行 `/skills-sidebar`（打开 `Settings` 页）、点击管理弹窗的 `Settings` 页，或按 `tab` 切到该页。

| 设置 | 简要说明 | 可选值 |
| --- | --- | --- |
| Show sidebar | `off` 只隐藏侧边栏的 **SKILL** 徽章并强制激活 **MCP** 标签；MCP 徽章、齿轮与整个管理弹窗保留 | `on` / `off` |
| Display scope | 选择技能显示范围（见下方说明） | `model-visible` / `registered` / `loaded-only` |
| Visible skills | SKILL 列表在出现 `▸ N more` / `▾ Show less` 行前最多显示的行数 | `5`–`15`（步长 1，默认 `10`） |
| Skill overview | 打开只读预览的鼠标键 | `left-click` / `middle-click` / `right-click` / `off` |
| Insert @mention | 向输入框插入原生技能附件的鼠标键 | `left-click` / `middle-click` / `right-click` / `off` |

以上 5 项分属 `Sidebar Display`（`Show sidebar`、`Display scope`、`Visible skills`）与 `Mouse actions`（`Skill overview`、`Insert @mention`）两组。原 `Token estimation` 与 `Header counts` 两项已随 SKILL meta 行与 token 列一并移除。

**Show sidebar**
- `off` 只移除侧边栏的 SKILL 徽章（及其间隔）：标题栏显示 MCP 徽章与齿轮，当前标签强制为 `MCP`。切回 `on` 后 SKILL 徽章重新出现，但仍停留在 `MCP` 标签（不会隐式跳变）。
- 管理弹窗不受影响：`MCP`、`SKILL`、`Filter`、`Settings` 四页、`tab` 切页与 SKILL 管理页在两种状态下都可访问。
- MCP 状态、0 个服务器（MCP 徽章数量胶囊显示 `0`）、齿轮与原版 MCP 管理入口均不受影响。

**Display scope**
- `model-visible`：模型可发现并自动调用的技能。
- `loaded-only`：仅显示当前阶段成功加载的技能，包括隐藏技能。
- `registered`：宿主当前目录注册的全部技能，包括隐藏技能；所有技能统一按普通样式显示（是否当前 Agent 可调用请用 `model-visible` 范围区分）。

**Visible skills**
- 设置 SKILL 列表在折叠为 `▸ N more` 前显示多少行；展开后显示全部行并显示 `▾ Show less`。可选值为 `5` 到 `15` 的全部整数（步长 1 循环，15 → 5、5 → 15 反向回绕），默认 `10`。
- 折叠行数不影响标题栏 **SKILL** 徽章数字：它仍显示当前 **Display scope** 为该会话列出的全部条数。

**隐藏技能**：因元数据或权限规则未进入模型可用清单，不供自动发现／调用，但仍可通过 `@skill-id` 显式加载。

各范围均保留当前阶段已加载的 ID；已加载及当前调用中的技能（包括隐藏技能）置顶。当前活跃回合中被调用的技能显示绿色点阵旋转动画，回合结束后恢复。自动调用仍遵循宿主权限规则；显示范围与隐藏侧边栏都不会修改权限。

**Token 估算**
- 侧边栏 SKILL 标签不再显示 token 估算与计数，也不再提供对应设置项；侧边栏列表不会为 token 展示触发文件采样。
- 管理弹窗的 SKILL 列表每行显示 **SKILL.md 正文大小估算**：`estimateTokens(skill.content)` = UTF-8 字节 / 4 向上取整，格式仍为 `~N`（例如 `~1.2k`；content 为空显示 `~0`）。它统计的是宿主提供的 `content` 正文（不含 frontmatter），**不是** listing/上下文占用量。
- 静态清单估算仍单独保留：详情页仍显示 `tokens: ~N (list entry estimate)`；技能预览弹窗的 `stats:` 行显示 `list entry`、`load cost`、`total cost`（打开预览时按需采样技能文件）。
- 均为静态估算，不代表实时上下文占用、累计消耗或计费量；列表正文为空时显示 `~0`。

**旧设置兼容（`settingsVersion: 2`）**
- 旧字段 `token` 与 `state` 仍会作为存储字段被兼容接受，但对应的设置行（`Token estimation`、`Header counts`）已移除，两项字段也不再影响侧边栏显示。
- 全新安装默认 `settingsVersion: 2`，带 `visibleSkills: 10`，并保留旧字段 `token: "listing"`、`state: "on"`（无害）。缺少 `visibleSkills` 的旧存储（包括 legacy 记录）会归一为 `10`；不在 `5`–`15` 整数范围内的值（包括旧值 `20/30/50/100`、非整数或非法类型）也会回退为 `10`。
- 从旧版本升级时，不带 `settingsVersion: 2` 的已存储 `settings` 记录仍会被一次性归一（旧 `token` 值——包括历史上被持久化的默认值 `"off"`，以及 `metadata`、`instructions`、`load-delta`、`loaded-total`——归一为 `"listing"`）并连同 `settingsVersion: 2` 一起落盘；在 `settingsVersion: 2` 下显式存储的 `token: "off"` 会被原样保留。
- 旧的 durable `mcpView` 键已不再读写。

**设置持久化**：设置（包括 `visibleSkills`，允许整数范围 `5`–`15`，默认 `10`；缺失/非法/旧记录自动归一为 `10`）跨会话和重启保存，并在本地 TUI 实例间同步；折叠状态与当前标签按终端独立（本地 `prefs` memory）。

**版本号**：Settings 页在设置列表下方以右对齐的 muted 行（`manager-dialog.version`）显示插件版本 `v1.1.1`；它不是可选设置行，其它管理页不显示。发版时请同步更新 `src/version.ts` 与 `package.json` 的 `version`。

## 🧰 导入与删除技能

所有操作只发生在 `MCP & Skills` 管理弹窗的 SKILL 页，且只触碰两个白名单根目录：

| 作用域 | 技能根目录 | 暂存 / 回收目录（`skills/` 外的同级目录） |
| --- | --- | --- |
| `Project` | `<workspace>/.opencode/skills/` | `<workspace>/.opencode/.skill-staging/` 与 `.skill-trash/` |
| `User` | `~/.config/opencode/skills/` | `~/.config/opencode/.skill-staging/` 与 `.skill-trash/` |

**写操作仅限所选作用域**：写操作只会解析并创建其所选作用域的目录。以 **Project** 作用域导入或移入回收，只触碰 `<workspace>/.opencode/{skills,.skill-staging,.skill-trash}`，绝不会创建 `~/.config/opencode`；以 **User** 作用域导入或移入回收，只触碰 `~/.config/opencode/{skills,.skill-staging,.skill-trash}`，绝不会创建 `<workspace>/.opencode`。另一侧作用域的目录树不会作为副作用被创建或修改。已存在的白名单层级若被替换为 symlink（或解析到工作区／home 之外）仍会 fail-closed 拒绝，而不会跟随。

### 哪些技能可以移入回收

- 仅来源为**本地项目或用户**、并通过实时 `lstat`/`realpath` 复核的**直接一级子目录**（`<root>/<name>/SKILL.md`，且 `SKILL.md` 是常规非 symlink 文件）的技能可删。
- `builtin`、`plugin`、`external`/`unknown` 技能以及嵌套自定义路径只读展示（`Read-only skill · only local proj/user skills can be moved to trash`），不能删除或修改。
- 删除永不物理删除文件：以原子 `rename` 把技能目录移到 `skills/` 之外的同级 `.skill-trash/`，命名为 `<YYYYMMDD-HHmmss>-<name>`（重名时加 `-1`、`-2`、…）。确认页默认选中 `Cancel`。跨卷移动（`EXDEV`）直接报错并保留源目录，不降级为 copy+rm。

### 从本机目录导入

- 仅支持从本机已有的技能目录导入。输入**绝对路径**或 **`~/`** 路径；相对路径与 `~other` 会被拒绝，空串、控制字符、超过 1024 字符的输入同样拒绝。
- 源目录根部必须含常规、非 symlink 的 **`SKILL.md`**；目标目录名取源目录 basename。
- 目录名规则：`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`；拒绝含 `..`、尾随点以及 Windows 保留名（`CON`、`PRN`、`AUX`、`NUL`、`COM1`–`COM9`、`LPT1`–`LPT9`，包括 `CON.txt` 这类带扩展名形式）。
- 源目录树中任意 symlink 一律拒绝（文件、目录或 `SKILL.md` 本身）。
- 限额：500 个文件、1500 个条目、总大小 5 MiB、单文件 4 MiB、目录深度 12。
- 绝不覆盖任何同名目标：已存在的目标——非空目录、**空目录**、普通文件、symlink、悬空 symlink——全部拒绝。
- 暂存在 `skills/` **之外**的同级 `.skill-staging/<16 位十六进制随机名>`（与目标同卷，保证 `rename` 原子性）。使用 `COPYFILE_EXCL` 复制（先非 `SKILL.md` 文件，最后 `SKILL.md`），再把暂存目录原子 `rename` 到位。`EXDEV` 直接报错而不降级为 copy+rm；失败时不残留暂存目录。
- **TOCTOU 残余风险**：扫描源目录树后，复制每个文件前会立刻 `lstat` 复核（非 symlink、`dev`/`ino` 一致、大小未变）。本机恶意并发进程若在复核与复制之间的毫秒级窗口替换文件，仍无法完全阻止；请只导入你信任的目录。

### 刷新核验与 warning

导入或移入回收成功后，包装层按 `skill.invalidate(location)` → `clearFileSamples(location)` → `refreshSkills(location)` 刷新（`refreshSkills` 既有语义与 `skill.updated` 等事件驱动刷新路径均未改动），并用 `canonicalPathSync` 对双侧路径做规范化比较来核验注册表是否反映变更——`canonicalPathSync` 会对最近存在的祖先做 `realpathSync` 再拼回缺失后缀，因此即使目录已移入回收，`/tmp` → `/private/tmp` 这类 symlink 别名仍能一致匹配。

- 注册表已反映变更 → 绿色 success notice 与 toast。
- 未反映时，**600 ms** 后做一次二次复查；此时已反映 → success。
- 仍未反映 → 诚实的**黄色 warning**：`Files updated (<name>), but OpenCode's skill registry has not refreshed yet. Restart OpenCode TUI or refresh skills manually to update the list.` 不谎报成功，也不诱导重试（不要重复导入/重复移入）。

### 安全防护

- 项目侧：`.opencode`、`skills`、`.skill-staging`、`.skill-trash` 逐层检查，每层拒绝 symlink，且必须位于真实 workspace 之内。
- 用户侧：`~/.config` 允许是指向 home 内部的软链；其下的 `opencode`、`skills`、`.skill-staging`、`.skill-trash` 逐层拒绝 symlink。
- 同一技能根目录的写操作在进程内串行执行；使用前会重新 `realpath` 复核目标目录；全模块唯一的递归 `rm` 只用于清理插件自己创建的 16 位十六进制暂存目录，并有严格归属守卫。

### 恢复被移入回收的技能

1. 关闭 TUI。
2. 把回收目录移回对应技能根并改为原名：
   - 项目：`<workspace>/.opencode/.skill-trash/<stamp>-<name>` → `<workspace>/.opencode/skills/<name>`
   - 用户：`~/.config/opencode/.skill-trash/<stamp>-<name>` → `~/.config/opencode/skills/<name>`
   - 若目录名带 `-1`/`-2` 这类冲突后缀，改名为原 `<name>`。
3. 重启 TUI，技能即重新被发现。

> **预案（默认未启用）**：回收目录位于 `skills/` 之外，预期不会被宿主扫描。如果未来宿主版本会扫描 `.skill-trash`，按既定预案会在移入回收后把回收目录内的 `SKILL.md` 改名为 `SKILL.md.trashed`，恢复时先把 `SKILL.md.trashed` 改回 `SKILL.md` 再移回 `skills/`（确认页与文案也会同步说明）。当前构建下 `.skill-trash` 中的 `SKILL.md` 保持原名不变。

## 🎨 配色

### 侧边栏标题栏

| 项目 | 颜色 |
| --- | --- |
| 折叠箭头 `▼` / `▶` | dark 白色 / light 黑色 |
| MCP 徽章背景（选中 / 未选中） | 选中：`theme.hue.accent[200]`，hover `mixRgba(selectedBg, theme.hue.accent[300], 0.25)`；未选中：`mixRgba(theme.background.base, theme.hue.accent[400], 0.30)`，hover `mixRgba(unselectedBg, theme.hue.accent[400], 0.20)` |
| MCP 徽章前景（图标 `⧉` `U+29C9`、标签、数量胶囊） | 选中：`pickContrastColor(selectedBg, [theme.background.base, theme.text.base, theme.hue.accent[900]])`，标签加粗；未选中：原始 `pickContrastColor(unselectedBg, [theme.hue.accent[200], theme.hue.accent[800], theme.hue.accent[900]])` 与 `unselectedBg` 按 0.35 混合降权（hover 0.15），标签不加粗；图标始终加粗 |
| MCP 数量胶囊背景 | 选中：`mixRgba(selectedBg, theme.hue.accent[600], 0.32)`，前景 `pickContrastColor(countBg, [theme.background.base, theme.text.base, theme.hue.accent[900], theme.hue.accent[100]])`；未选中：`mixRgba(hovered ? hoverBg : unselectedBg, theme.hue.accent[600], 0.35)`，前景沿用未选中降权色 |
| SKILL 徽章背景（选中 / 未选中） | 选中：`green`（`theme.text.feedback.success.base`），hover `mixRgba(selectedBg, theme.text.base, 0.15)`；未选中：`mixRgba(theme.background.base, green, 0.26)`，hover `mixRgba(unselectedBg, green, 0.20)` |
| SKILL 徽章前景（图标 `❖` `U+2756`、标签、数量胶囊） | 选中：`pickContrastColor(selectedBg, [theme.background.base, theme.text.base])`，标签加粗；未选中：原始 `pickContrastColor(unselectedBg, [green, mixRgba(green, theme.text.base, 0.55)])` 与 `unselectedBg` 按 0.35 混合降权（hover 0.15），标签不加粗；图标始终加粗 |
| SKILL 数量胶囊背景 | 选中：`mixRgba(selectedBg, theme.background.base, 0.32)`，前景 `pickContrastColor(countBg, [theme.background.base, theme.text.base])`；未选中：`mixRgba(hovered ? hoverBg : unselectedBg, green, 0.35)`，前景沿用未选中降权色 |
| 徽章间隔 | 徽章之间的空白（无分隔符字符） |
| 徽章行 | 单行高；选中与未选中徽章都带各自彩色胶囊底纹，无外边框，下方不绘制内容 |
| 状态点 | 0 个服务器或至少配置了一个服务器且全部 `connected` 时留空（空格占位，不显示 `•`）；任一 `failed` 红色（`feedback.error.base`）；任一 `needs_auth` 黄色（`feedback.warning.base`）；任一 `disabled`/`pending` muted；槽宽保留使齿轮不移动 |
| 竖线 `│` | `text.muted`（无点击行为） |
| 刷新 `↻` | `text.muted`；hover 为 `text.base`，背景 `background.raised.base`；刷新中保持 muted |
| 齿轮 `⚙` | `text.muted`；hover 为 `text.base`，背景 `background.raised.base` |

### Skills

| 项目 | 颜色 |
| --- | --- |
| 空闲、未加载的技能圆点与名称（含隐藏技能） | 白色 / 黑色 |
| 技能工具调用运行／流式／等待中的圆点 | 主题成功色（绿色）点阵旋转动画 |
| 成功加载后的已用圆点（`•`） | 蓝色（`#60a5fa`），直到点击或压缩重置 |
| 已加载技能名称（包括隐藏技能） | 白色 / 黑色 |
| 4 列来源短标签与 `more` 行 | 主题灰色（muted） |

### MCP

| 项目 | 颜色 |
| --- | --- |
| 已连接服务器名称 | 白色 / 黑色 |
| 已连接服务器空闲圆点 | 白色 `•`（与 Skills 空闲圆点一致） |
| MCP 工具调用运行／流式／等待中的圆点 | 主题成功色（绿色）点阵旋转动画 |
| 已用服务器圆点（`•`） | 蓝色（`#60a5fa`），直到点击行消除 |
| `failed` 的圆点、名称与 `Error` 状态 | 主题错误色（红色） |
| `needs_auth` 的圆点、名称与 `Sign in` 状态 | 主题警告色（黄色） |
| `pending` / `disabled` 的圆点与状态文字 | 主题灰色（muted） |
| 空态 `No MCP servers configured` | 主题灰色（muted） |

### 管理弹窗

| 项目 | 颜色 |
| --- | --- |
| 选中的导航页、选中行、聚焦的值/操作按钮 | `background.action.primary.focused` / `text.action.primary.focused` |
| Footer notice | error 红 / warning 黄 / success 绿 / info muted |
| Footer 操作提示与页面 meta 行 | muted |
| MCP 页中的状态文字 | `failed` 红、`needs_auth` 黄，其余 muted |
| 只读技能说明与详情字段 | muted |

颜色随当前模式／主题更新。

## 💡 注意事项

- **压缩后重置**：OpenCode 的上下文压缩（`/compact`）是有损的，不保证压缩后继续遵循技能指令。压缩成功会重置技能的加载标记（以及蓝色已用标记），重新成功加载才再次高亮。`loaded` 统计会话开始或最近一次成功压缩后加载成功的不同技能数，不是调用次数；未加载不代表上下文中已没有技能文本。
- **预览**：优先读取本地可读的 `SKILL.md`，否则展示宿主注册正文；内容可能不同于模型输入。Ctrl+点击渲染后的 HTTP(S) 链接可在浏览器打开。预览弹窗展示完整的 `stats:` 行（`list entry` / `load cost` / `total cost`），打开时会按需采样技能文件；管理弹窗的 SKILL 列表显示 SKILL.md 正文大小估算（`~N`，UTF-8 字节 / 4），静态清单估算（`~N`）保留在详情页。侧边栏本身不显示 token 估算，侧边栏列表也从不采样文件。
- **MCP 重连**：`failed` 或 `disabled` 服务器的状态文字可点击重连，管理弹窗的 MCP 页也提供同样的重试。重连调用 OpenCode 的 MCP `connect` 接口，因此超时与重试行为跟随你的 OpenCode 配置（例如该服务器的 `timeout.startup`）。`needs_auth` 不会由本插件自动授权，请使用 `/mcps` 或对应认证流程。`disabled` 可能来自手动断开或配置禁用；点击后由宿主尝试连接。
- **MCP 配置**：插件从不修改 MCP 配置、不处理认证凭据；搜索、错误详情与切换/连接/断开/登录都交给原版 MCP 弹窗。
- **无数据收集**：本插件纯本地运行，无遥测、无网络请求，不内置任何 MCP／技能配置。展示内容均来自当前 OpenCode 会话的宿主数据（以及你主动导入或移入回收的本地目录）。
- **回滚**：磁盘上的 `mcpView` 未被删除，回滚到旧版本后其原有折叠状态仍可用；本版本写入的 `settingsVersion: 2` 与 `token: "listing"` 会被旧版本忽略/接受。`.skill-trash` 中的技能从未被物理删除。

## 📁 源码结构

```text
opencode-skills-mcp-tui/
├── src/
│   ├── tui.tsx                      # 插件注册、槽位挂载、预览/附件流程、管理操作刷新包装、设置迁移接线、命令
│   ├── sidebar-types.ts             # 共享类型：SidebarTab、DialogPage、SkillAdminRow
│   ├── settings-migrate.ts          # CURRENT_SETTINGS_VERSION、defaultStoredSettings() 工厂（visibleSkills 10）、migrateStoredSettings
│   ├── version.ts                   # PLUGIN_VERSION（Settings 页显示版本号，与 package.json 同步）
│   ├── color-utils.ts               # RGBA 混色、相对亮度与对比前景选择
│   ├── skill-source.ts              # canonicalPathSync（最近存在祖先）、来源分类、4 字符短标签
│   ├── skill-admin.ts               # 白名单技能导入与移入回收协议（限额、暂存、回收）
│   ├── skill-data.ts                # 技能可见性、加载状态与 token 估算
│   ├── mcp-data.ts                  # MCP 服务器名匹配与工具调用提取
│   ├── open-link.ts                 # Ctrl+点击打开链接
│   └── components/
│       ├── skills-mcp-bar.tsx       # 合并折叠栏、标题宽度档位、状态点、齿轮
│       ├── skills-panel.tsx         # SKILL 标签内容：行、更多/收起
│       ├── mcp-panel.tsx            # MCP 标签内容与状态操作
│       ├── skills-dialog.tsx        # MCP & Skills 管理弹窗（MCP / SKILL / Filter / Settings 四页）
│       └── activity-spinner.tsx     # 共用的空闲/已用/调用中指示器
├── scripts/                         # 构建与打包校验
├── test/                            # 回归与单元测试
│   ├── skills-panel.test.tsx        # 侧边栏/弹窗回归套件（槽位、键盘、鼠标、管理流程）
│   ├── skill-admin.test.ts          # 导入/回收安全与限额测试
│   ├── skill-source.test.ts         # 来源分类与 canonical 路径别名测试
│   ├── settings-migrate.test.ts     # v2 设置迁移与默认值工厂测试
│   ├── color-utils.test.ts          # 颜色混色/对比度测试
│   └── skill-data / mcp-data / open-link / runtime-imports 测试
├── assets/                          # 演示与界面截图素材（demo.gif、侧边栏/管理弹窗 PNG）
├── dist/tui.js                      # 生成的 TUI 构建产物（已提交）
├── index.ts                         # 宿主要求的空操作 server 入口
├── tui.tsx                          # 转出 dist/tui.js 的包入口
├── README.md / README.zh-CN.md
└── LICENSE (MIT)
```

## 🛠️ 本地开发

使用 [Bun](https://bun.sh)：

```bash
bun install
bun run typecheck
bun run test        # 全量回归：bun test --conditions=browser --preload @opentui/solid/preload
bun run compile     # 类型检查 + 构建 dist/tui.js
bun run test:package # npm pack + 安装后冒烟测试
```

- 源码中的 `@opencode/*` 导入保持 type-only；编译产物中不允许运行时 `@opencode` 导入（有测试守护）。
- `bun run test` 运行全量套件：纯模块单元测试（`settings-migrate`、`skill-source`、`skill-admin`、`color-utils`、`skill-data`、`mcp-data`、`open-link`、runtime imports）加上 `test/skills-panel.test.tsx` 的 TUI 回归套件。
- 若要直接针对编译产物（而非 `src/`）运行侧边栏/弹窗回归套件，可把 `PLUGIN_TEST_ENTRY` 指向 bundle 路径：

  ```bash
  PLUGIN_TEST_ENTRY=../dist/tui.js bun test --conditions=browser --preload @opentui/solid/preload test/skills-panel.test.tsx
  ```

  该路径相对 `test/` 解析，因此写 `../dist/tui.js`（或绝对路径 `$PWD/dist/tui.js`）。
- `dist/tui.js` 是生成产物；发布前运行 `bun run compile` 后一并提交。
- CI 在原版设置的 Windows runner 上执行 typecheck 与测试。

## 🙏 致谢与许可

- 源自 [aihaipeng/opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui)（MIT）。Skills 侧栏、预览弹窗与 token 估算等设计来自原项目。
- 本分支的 MCP 标签、MCP/SKILL 合并折叠栏、`MCP & Skills` 管理弹窗、白名单技能导入/回收、活动指示动画、已用标记消除、状态点击重连、原版 MCP 管理入口、测试与文档由 [VipCrazyMaster](https://github.com/VipCrazyMaster) 维护。

基于 [MIT 许可证](LICENSE) 开源。
