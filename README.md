> [!IMPORTANT]
> **已迁移 / Moved:** 本仓库已停止维护并归档，后续开发、发布与问题反馈统一迁移到 [opencode-plugin-suite](https://github.com/VipCrazyMaster/opencode-plugin-suite) 的 `packages/skills-mcp`。
> This repository is retired and archived; active development moved to [https://github.com/VipCrazyMaster/opencode-plugin-suite](https://github.com/VipCrazyMaster/opencode-plugin-suite) under `packages/skills-mcp`.

# 🧩 opencode-skills-mcp-tui

<p align="center">
  <a href="README.md">English</a> | <a href="docs/README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://github.com/VipCrazyMaster/opencode-skills-mcp-tui/stargazers"><img src="https://img.shields.io/github/stars/VipCrazyMaster/opencode-skills-mcp-tui?style=flat" alt="GitHub stars"></a>
</p>

One merged, collapsible sidebar bar for **MCP servers and Skills** in the [OpenCode](https://opencode.ai) TUI: check MCP status and active calls, reconnect servers, inspect skills, preview `SKILL.md`, insert `@skill` attachments, and import local skills or move them to a recoverable trash folder.

## ✨ Features

### MCP & Skills sidebar

| SKILL tab | MCP tab |
| --- | --- |
| ![Merged sidebar — SKILL tab](assets/sidebar-skill.png) | ![Merged sidebar — MCP tab](assets/sidebar-mcp.png) |

- **One collapsible bar**: `▼`/`▶` toggle, **MCP** and **SKILL** tabs with plain-digit counts, `│` divider, `↻` refresh, and `⚙` manager gear. Clicking a badge switches tabs; only the toggle collapses the bar.
- **MCP tab**:
  - Lists every MCP server for the current location with live status: `Connected`, `Connecting`, `Disabled`, `Sign in`, or `Error`; error servers are pinned on top.
  - Active tool calls show a spinner; used servers get a blue `•` marker that you can dismiss by clicking the row.
  - Click `Error` / `Disabled` status text to retry; **Refresh** (`↻`) reconnects `failed` servers and rescans skills.
- **SKILL tab**:
  - Lists skills with loaded/used blue bullets and an invoking spinner; `▸ N more` / `▾ Show less` folds the list.
  - Loaded and invoking skills are pinned on top; loaded state rolls up from subagent sessions.
  - Preview `SKILL.md` in a themed Markdown dialog, or insert a native `@skill-id` attachment with a configured mouse button.
  - `Show sidebar = off` hides the SKILL badge and forces the MCP tab; the manager dialog stays available.

### MCP & Skills manager dialog

Open with the `⚙` gear, `/skills-sidebar`, or the `Open MCP & Skills manager` command. Four pages: **MCP | SKILL | Filter | Settings**.

- **MCP page**: server list with status labels, retry a `failed`/`disabled` server, and `Open native MCP management` (opens the native `/mcps` dialog).
- **SKILL page**: registered skills with source labels (`proj`, `user`, `plug`, `core`, `ext`), SKILL.md content-size estimates (`~N`), detail view, local skill import, and move-to-trash; preview dialog shows `chars` / `list entry` / `load cost` / `total cost` stats.
- **Filter page**: local filters for MCP status/name and SKILL source/name; affects only the manager lists, not the sidebar.
- **Settings page**: configure sidebar display and mouse actions (see Settings below).

### Commands

| Command | What it does |
| --- | --- |
| `/skills-sidebar` (`opencode-skills-mcp-tui.sider`) | Open the manager dialog on Settings |
| `Show MCP sidebar tab` (`opencode-skills-mcp-tui.tab.mcp`) | Switch to the MCP tab and expand |
| `Show SKILL sidebar tab` (`opencode-skills-mcp-tui.tab.skill`) | Switch to the SKILL tab and expand |
| `Toggle MCP & Skills sidebar` (`opencode-skills-mcp-tui.toggle`) | Collapse / expand the bar |
| `Open MCP & Skills manager` (`opencode-skills-mcp-tui.manage`) | Open the manager dialog on the current tab |

The palette commands have no default keybindings.

## 📦 Install

Requires **OpenCode ≥ 2.0** with the terminal UI (tested with OpenCode 2.6.3).

### From npm (recommended)

```bash
opencode plugin add opencode-skills-mcp-tui
```

Remove:

```bash
opencode plugin remove opencode-skills-mcp-tui
```

### From GitHub

The compiled bundle (`dist/tui.js`) is committed, so no build step is needed:

```bash
opencode plugin add github:VipCrazyMaster/opencode-skills-mcp-tui
```

Remove:

```bash
opencode plugin remove github:VipCrazyMaster/opencode-skills-mcp-tui
```

### Local checkout

```bash
git clone https://github.com/VipCrazyMaster/opencode-skills-mcp-tui.git
cd opencode-skills-mcp-tui
bun install
bun run compile   # only needed after editing src/
```

Add the absolute `file://` URL to your OpenCode config (`opencode.json` / `opencode.jsonc`, or TUI `cli.json`) `plugins` array:

```json
{
  "plugins": ["file:///absolute/path/to/opencode-skills-mcp-tui"]
}
```

Restart the TUI after installing or rebuilding.

## 🚀 Usage

### Sidebar

- **Switch tabs**: click the `MCP` or `SKILL` badge; it also expands the bar.
- **Collapse / expand**: click `▼` / `▶` or run `Toggle MCP & Skills sidebar`.
- **Refresh**: click `↻` to reconnect `failed` MCP servers (not `needs_auth` / `disabled`) and rescan skills.
- **Manager**: click `⚙` or run `/skills-sidebar`.
- **Dismiss used markers**: click a used MCP server or skill row.
- **Skill preview / mention**: use the mouse buttons configured in Settings.

### Settings

Open **Settings** via `/skills-sidebar` or the manager dialog's `Settings` page.

| Setting | Description | Values |
| --- | --- | --- |
| Show sidebar | Hide the SKILL badge and force MCP active when `off` | `on` / `off` |
| Display scope | Skills listed in the SKILL tab: model-visible, registered, or loaded-only | `model-visible` / `registered` / `loaded-only` |
| Visible skills | Rows shown before `▸ N more` / `▾ Show less` | `5`–`15` (default `10`) |
| Skill overview | Mouse button for read-only preview | `left-click` / `middle-click` / `right-click` / `off` |
| Insert @mention | Mouse button for native `@skill` attachment | `left-click` / `middle-click` / `right-click` / `off` |

### Importing and deleting skills

In the manager dialog's **SKILL** page:

- **Import**: choose `+ Import skill from local directory…`, enter an absolute path (or `~/…`), choose `Project` or `User`, then `Import`.
- **Move to trash**: open a local `proj` or `user` skill's detail and choose `Move to trash`; it goes to `.skill-trash` and can be restored by moving it back into the skills folder. `plug`, `core`, and `ext` skills are read-only.
- Deletion only touches direct children of `<workspace>/.opencode/skills` and `~/.config/opencode/skills`.

## 🙏 Credits & License

- Forked from [aihaipeng/opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui) (MIT). The skills sidebar design, preview dialog, and token-estimation logic originate there.
- MCP tab, merged MCP/SKILL bar, manager dialog, skill import/trash, activity indicators, reconnect/native MCP integration, tests, and docs in this fork are maintained by [VipCrazyMaster](https://github.com/VipCrazyMaster).

Licensed under the [MIT License](LICENSE).
