# 🧩 opencode-skills-mcp-tui

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://github.com/VipCrazyMaster/opencode-skills-mcp-tui/stargazers"><img src="https://img.shields.io/github/stars/VipCrazyMaster/opencode-skills-mcp-tui?style=flat" alt="GitHub stars"></a>
</p>

One sidebar for **Skills and MCP servers** in the [OpenCode](https://opencode.ai) terminal UI: see which skills are loaded or running, preview `SKILL.md`, estimate skill tokens, insert `@skill` attachments, watch MCP status and active calls, and reconnect MCP servers without leaving the session.

> Built on [opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui) by [aihaipeng](https://github.com/aihaipeng) (MIT). This fork adds the MCP sidebar, activity indicators, click-to-dismiss used stars, status-click reconnect, and a shortcut to OpenCode's native MCP dialog.

![Skills sidebar demo](assets/demo.gif)

## ✨ Features

### Skills sidebar
- Lists skills for the current session with loaded / invoking / hidden states.
- **Subagent aggregation**: skill loads and invocations from child sessions roll up into the parent session's Skills sidebar (pinned, used star, green spinner), including hidden skills once loaded.
- **Blue star `✦`** marks a skill that was loaded (used) in the current stage; **clicking the skill row dismisses its star** for this session. Clicking also performs the configured preview or `@mention` action.
- **Green braille spinner** animates rows whose skill tool call is currently running/streaming/pending; settled calls show the blue used star again.
- Read-only `SKILL.md` preview rendered with themed Markdown, text selection/copy, and Ctrl+click HTTP(S) links.
- Insert a native skill attachment (`@skill-id`) from the sidebar with a configurable mouse button.
- Static token estimates: per-list-entry cost, load cost, or total cost.
- Persisted settings dialog opened with `/skills-sidebar`; collapse per terminal, settings sync across TUI instances.

### MCP sidebar
- Shows every MCP server configured for the current session location and its live status.
- **Active calls**: a server whose MCP tool call is running/streaming/pending shows the green braille spinner in place of its bullet.
- **Used marker**: if a server was used in this session, its bullet becomes a **blue star `✦`**. **Click the MCP name/row to dismiss the star**; it returns to the normal white bullet.
- **Status colors and labels**:

  | Status | Bullet | Server name | Status label | Details |
  | --- | --- | --- | --- | --- |
  | `connected` | white `•` | white | `Connected` (muted) | Healthy, idle |
  | `failed` | red | red | `Error` (red, underlined) | Connection failed; click the label to retry |
  | `needs_auth` | yellow | yellow | `Sign in` (yellow) | Authentication required |
  | `pending` | gray | white | `Connecting` (gray) | Connection handshake in progress |
  | `disabled` | gray | white | `Disabled` (gray, underlined) | Disconnected / disabled; click the label to reconnect |

- **Click-to-reconnect**: click the underlined `Error` or `Disabled` status label (left click only) to call the host MCP `connect` API. Repeated clicks while a connection is in progress are ignored; a failed reconnect shows an error toast and can be retried. The server's row click is reserved for dismissing the used star.
- **Native MCP dialog shortcut**: click the **`⚙`** icon next to the `MCP` heading to open OpenCode's built-in **MCP servers** dialog (same as typing `/mcps`). It supports searching servers, viewing error details, and toggling each server with `Space` (**retry / connect / disconnect / sign in** depending on status).
- The MCP section collapses when more than two servers are configured. The heading shows `(N active[, M errors])` while collapsed; errors count `failed` + `needs_auth`. Collapse state is stored separately (`mcpView`) from the Skills panel.
- The plugin only calls public host APIs (`ctx.data`, `ctx.client.mcp.connect`, `ctx.keymap.dispatch("mcp.list")`). It does not edit MCP configuration or handle credentials itself.

## 📦 Install

Requires **OpenCode ≥ 2.0** and the terminal UI (TUI). Tested with OpenCode 2.6.3.

### From npm (recommended)

The package name is `opencode-skills-mcp-tui`:

```bash
opencode plugin add opencode-skills-mcp-tui
```

Remove it with:

```bash
opencode plugin remove opencode-skills-mcp-tui
```

### From GitHub

The compiled TUI bundle (`dist/tui.js`) is committed, so no build step is needed:

```bash
opencode plugin add github:VipCrazyMaster/opencode-skills-mcp-tui
```

Remove it with:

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

Then add the absolute `file://` URL to the `plugins` array in your OpenCode config (`opencode.json` / `opencode.jsonc`, or the TUI `cli.json` depending on your setup), for example:

```json
{
  "plugins": ["file:///absolute/path/to/opencode-skills-mcp-tui"]
}
```

Restart the TUI after installing or rebuilding.

## ⚙️ Skill sidebar settings

Run `/skills-sidebar` in the TUI to open the settings dialog.

| Setting | Description | Values |
| --- | --- | --- |
| Show sidebar | Show or hide the whole sidebar | `on` / `off` |
| Display scope | Which skills to list (see below) | `model-visible` / `registered` / `loaded-only` |
| Token estimation | Show static token estimates | `list entry` / `load cost` / `total cost` / `off` |
| Header counts | Show skill counts in the Skills heading | `on` / `off` |
| Skill overview | Mouse button for the read-only preview | `left-click` / `middle-click` / `right-click` / `off` |
| Insert @mention | Mouse button for inserting a native skill attachment | `left-click` / `middle-click` / `right-click` / `off` |

**Display scope**
- `model-visible`: skills the model can discover and invoke automatically.
- `loaded-only`: only skills successfully loaded in the current stage, including hidden ones.
- `registered`: every skill registered for the host's current directory, including hidden ones; all entries use the normal style (use `model-visible` to see which ones the current agent can call).

**Hidden skills** are omitted from the model's available list by metadata or permission rules. They are not offered for automatic discovery/invocation, but can still be explicitly loaded with `@skill-id`.

Every scope keeps current-stage loaded IDs. Loaded and currently invoked skills (including hidden ones) are pinned to the top. Skills invoked during the active assistant turn show the green braille spinner until the turn ends. Automatic invocation still follows host permission rules; display scope and hiding the panel do not change permissions.

**Token estimation**
- `list entry`: estimated tokens for a model-visible listing entry (ID, name, description) without the skill body; hidden entries cost `0`.
- `load cost`: estimated additional tokens for one ordinary load, including the body and host-added information.
- `total cost`: per-skill `list entry + load cost`.

These are static estimates, not live context usage, cumulative consumption, or billing; unavailable values show `-`.

**Settings persistence**: settings survive sessions and restarts and sync across local TUI instances. Collapse state is per terminal.

## 🎨 Colors

### Skills
| Item | Color |
| --- | --- |
| Skills title and expand/collapse arrow | white (dark mode) / black (light mode) |
| Idle unloaded skill bullets and names (hidden included) | white / black |
| Skill bullet while its tool call is running/streaming/pending | success green braille spinner |
| Used skill bullet (`✦`) after a successful load | blue (`#60a5fa`) until dismissed or compaction resets it |
| Loaded skill names, hidden included | white / black |
| Header counts, token estimates | muted |

### MCP
| Item | Color |
| --- | --- |
| MCP title, expand/collapse arrow, connected server name | white / black |
| Connected server idle bullet | white `•` (same as Skills idle bullets) |
| Server bullet while its MCP tool call is running/streaming/pending | success green braille spinner |
| Used server bullet (`✦`) after a settled call | blue (`#60a5fa`) until dismissed by clicking the row |
| Failed server bullet, name, and `Error` label | theme error color (red) |
| Auth-required server bullet, name, and `Sign in` label | theme warning color (yellow) |
| Pending/disabled bullet, status text, header summary | muted |
| `⚙` manage icon | muted |

Colors follow the active mode/theme and update when the theme changes.

## 💡 Notes

- **After compaction**: OpenCode's context compaction (`/compact`) is lossy and does not guarantee continued adherence to skill instructions. A successful compaction resets skill load markers (and used stars); a new successful load highlights the skill again. `loaded` counts distinct successfully loaded skills since session start or the latest successful compaction, not invocation counts; it does not mean no skill text remains in context.
- **Preview**: a locally readable `SKILL.md` takes priority; otherwise the host's registered body is shown. Rendered text may differ from model input. Ctrl+click rendered HTTP(S) links to open them in your browser.
- **MCP reconnect**: the status label of a `failed` or `disabled` server is clickable. Reconnect uses OpenCode's MCP `connect` API, so its timeout and retry behavior follow your OpenCode configuration (for example `timeout.startup` on that server). `needs_auth` servers are not auto-authorized by this plugin; use `/mcps` or your provider flow. A `disabled` state can mean manually disconnected here or disabled by configuration; clicking it asks the host to connect.
- **No data collection**: this plugin is local-only and has no telemetry, network requests, or bundled MCP/skill configuration. Everything displayed comes from the current OpenCode session's host data.

## 📁 Source structure

```text
opencode-skills-mcp-tui/
├── src/
│   ├── tui.tsx                      # Plugin setup, slots, preview and attachment flows
│   ├── skill-data.ts                # Skill visibility, load state and token estimates
│   ├── mcp-data.ts                  # MCP server-name matching and tool-call extraction
│   ├── open-link.ts                 # Ctrl+click link opening
│   └── components/
│       ├── skills-panel.tsx         # Skills sidebar section
│       ├── skills-dialog.tsx        # Skills sidebar settings dialog
│       ├── mcp-panel.tsx            # MCP sidebar section and status actions
│       └── activity-spinner.tsx     # Shared idle / used / invoking indicator
├── scripts/                         # Build and package validation
├── test/                            # Regression tests (skills, MCP, runtime imports)
├── assets/                          # Demo media
├── dist/tui.js                      # Generated TUI bundle (committed)
├── index.ts                         # Required no-op server entrypoint
├── tui.tsx                          # Package entry forwarding to dist/tui.js
├── README.md / README.zh-CN.md
└── LICENSE (MIT)
```

## 🛠️ Development

Use [Bun](https://bun.sh):

```bash
bun install
bun run typecheck
bun run test        # full regression suite
bun run compile     # typecheck + build dist/tui.js
bun run test:package # npm pack + installed-package smoke test
```

- Source keeps `@opencode/*` imports type-only; the compiled bundle has no runtime `@opencode` imports (guarded by tests).
- `dist/tui.js` is generated; commit it after running `bun run compile` when preparing a release.
- CI runs typecheck and tests on Windows (`bun`), matching the original upstream setup.

## 🙏 Credits & License

- Forked from [aihaipeng/opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui) (MIT). The skills sidebar design, preview dialog, and token-estimation logic originate there.
- MCP sidebar, activity indicators, used-star dismissal, status-click reconnect, native MCP dialog shortcut, tests, and docs in this fork are maintained by [VipCrazyMaster](https://github.com/VipCrazyMaster).

Licensed under the [MIT License](LICENSE).
