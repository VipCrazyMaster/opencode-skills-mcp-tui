# 🧩 opencode-skills-mcp-tui

<p align="center">
  <a href="README.md">English</a> | <a href="README.zh-CN.md">简体中文</a>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT"></a>
  <a href="https://github.com/VipCrazyMaster/opencode-skills-mcp-tui/stargazers"><img src="https://img.shields.io/github/stars/VipCrazyMaster/opencode-skills-mcp-tui?style=flat" alt="GitHub stars"></a>
</p>

One merged, collapsible sidebar bar for **MCP servers and Skills** in the [OpenCode](https://opencode.ai) terminal UI: watch MCP status and active calls, reconnect servers, inspect skill state, preview `SKILL.md` and its token estimates, insert `@skill` attachments, and import local skills or move them to a recoverable trash folder — all from the same two-tab bar and a single `MCP & Skills` manager dialog.

> Built on [opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui) by [aihaipeng](https://github.com/aihaipeng) (MIT). This fork adds the MCP tab, the merged MCP/SKILL collapsible bar, the `MCP & Skills` manager dialog with whitelist local skill import/trash, activity indicators, click-to-dismiss used markers, status-click reconnect, and a native MCP management entry.

![MCP & Skills sidebar demo](assets/demo.gif)

## ✨ Features

### Merged MCP & Skills sidebar

| SKILL tab | MCP tab |
| --- | --- |
| ![Merged sidebar — SKILL tab](assets/sidebar-skill.png) | ![Merged sidebar — MCP tab](assets/sidebar-mcp.png) |

- **One collapsible bar**: MCP and SKILL live in a single `SkillsMcpBar` mounted once at `sidebar.content` (prepended). It starts **collapsed** (`▶`) with the **`MCP`** tab active.
- **Per-terminal memory**: collapse state and active tab are stored in the plugin's local `prefs` memory (`ctx.storage.memory("prefs")`), so they survive hot reloads but stay per terminal and are not synced across TUI instances. The old durable `mcpView` key is **no longer read or written**; any stale `mcpView` value left on disk is harmless, and rolling back to an older plugin version still finds its own value.
- **Single-line color badge header**:
  - One line: `▼`/`▶` collapse toggle, a purple **MCP** pill badge (standard Unicode icon `⧉`, `U+29C9`, overlapping squares) with a small count pill on its right, a blank gap (no separator character), a green **SKILL** pill badge (standard Unicode icon `❖`, `U+2756`, four-diamond shape) with its own count pill, an MCP status-dot slot, a flexible spacer, a muted **`│`** divider, a **`↻`** refresh button, and a right-aligned **`⚙`** gear. The header is one row high; badges have no outer border and nothing is drawn under or below them — each badge paints its own colored tint in both selected and unselected states.
  - Badge labels are just `MCP` / `SKILL`; the number sits in a small count pill to the right of the label as plain digits (for example `10`, `84`) — no parentheses. The active badge's label text is bold. The `MCP` count is the total number of configured MCP servers (0 servers shows `0`). The `SKILL` count is the total number of entries the current **Display scope** lists in the SKILL tab — including rows folded behind the `more` row — so it always matches the full scope list, not just the rows currently visible (0 entries shows `0`; the whole SKILL badge is not rendered when `Show sidebar` is `off`).
  - **MCP badge (purple)**: **selected** (active tab) uses the bright solid `selectedBg = theme.hue.accent[200]` with hover `mixRgba(selectedBg, theme.hue.accent[300], 0.25)`, high-contrast foreground `pickContrastColor(selectedBg, [theme.background.base, theme.text.base, theme.hue.accent[900]])`, count pill `mixRgba(selectedBg, theme.hue.accent[600], 0.32)` with foreground `pickContrastColor(countBg, [theme.background.base, theme.text.base, theme.hue.accent[900], theme.hue.accent[100]])`, and a **bold** label. **Unselected** uses the dimmed purple tint `unselectedBg = mixRgba(theme.background.base, theme.hue.accent[400], 0.30)` with hover `mixRgba(unselectedBg, theme.hue.accent[400], 0.20)`, raw foreground `pickContrastColor(unselectedBg, [theme.hue.accent[200], theme.hue.accent[800], theme.hue.accent[900]])` reduced to 65% visibility with `mixRgba(rawFg, unselectedBg, 0.35)` (hover `0.15`), count pill `mixRgba(hovered ? hoverBg : unselectedBg, theme.hue.accent[600], 0.35)` with the same dimmed foreground, and a normal (non-bold) label. Icon `⧉` (`U+29C9`, overlapping squares; standard Unicode, no Nerd Font needed) stays bold and uses the same foreground.
  - **SKILL badge (green)**: **selected** (active tab) uses the bright solid `selectedBg = green` (`theme.text.feedback.success.base`) with hover `mixRgba(selectedBg, theme.text.base, 0.15)`, high-contrast foreground `pickContrastColor(selectedBg, [theme.background.base, theme.text.base])`, count pill `mixRgba(selectedBg, theme.background.base, 0.32)` with foreground `pickContrastColor(countBg, [theme.background.base, theme.text.base])`, and a **bold** label. **Unselected** uses the dimmed green tint `unselectedBg = mixRgba(theme.background.base, green, 0.26)` with hover `mixRgba(unselectedBg, green, 0.20)`, raw foreground `pickContrastColor(unselectedBg, [green, mixRgba(green, theme.text.base, 0.55)])` reduced to 65% visibility with `mixRgba(rawFg, unselectedBg, 0.35)` (hover `0.15`), count pill `mixRgba(hovered ? hoverBg : unselectedBg, green, 0.35)` with the same dimmed foreground, and a normal (non-bold) label. Icon `❖` (`U+2756`, four-diamond shape; standard Unicode, no Nerd Font needed) stays bold and uses the same foreground.
  - The bright selected treatment always follows `activeTab`: clicking a badge selects that tab (moving the bright highlight to it and dimming the previous one); clicking the already active badge keeps it selected and never collapses the bar. Hover only tweaks the background/foreground slightly and never changes which tab looks selected.
  - **Status dot**: blank (a spaced placeholder with no `•`) when there are 0 servers or when at least one server is configured and all are connected; red (`feedback.error.base`) when any server is `failed`; yellow (`feedback.warning.base`) when any is `needs_auth`; muted when any is `disabled` or `pending` (priority: `failed` → `needs_auth` → `disabled`/`pending`). The slot keeps its width so the gear does not move. No separate `Connected` text is added to the header.
  - The **`⚙`** gear is muted, 2 columns wide and right-aligned; hover gives `background.raised.base` / `text.base`.
  - **Refresh button**: immediately before the gear sits a muted 1-column `│` divider (`U+2502`) followed by a 2-column refresh button `↻` (`U+21BB`, right-aligned glyph); both are standard Unicode, measure 1 cell wide and need no special font. The divider has no click action and clears tab hover. The refresh button uses `text.muted`, hover `text.base` on `background.raised.base`; while a refresh is running, `↻` is replaced by the shared 100ms braille spinner frames (`SPINNER_FRAMES`, each 1 cell wide, muting the glyph) for at least 400ms so the feedback stays visible, then restores `↻` when the refresh finishes. Clicking refresh invalidates and re-syncs the current location's MCP server status (`mcp.server.invalidate` + `sync`) and invalidates + re-scans skills (`skill.invalidate` + `refreshSkills`, which syncs skills and agents); repeated clicks while refreshing are ignored, success is silent, and failure shows an error toast `Failed to refresh MCP and skills: …`.
- **Badge padding and width**: each badge has only **left padding** (`padX`); the count pill sits flush against the badge's right edge, with its own right padding (1 cell) forming the badge tail — there is no extra outer right padding. Both header icons (`⧉` `U+29C9`, `❖` `U+2756`) are standard Unicode (no Nerd Font required) and measure 1 cell wide in the OpenTUI renderer; the header also reserves 1 column for the `│` divider and 2 columns for the `↻` refresh button (both standard Unicode, 1-cell glyphs). The header degrades by measured width (header width after the bar's 1-column right padding) across four tiers, picking the first that fits:
  | Tier | Layout | Gap between badges | Natural width note |
  | --- | --- | --- | --- |
  | `wide` | icon + label + count pill (`⧉ MCP 8`, `❖ SKILL 12`) | 2 blank columns | 2-digit counts fit at width 36 (3-digit at 38) |
  | `medium` | icon + label + count pill | 1 blank column | 2-digit counts fit at width 35 (3-digit at 37) |
  | `compact` | label + count pill (icon dropped) | 1 blank column | 2-digit counts fit at width 31 (3-digit at 33) |
  | `minimal` | label only (icon and count dropped) | 1 blank column | fits at width 21 |
  | fallback | label only | none | only used below 21 columns: zero label padding, 1-column dot slot, no minimum spacer |

  With `Show sidebar = off` the SKILL badge and separator are dropped: wide natural width is 21 (2-digit MCP count) and compact is 19.
- **Expanded gap**: when the bar is expanded, a 1-row blank gap separates the badge header from the first row of the MCP/SKILL list below; when collapsed, the bar stays a single header row with no extra blank line.
- **Mouse behavior**:
  - Click either badge (`MCP` or `SKILL`) → select that tab **and expand** the bar; clicking the already active badge keeps it selected/expanded and never collapses it.
  - Only the `▼`/`▶` toggle (or the `Toggle MCP & Skills sidebar` command) collapses/expands the bar.
  - Click the **refresh** button → refresh MCP status and rescan skills for the current location (see above); hovering highlights it and the divider has no action.
  - Click the **gear** → open the `MCP & Skills` manager dialog on the current tab; it never dispatches `mcp.list` directly.
- **`Show sidebar = off`**: the SKILL badge (with its gap) is not rendered and `MCP` is forced active; the MCP badge and gear stay. The manager dialog is unaffected — all four pages (including Filter) and the SKILL management page remain reachable (see the Settings section below).
- **0 MCP servers**: the MCP badge's count pill shows `0`; expanding the MCP tab shows the empty state `No MCP servers configured`. The gear and the dialog's native MCP entry remain reachable.

### MCP tab

- Shows every MCP server configured for the current session location and its live status.
- **Active calls**: a server whose MCP tool call is running/streaming/pending shows the green braille spinner in place of its bullet.
- **Used marker**: if a server was used in this session, its bullet turns **blue (`#60a5fa`, same `•` glyph)**. **Click the MCP name/row to dismiss the used marker**; it returns to the normal white bullet.
- **Status colors and labels**:

  | Status | Bullet | Server name | Status label | Details |
  | --- | --- | --- | --- | --- |
  | `connected` | white `•` | white | `Connected` (muted) | Healthy, idle |
  | `failed` | red | red | `Error` (red, underlined) | Connection failed; click the label to retry |
  | `needs_auth` | yellow | yellow | `Sign in` (yellow) | Authentication required |
  | `pending` | gray | white | `Connecting` (gray) | Connection handshake in progress |
  | `disabled` | gray | white | `Disabled` (gray, underlined) | Disconnected / disabled; click the label to reconnect |

- **Click-to-reconnect**: click the underlined `Error` or `Disabled` status label (left click only) to call the host MCP `connect` API. Repeated clicks while a connection is in progress are ignored; a failed reconnect shows an error toast and can be retried. Clicking the row itself only dismisses the used marker.
- **Native MCP management**: the gear opens the manager dialog (on its current tab); the native **MCP servers** dialog (same as `/mcps`, with search, error details and `Space` to retry/connect/disconnect/sign in) is opened from the dialog's MCP page via **`Open native MCP management`**. That entry runs, in strict order: `ctx.renderer.clearSelection()` → `ctx.ui.dialog.clear()` → `ctx.keymap.dispatch("mcp.list")`.
- The plugin only calls public host APIs (`ctx.data`, `ctx.client.mcp.connect`, `ctx.keymap.dispatch("mcp.list")`). It does not edit MCP configuration or handle credentials itself.

### SKILL tab

- Lists skills for the current session with loaded / invoking / hidden states.
- **No meta line, no token column**: there is no summary line above the list (no loaded / visible / registered counts and no token total), and rows have no token estimate column. Token estimates live only in the manager dialog and the skill preview dialog (see below).
- **Rows**: default 10 rows; when there are more, a `▸ N more` / `▾ Show less` row toggles the rest. The visible-row limit is configurable in Settings under `Visible skills` (`5`–`15` in steps of 1, default `10`). The expanded state is kept while you switch tabs or collapse/expand the bar during the session; changing the limit re-slices the list immediately (an already expanded list stays expanded). The header **SKILL** badge count still reflects every entry in the current **Display scope**, not only the visible rows.
  - Each row shows only: state indicator (idle bullet, blue used bullet `•`, or green braille spinner while its skill tool call is running/streaming/pending), skill title, and a 4-column source label.
  - **Source labels** (always 4 characters):
    | Label | Meaning |
    | --- | --- |
    | `proj` | Local project skill at a direct `<workspace>/.opencode/skills/<name>/SKILL.md` |
    | `user` | Local user skill at a direct `~/.config/opencode/skills/<name>/SKILL.md` |
    | `plug` | Plugin/npm skill (path contains `node_modules` or `~/.cache/opencode`) |
    | `core` | Builtin skill (path contains `builtin`) |
    | `ext ` | External/unknown (4-column label with a trailing space; means external) |
  - The sidebar list shows no token estimates and does not trigger file sampling or lazy sampling. The manager dialog's SKILL list shows SKILL.md content-size estimates (`~N`, e.g. `~1.2k`), and its detail page keeps the static listing estimate; `list entry`, `load cost` and `total cost` appear only in the skill preview dialog's `stats:` line, which samples the skill file on demand when opened.
- **Subagent aggregation**: skill loads and invocations from child sessions roll up into the parent session's SKILL tab (pinned, blue used bullet, green spinner), including hidden skills once loaded.
- **Blue bullet `•`** marks a skill that was loaded (used) in the current stage; **clicking the skill row dismisses its blue used marker** for this session. Clicking also performs the configured preview or `@mention` action.
- **Green braille spinner** animates rows whose skill tool call is currently running/streaming/pending; settled calls show the blue used bullet again.
- Read-only `SKILL.md` preview rendered with themed Markdown, text selection/copy, and Ctrl+click HTTP(S) links.
- Insert a native skill attachment (`@skill-id`) from the sidebar with a configurable mouse button.

### MCP & Skills manager dialog

Opened by the gear (current active tab), by `/skills-sidebar` (Settings page), or by the `Open MCP & Skills manager` command (current active tab). It is shown as a large centered host dialog.

| MCP page | SKILL page |
| --- | --- |
| ![Manager dialog — MCP page](assets/manager-mcp.png) | ![Manager dialog — SKILL page](assets/manager-skill.png) |

- **Top navigation**: the four pages **`MCP | SKILL | Filter | Settings`** and `esc` at the right edge. The dialog has no separate title text in its header; "MCP & Skills" is only the feature/dialog name used in docs and command titles. `tab` / `shift+tab` cycle through `MCP → SKILL → Filter → Settings`; `esc` closes the dialog (in SKILL sub-views it goes back to the list first).
- **`Show sidebar = off` does not restrict the dialog**: all four pages (including Filter), `tab` cycling and the SKILL management page (which lists the full `registered` set) remain available.
- **Modal keyboard layer**: one static modal layer of 10 inline commands (no command ids) — `escape`, `tab`, `shift+tab`, `up,ctrl+p`, `down,ctrl+n`, `home`, `end`, `left`, `right`, `return` — with per-command `enabled` gating. `left`/`right` are disabled while the import form's path field is focused; on the Filter page in text-editing mode only `escape` (cancel edit) and `return` (done) stay enabled and all other modal commands are disabled so the `<input>` receives typing and cursor keys.
- **All sub-views are an inline page state machine** inside the dialog (`list → detail → confirm-trash / add`); no second dialog is stacked on top.
- **While busy** (an import or move-to-trash is running) all keys and mouse actions are ignored and the footer shows `Working…`.
- **Footer notices**: the footer shows a status notice colored by kind — error (red), warning (yellow), success (green), info (muted) — or else a per-page hint.

| Context | Keys |
| --- | --- |
| Any page | `tab` / `shift+tab` cycle `MCP → SKILL → Filter → Settings`; `esc` close (SKILL sub-views: back to list; Filter text editing: cancel edit first); mouse on nav items or `esc` |
| Settings | `↑`/`↓` (or `ctrl+p` / `ctrl+n`), `home`/`end` select; `←`/`→` change value; `enter` cycle value forward. Hint: `↑/↓ select · ←/→ / enter change · tab next page` |
| MCP | `↑`/`↓`, `home`/`end` select a server or the last row `Open native MCP management`; `enter` retries a `failed`/`disabled` server, or on the native row opens native MCP management. Hint: `↑/↓ select · enter open/retry · tab next page` |
| SKILL list | `↑`/`↓`, `home`/`end` select a skill or the last row `+ Import skill from local directory…`; `enter` opens detail or the import form. Hint: `↑/↓ select · enter open · tab next page` |
| SKILL detail | `←`/`→` or `↑`/`↓` choose `Move to trash` / `Back`; `enter` confirm. Hint: `←/→ choose · enter confirm · esc back` |
| SKILL confirm-trash | `←`/`→` or `↑`/`↓` choose; `enter` confirm (`Cancel` is selected by default). Hint: `←/→ choose · enter confirm · esc cancel` |
| SKILL import form | `tab`/`shift+tab` (or `↑`/`↓`) cycle `path → scope → Import → Cancel`; `←`/`→` in the path field move the text cursor (modal `left`/`right` are disabled there), in Scope toggle `Project`/`User`, in the buttons toggle `Import`/`Cancel`; `enter` on path/scope submits (empty path shows a red error and returns to path), on Import submits, on Cancel goes back. Hint: `tab field · ←/→ change scope · enter import · esc back` |
| Filter | `↑`/`↓`, `home`/`end` select a row (`MCP status`, `MCP name`, `SKILL source`, `SKILL name`, `Clear filters`); `←`/`→` or `enter` cycle enum values; `enter`/click edits a text row or clears. Editing: type to filter, `enter` commits, `esc` cancels; other modal keys are disabled. Hints: `tab next page · ↑/↓ select · ←/→ / enter change · esc close` / editing `type to filter · enter done · esc cancel` |

- **MCP page**: meta line `{active} active · {errors} errors · {visible}/{total} servers` (errors count `failed` + `needs_auth`; `visible` is after filters); a row per visible server with its status label, and a final `Open native MCP management` row. `enter`/click on a `failed` or `disabled` server calls the host MCP `connect` retry; `enter`/click on the native row runs the strict `clearSelection → dialog.clear → dispatch("mcp.list")` sequence above. The native row is selectable even with 0 matching servers; when filters hide every server, a muted `No MCP servers match current filters` row appears above it.
- **SKILL page**: muted single-row meta line `N skills · proj N · user N · plug N · core N · ext N` showing the installed/registered total and per-source counts (all five categories always appear, even at `0`; counts are over the full registered set and do not change with filters). When Filter narrows the visible list, the prefix becomes `visible/total skills · …` while the per-source counts remain full-set totals; otherwise it stays `N skills · …`. The line truncates on narrow widths and never wraps. `proj`/`user` remain locally manageable and `plug`/`core`/`ext` read-only, as shown by each row's 4-column source label and detail page; per-row SKILL.md content-size estimates remain in the list.
  - **List**: every visible skill registered for the current location (the full `registered` set filtered by the Filter page, no ghost rows for unloaded/removed entries), each with title, 4-column source label and `~N` SKILL.md content-size estimate (host-provided content UTF-8 bytes / 4, rounded up; excludes frontmatter; empty content shows `~0`); final row `+ Import skill from local directory…`. When filters hide every skill, a muted `No skills match current filters` row appears above the import row; detail and confirm-trash still resolve the selected skill by ID from the full skill set.
  - **Detail**: `name`, `source` (full label: `project` / `user` / `plugin` / `builtin` / `external`), `path`, `tokens: ~N (list entry estimate)`, `model-visible: yes|no`. Deletable rows (local `project`/`user` direct children) show `Move to trash` and `Back`; read-only rows show `Read-only skill · only local proj/user skills can be moved to trash` and only `Back`.
  - **Confirm-trash**: title `Move to trash: <name>`, `from: <skills directory>`, recovery note `Move it back into the skills folder to restore.`, buttons `Cancel` (default) and `Move to trash`.
  - **Import form**: label `Source directory (absolute path or ~/)`; a focused `<input>` (bound with `value`/`onInput`, placeholder `Absolute path or ~/...`) while the path field is active — switching to another field unmounts the input and shows the entered path as read-only text so stray keys never edit it; a scope row `Scope: Project (.opencode/skills)` or `Scope: User (~/.config/opencode/skills)` (default Project); buttons `Import` and `Cancel`. Submitting an empty path shows `Source directory is required` in the footer and selects the path field again.
- **Filter page**: local-only filters for the manager dialog lists (never stored in durable settings). It has five rows: `MCP status` (`All / Connected / Pending / Failed / Disabled / Needs auth`), `MCP name` (case-insensitive substring; `(all)` when empty), `SKILL source` (`All / proj / user / plug / core / ext`), `SKILL name` (case-insensitive substring matching title or ID; `(all)` when empty), and `Clear filters` (resets everything and shows the info notice `Filters cleared`). Text rows enter editing on `enter`/click and mount an inline input; typing updates the active filter immediately, `enter` commits, `esc` cancels back to the previous value, and clicking another row or nav item commits the text first. Filters apply only to the manager dialog's MCP/SKILL lists and empty-match hints/`visible/total` meta — they do **not** change the sidebar list or header badge counts. Filter values are kept in the per-terminal `prefs` memory, survive reopening the dialog and plugin hot reloads, and reset when the TUI exits.

- **Result handling**: an error keeps you in the import form (path preserved) or returns to the list (trash) and shows the error notice; a success returns to the list, clears the import form and shows `res.message` as a green success notice — or as a **yellow warning** when `warning: true` is returned (see [refresh check](#refresh-check-and-warning)). If the target of an open detail/confirm-trash view disappears from the registry, the dialog returns to the list with the warning `Skill is no longer registered; list refreshed`.

### Commands

| Command id | Palette title | What it does |
| --- | --- | --- |
| `opencode-skills-mcp-tui.sider` (slash `/skills-sidebar`) | `MCP & Skills Sidebar` — "Configure the MCP & Skills sidebar" | Opens the manager dialog on the **Settings** page |
| `opencode-skills-mcp-tui.tab.mcp` | `Show MCP sidebar tab` | Switches to the `MCP` tab and expands the bar |
| `opencode-skills-mcp-tui.tab.skill` | `Show SKILL sidebar tab` | Switches to the `SKILL` tab and expands the bar; enabled only when `Show sidebar` is `on` |
| `opencode-skills-mcp-tui.toggle` | `Toggle MCP & Skills sidebar` | Collapses or expands the bar |
| `opencode-skills-mcp-tui.manage` | `Open MCP & Skills manager` | Opens the manager dialog on the currently active tab |

The four commands besides `/skills-sidebar` are palette-only named commands with no default keybinding. The gear opens the manager dialog and no longer dispatches `mcp.list` directly; only the MCP page's `Open native MCP management` entry does.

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

## ⚙️ Settings

Run `/skills-sidebar` (opens the `Settings` page), click the manager dialog's `Settings` page, or press `tab` until it is active.

| Setting | Description | Values |
| --- | --- | --- |
| Show sidebar | `off` hides the **SKILL** badge in the sidebar and forces the **MCP** tab active; the MCP badge, gear and whole manager dialog stay available | `on` / `off` |
| Display scope | Which skills to list (see below) | `model-visible` / `registered` / `loaded-only` |
| Visible skills | Maximum number of SKILL rows shown before the `▸ N more` / `▾ Show less` row | `5`–`15` (step 1, default `10`) |
| Skill overview | Mouse button for the read-only preview | `left-click` / `middle-click` / `right-click` / `off` |
| Insert @mention | Mouse button for inserting a native skill attachment | `left-click` / `middle-click` / `right-click` / `off` |

These five settings are grouped under `Sidebar Display` (`Show sidebar`, `Display scope`, `Visible skills`) and `Mouse actions` (`Skill overview`, `Insert @mention`). The former `Token estimation` and `Header counts` rows have been removed together with the SKILL meta line and token column.

**Show sidebar**
- `off` removes only the sidebar SKILL badge (with its gap): the header shows the MCP badge and the gear, and the active tab is forced to `MCP`. Returning to `on` re-shows the SKILL badge but keeps `MCP` active (it does not jump back implicitly).
- The manager dialog is not affected: its `MCP`, `SKILL`, `Filter` and `Settings` pages, `tab` cycling and the SKILL management page stay reachable in both states.
- MCP status, 0 servers (count `0` on the MCP badge), the gear and native MCP management entry are all unaffected.

**Display scope**
- `model-visible`: skills the model can discover and invoke automatically.
- `loaded-only`: only skills successfully loaded in the current stage, including hidden ones.
- `registered`: every skill registered for the host's current directory, including hidden ones; all entries use the normal style (use `model-visible` to see which ones the current agent can call).

**Visible skills**
- Sets how many SKILL rows are shown before the rest are folded behind `▸ N more`; the expanded state shows all rows with `▾ Show less`. Allowed values are every integer from `5` to `15` (cycled in steps of 1, wrapping at 15 → 5 and 5 → 15); the default is `10`.
- The folded rows do not change the header **SKILL** badge count: it still shows the total number of entries listed by the current **Display scope** for the current session.

**Hidden skills** are omitted from the model's available list by metadata or permission rules. They are not offered for automatic discovery/invocation, but can still be explicitly loaded with `@skill-id`.

Every scope keeps current-stage loaded IDs. Loaded and currently invoked skills (including hidden ones) are pinned to the top. Skills invoked during the active assistant turn show the green braille spinner until the turn ends. Automatic invocation still follows host permission rules; display scope and hiding the sidebar do not change permissions.

**Token estimates**
- The SKILL tab of the sidebar shows no token estimates and no counts, and there is no setting for them anymore. The sidebar list never samples files for token display.
- The manager dialog's SKILL list rows show a **SKILL.md content-size estimate**: `estimateTokens(skill.content)` = UTF-8 bytes / 4 rounded up, formatted as `~N` (for example `~1.2k`; empty content shows `~0`). It covers the host-provided `content` body, which excludes frontmatter, and is **not** the listing/context occupation.
- Listing estimates remain static and separate: the detail page still shows `tokens: ~N (list entry estimate)`, and the skill preview dialog's `stats:` line shows `list entry`, `load cost` and `total cost` (sampling the skill file on demand when opened).
- These are static estimates, not live context usage, cumulative consumption, or billing; empty list content shows `~0`.

**Legacy settings compatibility (`settingsVersion: 2`)**
- The old `token` and `state` fields remain accepted in stored settings for compatibility, but their Settings rows (`Token estimation`, `Header counts`) are removed and neither field changes what the sidebar displays anymore.
- New installs default to `settingsVersion: 2` with `visibleSkills: 10` and legacy fields `token: "listing"`, `state: "on"` (harmless). Stored settings without `visibleSkills` (including legacy records) normalize to `10`, and any value outside the `5`–`15` integer range (including old values `20/30/50/100`, non-integers, or invalid types) also falls back to `10`.
- When upgrading from an older version, a stored `settings` record without `settingsVersion: 2` is still normalized once — legacy `token` values (including the historically persisted default `"off"`, and `metadata`, `instructions`, `load-delta`, `loaded-total`) become `"listing"` — and saved with `settingsVersion: 2`. An explicit `token: "off"` stored under `settingsVersion: 2` is preserved as-is.
- The old `mcpView` durable key is neither read nor written anymore.

**Settings persistence**: settings (including `visibleSkills`, allowed integer range `5`–`15`, default `10`; missing/invalid/older records normalize to `10`) survive sessions and restarts and sync across local TUI instances. Collapse state and the active tab are per terminal (local `prefs` memory).

**Version**: the Settings page shows the plugin version `v1.1.0` in a right-aligned muted row (`manager-dialog.version`) below the settings list; it is not a selectable setting row and other manager pages do not show it. Keep `src/version.ts` in sync with `package.json` `version` when releasing.

## 🧰 Importing and deleting skills

Everything here runs only through the SKILL page of the `MCP & Skills` manager dialog and only touches the two whitelist roots:

| Scope | Skills root | Staging / trash (sibling, outside `skills/`) |
| --- | --- | --- |
| `Project` | `<workspace>/.opencode/skills/` | `<workspace>/.opencode/.skill-staging/` and `.skill-trash/` |
| `User` | `~/.config/opencode/skills/` | `~/.config/opencode/.skill-staging/` and `.skill-trash/` |

**Scope-limited writes**: a write operation resolves and creates directories only for the scope it targets. Importing or moving to trash with scope **Project** touches only `<workspace>/.opencode/{skills,.skill-staging,.skill-trash}` and never creates `~/.config/opencode`; scope **User** touches only `~/.config/opencode/{skills,.skill-staging,.skill-trash}` and never creates `<workspace>/.opencode`. The other scope's directory tree is not created or modified as a side effect. Existing whitelist layers that are symlinks (or resolve outside the workspace / home directory) still fail closed instead of being followed.

### Which skills can be moved to trash

- Only skills whose source is a **local project or user skill** and that pass a live `lstat`/`realpath` re-check as a **direct child** `<root>/<name>/SKILL.md` (directory name is one level under the whitelist root, and `SKILL.md` is a regular non-symlink file).
- `builtin`, `plugin`, `external`/`unknown` skills and nested custom paths are shown read-only (`Read-only skill · only local proj/user skills can be moved to trash`) and cannot be deleted or modified.
- Deleting never physically removes files: it atomically `rename`s the skill directory to the sibling `.skill-trash/` directory outside `skills/`, named `<YYYYMMDD-HHmmss>-<name>` (collisions get `-1`, `-2`, …). The confirmation page has `Cancel` selected by default. A cross-volume move (`EXDEV`) fails and leaves the source untouched; there is no copy+rm fallback.

### Importing from a local directory

- Import only from an existing skill directory already on this machine. Enter an **absolute path** or a **`~/`** path; relative paths and `~other` are rejected, as are empty/control-character/over-1024-character inputs.
- The source must contain a regular, non-symlink **`SKILL.md`** at its root; the target directory name is the source directory's basename.
- Directory name rules: `^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`; rejects `..`, a trailing dot, and Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9`, `LPT1`–`LPT9`, including extensions such as `CON.txt`).
- Any symlink anywhere in the source tree is refused (file, directory, or `SKILL.md` itself).
- Limits: 500 files, 1500 entries, 5 MiB total, 4 MiB per file, directory depth 12.
- The import never overwrites an existing target: any existing target — non-empty directory, **empty directory**, regular file, symlink, or dangling symlink — is refused.
- Staging happens in the sibling `.skill-staging/<16-hex-random>` directory **outside `skills/`** on the same volume (so `rename` stays atomic). Files are copied with `COPYFILE_EXCL` (non-`SKILL.md` files first, `SKILL.md` last), then the staging directory is atomically renamed into place. `EXDEV` fails cleanly instead of falling back to copy+rm, and failures remove their own staging directory without leaving anything behind.
- **Residual TOCTOU window**: after scanning the source tree, each file is re-checked with `lstat` (not a symlink, same `dev`/`ino`, size unchanged) immediately before copying. A local malicious process that concurrently replaces a file in the short window between that re-check and the copy is not fully preventable; only import from directories you trust.

### Refresh check and warning

After a successful import or trash move, the plugin wraps the host refresh as `skill.invalidate(location)` → `clearFileSamples(location)` → `refreshSkills(location)` (the existing `refreshSkills` behavior and the event-driven refresh paths such as `skill.updated` are unchanged) and checks whether the host registry reflects the change, comparing both sides through `canonicalPathSync` — which resolves the nearest existing ancestor with `realpathSync` and re-appends the missing suffix, so symlink aliases such as `/tmp` → `/private/tmp` match even after the directory has moved to trash.

- If the registry already reflects the change → success notice (green) and toast.
- If not, the plugin re-checks once after **600 ms**. If it is reflected then → success.
- If it is still not reflected → an honest **yellow warning**: `Files updated (<name>), but OpenCode's skill registry has not refreshed yet. Restart OpenCode TUI or refresh skills manually to update the list.` No success is claimed and no retry is requested (do not re-import/re-trash).

### Safety guards

- Project side: `.opencode`, `skills`, `.skill-staging`, `.skill-trash` are checked layer by layer, each refusing symlinks and required to stay strictly inside the real workspace.
- User side: `~/.config` may be a symlink as long as it stays inside the home directory; `opencode`, `skills`, `.skill-staging` and `.skill-trash` below it refuse symlinks.
- Write operations for the same skills root are serialized in-process; destination directories are re-resolved with `realpath` before use, and the only recursive `rm` in the code is a narrowly guarded cleanup of the plugin's own 16-hex staging directory.

### Recovering a moved skill

1. Quit the TUI.
2. Move the trash folder back into its skills root under the original name:
   - Project: `<workspace>/.opencode/.skill-trash/<stamp>-<name>` → `<workspace>/.opencode/skills/<name>`
   - User: `~/.config/opencode/.skill-trash/<stamp>-<name>` → `~/.config/opencode/skills/<name>`
   - If the folder name has a `-1`/`-2` suffix from a name collision, rename it to the original `<name>`.
3. Restart the TUI; the skill is discovered again.

> **Contingency (not enabled by default)**: the trash folder sits outside `skills/` and is expected not to be scanned by the host. If a future host version did scan `.skill-trash`, the planned contingency would rename `SKILL.md` to `SKILL.md.trashed` inside the trash folder, and recovery would rename it back to `SKILL.md` before moving the folder (the plugin would also say so in the confirmation page). In the current build the `SKILL.md` file in `.skill-trash` is left unchanged.

## 🎨 Colors

### Sidebar header

| Item | Color |
| --- | --- |
| Collapse arrow `▼` / `▶` | white (dark mode) / black (light mode) |
| MCP badge background (selected / unselected) | selected: `theme.hue.accent[200]`, hover `mixRgba(selectedBg, theme.hue.accent[300], 0.25)`; unselected: `mixRgba(theme.background.base, theme.hue.accent[400], 0.30)`, hover `mixRgba(unselectedBg, theme.hue.accent[400], 0.20)` |
| MCP badge foreground (icon `⧉` `U+29C9`, label, count pill) | selected: `pickContrastColor(selectedBg, [theme.background.base, theme.text.base, theme.hue.accent[900]])`, label bold; unselected: raw `pickContrastColor(unselectedBg, [theme.hue.accent[200], theme.hue.accent[800], theme.hue.accent[900]])` mixed with `unselectedBg` at 0.35 (hover 0.15), label not bold; icon always bold |
| MCP count pill background | selected: `mixRgba(selectedBg, theme.hue.accent[600], 0.32)` with foreground `pickContrastColor(countBg, [theme.background.base, theme.text.base, theme.hue.accent[900], theme.hue.accent[100]])`; unselected: `mixRgba(hovered ? hoverBg : unselectedBg, theme.hue.accent[600], 0.35)` with the unselected dimmed foreground |
| SKILL badge background (selected / unselected) | selected: `green` (`theme.text.feedback.success.base`), hover `mixRgba(selectedBg, theme.text.base, 0.15)`; unselected: `mixRgba(theme.background.base, green, 0.26)`, hover `mixRgba(unselectedBg, green, 0.20)` |
| SKILL badge foreground (icon `❖` `U+2756`, label, count pill) | selected: `pickContrastColor(selectedBg, [theme.background.base, theme.text.base])`, label bold; unselected: raw `pickContrastColor(unselectedBg, [green, mixRgba(green, theme.text.base, 0.55)])` mixed with `unselectedBg` at 0.35 (hover 0.15), label not bold; icon always bold |
| SKILL count pill background | selected: `mixRgba(selectedBg, theme.background.base, 0.32)` with foreground `pickContrastColor(countBg, [theme.background.base, theme.text.base])`; unselected: `mixRgba(hovered ? hoverBg : unselectedBg, green, 0.35)` with the unselected dimmed foreground |
| Badge gap | blank whitespace between badges (no separator character) |
| Badge row | single row high; colored pill tint on each badge (selected and unselected), no outer border, nothing drawn below |
| Status dot | blank (spaced placeholder, no `•`) for 0 servers or when at least one server is configured and all are connected; red (`feedback.error.base`) for any `failed`; yellow (`feedback.warning.base`) for any `needs_auth`; muted for any `disabled`/`pending`; slot width stays reserved so the gear does not move |
| Divider `│` | `text.muted` (no click action) |
| Refresh `↻` | `text.muted`; hover `text.base` on `background.raised.base`; muted while refreshing |
| Gear `⚙` | `text.muted`; hover `text.base` on `background.raised.base` |

### Skills

| Item | Color |
| --- | --- |
| Idle unloaded skill bullets and names (hidden included) | white / black |
| Skill bullet while its tool call is running/streaming/pending | success green braille spinner |
| Used skill bullet (`•`) after a successful load | blue (`#60a5fa`) until dismissed or compaction resets it |
| Loaded skill names, hidden included | white / black |
| 4-column source labels and `more` row | muted |

### MCP

| Item | Color |
| --- | --- |
| Connected server name | white / black |
| Connected server idle bullet | white `•` (same as Skills idle bullets) |
| Server bullet while its MCP tool call is running/streaming/pending | success green braille spinner |
| Used server bullet (`•`) after a settled call | blue (`#60a5fa`) until dismissed by clicking the row |
| Failed server bullet, name, and `Error` label | theme error color (red) |
| Auth-required server bullet, name, and `Sign in` label | theme warning color (yellow) |
| Pending/disabled bullet, status text | muted |
| Empty state `No MCP servers configured` | muted |

### Manager dialog

| Item | Color |
| --- | --- |
| Selected nav page, selected row, focused value/action button | `background.action.primary.focused` / `text.action.primary.focused` |
| Dialog footer notices | error red / warning yellow / success green / info muted |
| Dialog footer hints and page meta lines | muted |
| MCP status labels in the MCP page | red for `failed`, yellow for `needs_auth`, muted otherwise |
| Read-only skill note and detail fields | muted |

Colors follow the active mode/theme and update when the theme changes.

## 💡 Notes

- **After compaction**: OpenCode's context compaction (`/compact`) is lossy and does not guarantee continued adherence to skill instructions. A successful compaction resets skill load markers (and used blue markers); a new successful load highlights the skill again. `loaded` counts distinct successfully loaded skills since session start or the latest successful compaction, not invocation counts; it does not mean no skill text remains in context.
- **Preview**: a locally readable `SKILL.md` takes priority; otherwise the host's registered body is shown. Rendered text may differ from model input. Ctrl+click rendered HTTP(S) links to open them in your browser. The preview dialog shows the full `stats:` line (`list entry` / `load cost` / `total cost`) and samples the skill file on demand when opened; the manager dialog's SKILL list shows SKILL.md content-size estimates (`~N`, UTF-8 bytes / 4) while listing estimates (`~N`) remain on its detail page. The sidebar itself shows no token estimates, and the sidebar list never samples files.
- **MCP reconnect**: the status label of a `failed` or `disabled` server is clickable, and the same retry is available from the dialog's MCP page. Reconnect uses OpenCode's MCP `connect` API, so its timeout and retry behavior follow your OpenCode configuration (for example `timeout.startup` on that server). `needs_auth` servers are not auto-authorized by this plugin; use `/mcps` or your provider flow. A `disabled` state can mean manually disconnected here or disabled by configuration; clicking it asks the host to connect.
- **MCP config**: the plugin never edits MCP configuration or handles credentials; the native MCP dialog handles search, error details and toggle/connect/disconnect/sign in.
- **No data collection**: this plugin is local-only and has no telemetry, network requests, or bundled MCP/skill configuration. Everything displayed comes from the current OpenCode session's host data (plus the local directories you explicitly import from or move to trash).
- **Rollback**: `mcpView` is left untouched on disk, so rolling back to an older version restores its own collapse state; `settingsVersion: 2` and `token: "listing"` written by this version are ignored/accepted by older versions. Skills in `.skill-trash` are never physically deleted.

## 📁 Source structure

```text
opencode-skills-mcp-tui/
├── src/
│   ├── tui.tsx                      # Plugin setup, slot mount, preview/attachment flows, admin refresh wrapper, settings migration wiring, commands
│   ├── sidebar-types.ts             # Shared types: SidebarTab, DialogPage, SkillAdminRow
│   ├── settings-migrate.ts          # CURRENT_SETTINGS_VERSION, defaultStoredSettings() factory (visibleSkills 10), migrateStoredSettings
│   ├── version.ts                   # PLUGIN_VERSION (displayed in Settings; keep in sync with package.json)
│   ├── color-utils.ts               # RGBA mixing, relative luminance, contrast-ratio foreground picking
│   ├── skill-source.ts              # canonicalPathSync (nearest existing ancestor), source classification, 4-char short labels
│   ├── skill-admin.ts               # Whitelist skill import and move-to-trash protocol (limits, staging, trash)
│   ├── skill-data.ts                # Skill visibility, load state and token estimates
│   ├── mcp-data.ts                  # MCP server-name matching and tool-call extraction
│   ├── open-link.ts                 # Ctrl+click link opening
│   └── components/
│       ├── skills-mcp-bar.tsx       # Merged collapsible MCP/SKILL bar, header width tiers, status dot, gear
│       ├── skills-panel.tsx         # SKILL tab content: rows, more/less
│       ├── mcp-panel.tsx            # MCP tab content and status actions
│       ├── skills-dialog.tsx        # MCP & Skills manager dialog (MCP / SKILL / Filter / Settings pages)
│       └── activity-spinner.tsx     # Shared idle / used / invoking indicator
├── scripts/                         # Build and package validation
├── test/                            # Regression and unit tests
│   ├── skills-panel.test.tsx        # Sidebar/dialog regression suite (slot, keyboard, mouse, admin flows)
│   ├── skill-admin.test.ts          # Import/trash security and limits tests
│   ├── skill-source.test.ts         # Source classification and canonical-path alias tests
│   ├── settings-migrate.test.ts     # v2 settings migration and default-factory tests
│   ├── color-utils.test.ts          # Color mixing/contrast tests
│   └── skill-data / mcp-data / open-link / runtime-imports tests
├── assets/                          # Demo & UI screenshots (demo.gif, sidebar/manager PNGs)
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
bun run test        # full regression suite: bun test --conditions=browser --preload @opentui/solid/preload
bun run compile     # typecheck + build dist/tui.js
bun run test:package # npm pack + installed-package smoke test
```

- Source keeps `@opencode/*` imports type-only; the compiled bundle has no runtime `@opencode` imports (guarded by tests).
- `bun run test` runs the whole suite: pure-module unit tests (`settings-migrate`, `skill-source`, `skill-admin`, `color-utils`, `skill-data`, `mcp-data`, `open-link`, runtime imports) plus the TUI regression suite in `test/skills-panel.test.tsx`.
- To run the sidebar/dialog regression suite directly against the compiled bundle (instead of `src/`), set `PLUGIN_TEST_ENTRY` to the bundle path:

  ```bash
  PLUGIN_TEST_ENTRY=../dist/tui.js bun test --conditions=browser --preload @opentui/solid/preload test/skills-panel.test.tsx
  ```

  The path is resolved relative to `test/`, so use `../dist/tui.js` (or an absolute `$PWD/dist/tui.js`).
- `dist/tui.js` is generated; commit it after running `bun run compile` when preparing a release.
- CI runs typecheck and tests on Windows (`bun`), matching the original upstream setup.

## 🙏 Credits & License

- Forked from [aihaipeng/opencode-skills-tui](https://github.com/aihaipeng/opencode-skills-tui) (MIT). The skills sidebar design, preview dialog, and token-estimation logic originate there.
- MCP tab, merged MCP/SKILL bar, `MCP & Skills` manager dialog, whitelist skill import/trash, activity indicators, used-marker dismissal, status-click reconnect, native MCP management entry, tests, and docs in this fork are maintained by [VipCrazyMaster](https://github.com/VipCrazyMaster).

Licensed under the [MIT License](LICENSE).
