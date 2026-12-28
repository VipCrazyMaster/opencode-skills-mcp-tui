# 🧩 opencode-skills-mcp-tui

<p align="center">
  <a href="../README.md">English</a> | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://github.com/VipCrazyMaster/opencode-skills-mcp-tui/stargazers"><img src="https://img.shields.io/github/stars/VipCrazyMaster/opencode-skills-mcp-tui?style=flat" alt="GitHub stars"></a>
</p>

一个面向 [OpenCode](https://opencode.ai) 终端界面的 **MCP 服务器 + Skills 合并折叠侧边栏插件**：查看 MCP 状态与调用、点击状态重连、查看技能状态、预览 `SKILL.md`、插入 `@技能` 附件，以及从本机目录导入技能或把它移入可恢复的回收目录。

## ✨ 功能

### MCP & Skills 侧边栏

| SKILL 标签 | MCP 标签 |
| --- | --- |
| ![合并侧边栏 — SKILL 标签](assets/sidebar-skill.png) | ![合并侧边栏 — MCP 标签](assets/sidebar-mcp.png) |

- **单一折叠栏**：`▼`/`▶` 折叠开关、**MCP** 与 **SKILL** 两个标签（纯数字计数）、`│` 竖线、`↻` 刷新和 `⚙` 管理齿轮。点击徽章切换标签；只有开关会折叠侧边栏。
- **MCP 标签**：
  - 列出当前位置配置的所有 MCP 服务器及实时状态：`Connected`、`Connecting`、`Disabled`、`Sign in`、`Error`；错误服务器置顶。
  - 正在进行的工具调用显示旋转动画；已用过的服务器显示蓝色 `•`，点击行可清除标记。
  - 点击 `Error` / `Disabled` 状态文字重试；**刷新**（`↻`）会重连 `failed` 服务器并重新扫描技能。
- **SKILL 标签**：
  - 列出技能，显示已加载/已用蓝点及调用中旋转动画；`▸ N more` / `▾ Show less` 折叠列表。
  - 已加载及调用中的技能置顶；子 Agent 会话的调用状态会聚合到父会话。
  - 在主题化 Markdown 弹窗中只读预览 `SKILL.md`，或按配置的鼠标键插入原生 `@skill-id` 附件。
  - `Show sidebar = off` 会隐藏 SKILL 徽章并强制激活 MCP 标签；管理弹窗仍可用。

### MCP & Skills 管理弹窗

通过 `⚙` 齿轮、`/skills-sidebar` 或 `Open MCP & Skills manager` 命令打开，包含四页：**`MCP | SKILL | Filter | Settings`**。

- **MCP 页**：服务器列表与状态、重试 `failed`/`disabled` 服务器，以及 `Open native MCP management`（打开原版 `/mcps` 弹窗）。
- **SKILL 页**：已注册技能列表与来源标签（`proj`、`user`、`plug`、`core`、`ext`）、SKILL.md 大小估算（`~N`）、详情、导入本地技能、移入回收；预览弹窗还显示 `chars` / `list entry` / `load cost` / `total cost` 统计。
- **Filter 页**：按 MCP 状态/名称、SKILL 来源/名称筛选；只影响管理弹窗列表，不影响侧边栏。
- **Settings 页**：配置侧边栏显示与鼠标操作（见下方「设置」）。

### 命令

| 命令 | 作用 |
| --- | --- |
| `/skills-sidebar`（`opencode-skills-mcp-tui.sider`） | 打开管理弹窗的 Settings 页 |
| `Show MCP sidebar tab`（`opencode-skills-mcp-tui.tab.mcp`） | 切到 MCP 标签并展开 |
| `Show SKILL sidebar tab`（`opencode-skills-mcp-tui.tab.skill`） | 切到 SKILL 标签并展开 |
| `Toggle MCP & Skills sidebar`（`opencode-skills-mcp-tui.toggle`） | 折叠 / 展开侧边栏 |
| `Open MCP & Skills manager`（`opencode-skills-mcp-tui.manage`） | 在当前标签页打开管理弹窗 |

命令面板中的这些命令没有默认快捷键。

## 📦 安装

要求 **OpenCode ≥ 2.0** 且使用终端界面（已在 OpenCode 2.6.3 上验证）。

### 从 npm 安装（推荐）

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
bun run compile   # 仅修改 src/ 后需要
```

把绝对路径的 `file://` URL 加入 OpenCode 配置（`opencode.json` / `opencode.jsonc`，或 TUI `cli.json`）的 `plugins` 数组：

```json
{
  "plugins": ["file:///absolute/path/to/opencode-skills-mcp-tui"]
}
```

安装或重新构建后重启 TUI 生效。

## 🚀 使用

### 侧边栏

- **切换标签**：点击 `MCP` 或 `SKILL` 徽章（同时展开侧边栏）。
- **折叠 / 展开**：点击 `▼` / `▶`，或运行 `Toggle MCP & Skills sidebar`。
- **刷新**：点击 `↻`，重连 `failed` 的 MCP 服务器（不处理 `needs_auth` / `disabled`）并重新扫描技能。
- **管理**：点击 `⚙`，或运行 `/skills-sidebar`。
- **清除已用标记**：点击已用 MCP 服务器或技能行。
- **技能预览 / 插入附件**：使用 Settings 中配置的鼠标键。

### 设置

通过 `/skills-sidebar` 或管理弹窗的 `Settings` 页打开。

| 设置 | 说明 | 可选值 |
| --- | --- | --- |
| Show sidebar | `off` 时隐藏 SKILL 徽章并强制 MCP 激活 | `on` / `off` |
| Display scope | SKILL 标签列出的技能范围 | `model-visible` / `registered` / `loaded-only` |
| Visible skills | 折叠为 `▸ N more` 前显示的行数 | `5`–`15`（默认 `10`） |
| Skill overview | 只读预览的鼠标键 | `left-click` / `middle-click` / `right-click` / `off` |
| Insert @mention | 插入原生 `@skill` 附件的鼠标键 | `left-click` / `middle-click` / `right-click` / `off` |

### 导入与删除技能

在管理弹窗的 **SKILL** 页：

- **导入**：点击 `+ Import skill from local directory…`，输入绝对路径（或 `~/…`），选择 `Project` 或 `User`，然后 `Import`。
- **移入回收**：打开本地 `proj` 或 `user` 技能详情，选择 `Move to trash`；技能进入 `.skill-trash`，移回技能目录即可恢复。`plug`、`core`、`ext` 技能只读。
- 删除只作用于 `<workspace>/.opencode/skills` 与 `~/.config/opencode/skills` 的直接子目录。

## 🙏 致谢与许可

- 源自 [aihaipeng/opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui)（MIT）。Skills 侧栏、预览弹窗与 token 估算等设计来自原项目。
- 本分支的 MCP 标签、MCP/SKILL 合并折叠栏、管理弹窗、技能导入/回收、活动指示动画、重连与原版 MCP 集成、测试与文档由 [VipCrazyMaster](https://github.com/VipCrazyMaster) 维护。

基于 [MIT 许可证](LICENSE) 开源。
