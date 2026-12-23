# 🧩 opencode-skills-mcp-tui

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://github.com/VipCrazyMaster/opencode-skills-mcp-tui/stargazers"><img src="https://img.shields.io/github/stars/VipCrazyMaster/opencode-skills-mcp-tui?style=flat" alt="GitHub stars"></a>
</p>

一个面向 [OpenCode](https://opencode.ai) 终端界面的 **Skills + MCP 侧边栏插件**：在同一个侧边栏里查看技能加载/调用状态、预览 `SKILL.md`、估算技能 token、插入 `@技能` 附件；同时查看 MCP 服务器状态与工具调用、在掉线时一键重连，并直达原版 MCP 管理弹窗。

> 基于 [aihaipeng](https://github.com/aihaipeng) 的 [opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui)（MIT）扩展。本分支新增 MCP 侧边栏、活动指示动画、点击名称消除已用蓝星、点击状态文字重连、`⚙` 打开原版 MCP 弹窗等。

![技能面板演示](assets/demo.gif)

## ✨ 功能

### Skills 侧边栏
- 按当前会话列出技能，并展示已加载、调用中、隐藏等状态。
- **子 Agent 聚合**：当前会话派生的子 Agent 加载或调用技能时，状态会聚合到父会话 Skills 侧边栏（置顶、已用星、绿色旋转）；无需切到子会话即可看到，隐藏技能被加载后也会出现。
- **蓝色小星星 `✦`** 标记当前阶段加载过（用过）的技能；**点击技能名称/行可消除该会话中的星星**，同时按设置执行预览或 `@提及`。
- **绿色点阵旋转动画** 表示该技能的工具调用正在运行/流式输出/等待中；调用结束后恢复蓝色已用星。
- 只读预览 `SKILL.md`：主题化 Markdown 渲染、支持选择/复制文本、Ctrl+点击 HTTP(S) 链接打开浏览器。
- 通过可配置的鼠标键从侧边栏向输入框插入原生技能附件（`@skill-id`）。
- 静态 token 估算：清单条目、加载成本或总成本。
- `/skills-sidebar` 打开设置面板；设置跨会话/重启持久化并在本地 TUI 实例间同步，折叠状态按终端独立保存。

### MCP 侧边栏
- 列出当前会话位置配置的所有 MCP 服务器及其实时状态。
- **调用中**：某个 MCP 服务器有工具调用正在运行/流式输出/等待时，圆点显示为绿色点阵旋转动画。
- **已用过**：本会话调用过该服务器后，圆点变为**蓝色小星星 `✦`**；**点击 MCP 名称/行消除星星**，恢复白色圆点。
- **状态颜色与文案**：

  | 状态 | 圆点 | 名称 | 状态文字 | 说明 |
  | --- | --- | --- | --- | --- |
  | `connected` | 白色 `•` | 白色 | `Connected`（灰） | 正常空闲 |
  | `failed` | 红色 | 红色 | `Error`（红，带下划线） | 连接失败；点击状态可重试 |
  | `needs_auth` | 黄色 | 黄色 | `Sign in`（黄） | 需要认证 |
  | `pending` | 灰色 | 白色 | `Connecting`（灰） | 正在连接握手 |
  | `disabled` | 灰色 | 白色 | `Disabled`（灰，带下划线） | 已断开/禁用；点击状态可重连 |

- **点击状态重连**：左键点击 `Error` 或 `Disabled` 状态下划线文字，会调用宿主的 MCP `connect` API；连接进行中重复点击会被忽略；重连失败会弹出错误 toast，并可再次点击重试。点击服务器行本身只负责消除已用蓝星，不会误触发重连。
- **原版 MCP 弹窗入口**：点击 MCP 标题旁的 **`⚙`** 图标，打开 OpenCode 原生的 **MCP servers** 弹窗（与输入 `/mcps` 相同）：可搜索服务器、查看错误详情，选中后按 `Space` 切换操作（按状态为 **retry / connect / disconnect / sign in**）。
- 配置超过 2 个服务器时 MCP 面板可折叠；折叠后标题显示 `(N active[, M errors])`，errors 统计 `failed` + `needs_auth`。折叠状态用独立的 `mcpView` 存储，与 Skills 面板互不影响。
- 插件只调用宿主公开接口（`ctx.data`、`ctx.client.mcp.connect`、`ctx.keymap.dispatch("mcp.list")`），不修改 MCP 配置，也不自行处理认证凭据。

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

## ⚙️ Skills 侧边栏设置

在 TUI 中运行 `/skills-sidebar` 打开设置面板。

| 设置 | 简要说明 | 可选值 |
| --- | --- | --- |
| Show sidebar | 显示／隐藏整个侧边栏 | `on` / `off` |
| Display scope | 选择技能显示范围（见下方说明） | `model-visible` / `registered` / `loaded-only` |
| Token estimation | 显示静态 token 估值 | `list entry` / `load cost` / `total cost` / `off` |
| Header counts | 显示 Skills 标题中的技能数量 | `on` / `off` |
| Skill overview | 打开只读预览的鼠标键 | `left-click` / `middle-click` / `right-click` / `off` |
| Insert @mention | 向输入框插入原生技能附件的鼠标键 | `left-click` / `middle-click` / `right-click` / `off` |

**Display scope**
- `model-visible`：模型可发现并自动调用的技能。
- `loaded-only`：仅显示当前阶段成功加载的技能，包括隐藏技能。
- `registered`：宿主当前目录注册的全部技能，包括隐藏技能；所有技能统一按普通样式显示（是否当前 Agent 可调用请用 `model-visible` 范围区分）。

**隐藏技能**：因元数据或权限规则未进入模型可用清单，不供自动发现／调用，但仍可通过 `@skill-id` 显式加载。

各范围均保留当前阶段已加载的 ID；已加载及当前调用中的技能（包括隐藏技能）置顶。当前活跃回合中被调用的技能显示绿色点阵旋转动画，回合结束后恢复。自动调用仍遵循宿主权限规则；显示范围与隐藏面板都不会修改权限。

**Token estimation**
- `list entry`：模型可见清单条目（ID、名称、描述）的预计 token，不含技能正文；隐藏项为 `0`。
- `load cost`：一次普通加载预计新增的 token，包含正文及宿主附加信息。
- `total cost`：单个技能的 `list entry + load cost`。

均为静态估算，不代表实时上下文占用、累计消耗或计费量；未知值显示 `-`。

**设置持久化**：设置跨会话和重启保存，并在本地 TUI 实例间同步；折叠状态属于当前终端。

## 🎨 配色

### Skills
| 项目 | 颜色 |
| --- | --- |
| Skills 标题与展开／折叠箭头 | dark 白色 / light 黑色 |
| 空闲、未加载的技能圆点与名称（含隐藏技能） | 白色 / 黑色 |
| 技能工具调用运行／流式／等待中的圆点 | 主题成功色（绿色）点阵旋转动画 |
| 成功加载后的已用圆点（`✦`） | 蓝色（`#60a5fa`），直到点击或压缩重置 |
| 已加载技能名称（包括隐藏技能） | 白色 / 黑色 |
| 标题计数、token 估值 | 主题灰色（muted） |

### MCP
| 项目 | 颜色 |
| --- | --- |
| MCP 标题、展开／折叠箭头、已连接服务器名称 | 白色 / 黑色 |
| 已连接服务器空闲圆点 | 白色 `•`（与 Skills 空闲圆点一致） |
| MCP 工具调用运行／流式／等待中的圆点 | 主题成功色（绿色）点阵旋转动画 |
| 已用服务器圆点（`✦`） | 蓝色（`#60a5fa`），直到点击行消除 |
| `failed` 的圆点、名称与 `Error` 状态 | 主题错误色（红色） |
| `needs_auth` 的圆点、名称与 `Sign in` 状态 | 主题警告色（黄色） |
| `pending` / `disabled` 的圆点、状态文字、标题摘要 | 主题灰色（muted） |
| `⚙` 管理图标 | 主题灰色（muted） |

颜色随当前模式／主题更新。

## 💡 注意事项

- **压缩后重置**：OpenCode 的上下文压缩（`/compact`）是有损的，不保证压缩后继续遵循技能指令。压缩成功会重置技能的加载标记（以及已用蓝星），重新成功加载才再次高亮。`loaded` 统计会话开始或最近一次成功压缩后加载成功的不同技能数，不是调用次数；未加载不代表上下文中已没有技能文本。
- **预览**：优先读取本地可读的 `SKILL.md`，否则展示宿主注册正文；内容可能不同于模型输入。Ctrl+点击渲染后的 HTTP(S) 链接可在浏览器打开。
- **MCP 重连**：`failed` 或 `disabled` 服务器的状态文字可点击重连；重连调用 OpenCode 的 MCP `connect` 接口，因此超时与重试行为跟随你的 OpenCode 配置（例如该服务器的 `timeout.startup`）。`needs_auth` 不会由本插件自动授权，请使用 `/mcps` 或对应认证流程。`disabled` 可能来自手动断开或配置禁用；点击后由宿主尝试连接。
- **无数据收集**：本插件纯本地运行，无遥测、无网络请求，不内置任何 MCP／技能配置。展示内容均来自当前 OpenCode 会话的宿主数据。

## 📁 源码结构

```text
opencode-skills-mcp-tui/
├── src/
│   ├── tui.tsx                      # 插件注册、侧栏槽位、预览与附件流程
│   ├── skill-data.ts                # 技能可见性、加载状态与 token 估算
│   ├── mcp-data.ts                  # MCP 服务器名匹配与工具调用提取
│   ├── open-link.ts                 # Ctrl+点击打开链接
│   └── components/
│       ├── skills-panel.tsx         # Skills 侧栏区块
│       ├── skills-dialog.tsx        # Skills 侧栏设置弹窗
│       ├── mcp-panel.tsx            # MCP 侧栏区块与状态操作
│       └── activity-spinner.tsx     # 共用的空闲/已用/调用中指示器
├── scripts/                         # 构建与打包校验
├── test/                            # 回归测试（技能、MCP、运行时导入）
├── assets/                          # 演示素材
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
bun run test          # 全量回归测试
bun run compile       # 类型检查 + 构建 dist/tui.js
bun run test:package  # npm pack + 安装后冒烟测试
```

- 源码中的 `@opencode/*` 导入保持 type-only；编译产物中不允许运行时 `@opencode` 导入（有测试守护）。
- `dist/tui.js` 是生成产物；发布前运行 `bun run compile` 后一并提交。
- CI 在原版设置的 Windows runner 上执行 typecheck 与测试。

## 🙏 致谢与许可

- 源自 [aihaipeng/opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui)（MIT）。Skills 侧栏、预览弹窗与 token 估算等设计来自原项目。
- 本分支的 MCP 侧栏、活动指示动画、已用蓝星消除、状态点击重连、原版 MCP 弹窗入口、测试与文档由 [VipCrazyMaster](https://github.com/VipCrazyMaster) 维护。

基于 [MIT 许可证](LICENSE) 开源。
