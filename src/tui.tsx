/** @jsxImportSource @opentui/solid */

import { readFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname } from "node:path"
import type { Plugin } from "@opencode/plugin/tui"
import { CliRenderEvents, CodeRenderable, InputRenderable, SyntaxStyle, TextAttributes, isRenderable } from "@opentui/core"
import type { MouseEvent, Renderable } from "@opentui/core"
import { Show, createEffect, createMemo, createRoot, createSignal, onCleanup } from "solid-js"
import type { Accessor, Setter } from "solid-js"
import type { LocationRef, McpServer } from "@opencode/client"
import { useTerminalDimensions, useRenderer } from "@opentui/solid"
import type { ResolvedTheme } from "@opencode/theme/tui"
import { SkillsMcpBar } from "./components/skills-mcp-bar"
import { SkillsDialog } from "./components/skills-dialog"
import type { SkillsSiderSettings } from "./components/skills-dialog"
import { openUrl, resolveLinkToOpen } from "./open-link"
import { CURRENT_SETTINGS_VERSION, defaultStoredSettings, migrateStoredSettings } from "./settings-migrate"
import type { StoredSettings } from "./settings-migrate"
import { DEFAULT_MANAGER_FILTERS } from "./sidebar-types"
import type { DialogPage, ManagerFilters, SidebarTab, SkillAdminRow } from "./sidebar-types"
import { importSkillFromDirectory, trashLocalSkill } from "./skill-admin"
import type { AdminActionResult } from "./skill-admin"
import { classifySkillSource, isDirectChildOfScopeRoot, isSameCanonicalPath, sourceRootsFor } from "./skill-source"
import {
  aggregateMcpCallCounts,
  extractInvokingMcpCallCounts,
  extractSubagentSessionIDs,
  extractUsedMcpCallCounts,
  prioritizeMcpErrors,
} from "./mcp-data"
import {
  backfillLoadedSkills,
  extractInvokingSkillIDs,
  extractSkillLoadState,
  estimateSkillTokens,
  formatTokenCount,
  loadAvailableSkills,
  loadSkillFileSamples,
  toSummaries,
  type SkillDisplayMode,
  type SkillSummary,
} from "./skill-data"

const EMPTY_LOADED_SKILLS = new Set<string>()
const EMPTY_INVOKING_SKILLS = new Set<string>()
const EMPTY_MCP_SERVERS: ReadonlySet<string> = new Set()
const EMPTY_DISMISSED_IDS: ReadonlySet<string> = new Set()
const DESCENDANT_HISTORY_PAGE_SIZE = 200
const DESCENDANT_HISTORY_MAX_PAGES = 5
const MAX_DESCENDANT_SESSIONS = 200
const REFRESH_MIN_SPIN_MS = 400

// shortcut: runtime imports of @opencode/plugin/tui or @opencode/client/solid load
// @opencode/schema against the host binary's embedded effect, which broke on the
// effect 4.0.1 isStartsWith → isStartingWith rename (host 2.0.27); keep both local.
const definePlugin = (plugin: Plugin.Definition): Plugin.Definition => plugin

// Same composite key as @opencode/client/solid locationKey.
const locationKey = (location: LocationRef) => JSON.stringify([location.directory, location.workspaceID])

function createMarkdownSyntax(theme: ResolvedTheme, owner: unknown) {
  const markdown = theme.markdown
  // Native selection inverts glyph colors; transparent backgrounds fall back to black.
  const bg = theme.surface("dialog").background.base
  // @opentui/core 0.6 requires an explicit resource owner for style lifetime;
  // older hosts ignore the extra argument, so one call covers both.
  return SyntaxStyle.fromStyles({
    default: { fg: markdown.text, bg },
    "markup.heading": { fg: markdown.heading, bg, bold: true },
    "markup.strong": { fg: markdown.strong, bg, bold: true },
    "markup.italic": { fg: markdown.emphasis, bg, italic: true },
    "markup.list": { fg: markdown.listItem, bg },
    "markup.quote": { fg: markdown.blockQuote, bg, italic: true },
    "markup.raw": { fg: markdown.code, bg },
    "markup.link": { fg: markdown.link, bg, underline: true },
    "markup.link.url": { fg: markdown.link, bg, underline: true },
    "markup.link.label": { fg: markdown.linkText, bg, underline: true },
    "markup.strikethrough": { fg: theme.text.muted, bg, dim: true },
  }, owner as never)
}

function updateMarkdownCode(renderable: Renderable, syntaxStyle: SyntaxStyle) {
  if (renderable instanceof CodeRenderable) {
    renderable.wrapMode = "char"
    renderable.syntaxStyle = syntaxStyle
  }
  for (const child of renderable.getChildren()) {
    if (isRenderable(child)) updateMarkdownCode(child, syntaxStyle)
  }
}

/** Splits a leading `---` frontmatter fence off the body; the fences themselves never render. */
function splitFrontmatter(raw: string): { frontmatter?: string; body: string } {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(raw)
  if (!match) return { body: raw }
  return { frontmatter: match[1], body: raw.slice(match[0].length) }
}

function SkillPreviewDialog(props: {
  ctx: Plugin.Context
  skill: SkillSummary
  raw?: string
  theme: Accessor<ResolvedTheme>
  renderer: {
    getLinkAt: (x: number, y: number) => string | null
    getSelection: () => unknown
  }
}) {
  const dims = useTerminalDimensions()
  // The host's default modal escape never fires for a dialog shown synchronously
  // from a mouseup handler on 2.1.x (issue #3), so register our own binding like
  // SkillsDialog does; clearSelection keeps the backdrop dismiss guard satisfied.
  props.ctx.keymap.layer(() => ({
    mode: "modal",
    priority: 10,
    commands: [{
      bind: "escape",
      run: () => {
        props.ctx.renderer.clearSelection()
        props.ctx.ui.dialog.clear()
      },
    }],
  }))
  const [separatorWidth, setSeparatorWidth] = createSignal(0)
  const separator = () => {
    const label = " provided by plugin "
    const dashes = Math.max(0, separatorWidth() - label.length)
    const right = Math.min(7, Math.floor(dashes / 2))
    return `${"-".repeat(dashes - right)}${label}${"-".repeat(right)}`
  }
  let markdown: Renderable | undefined
  // The style's resource owner must be the renderer that mounts the markdown
  // (useRenderer inside the dialog), not the panel's renderer reference.
  const scene = useRenderer()
  const syntaxStyle = createMemo(() => createMarkdownSyntax(props.theme(), scene.nativeScene))
  createEffect((previous: SyntaxStyle | undefined) => {
    const style = syntaxStyle()
    // Markdown updates children next frame; detach async highlighters before freeing the old style.
    if (markdown) updateMarkdownCode(markdown, style)
    previous?.destroy()
    return style
  })
  onCleanup(() => syntaxStyle().destroy())
  const background = () => props.theme().surface("dialog").background.base

  // ctrl+click opens links in the browser directly: OSC 8 emission is gated
  // by terminal capability detection and highlight success inside opentui's
  // native renderer, so terminal-native ctrl+click is not reliable. The
  // renderer's screen-coordinate hit test works regardless.
  const onPreviewMouseUp = (event: MouseEvent) => {
    const url = resolveLinkToOpen(
      event,
      () => props.renderer.getSelection() !== null,
      props.renderer.getLinkAt,
    )
    if (url === null) return
    event.stopPropagation()
    openUrl(url)
  }

  let content: string
  if (props.raw) {
    // Verbatim SKILL.md: frontmatter fields stay visible; only the `---`
    // fence lines are dropped so they don't render as an unwanted rule.
    const { frontmatter, body } = splitFrontmatter(props.raw)
    content = frontmatter ? `${frontmatter}\n\n${body.trim()}\n` : props.raw
  } else if (props.skill.description) {
    // Fallback when the file is unreadable: the server strips frontmatter
    // from content, so show the parsed description as a quote.
    content = `> ${props.skill.description}\n\n${props.skill.content}`
  } else {
    content = props.skill.content
  }
  const path = props.skill.path
  // The API's own value, including virtual builtin paths like /builtin/opencode.md.
  const source = path || "-"
  // Count the actual preview Markdown, not the path or model's skill listing.
  const chars = [...content].length.toLocaleString("en-US")
  const tok = (mode: "listing" | "load-delta" | "loaded-total") => {
    const tokens = estimateSkillTokens(props.skill, mode)
    return tokens === undefined ? "-" : `~${formatTokenCount(tokens)} tok`
  }

  return (
    <box
      flexDirection="column"
      paddingBottom={1}
      paddingLeft={2}
      paddingRight={2}
      width="100%"
      height={Math.max(1, dims().height - 4)}
      backgroundColor={background()}
    >
      <scrollbox
        ref={(scrollbox) => {
          // Default-visible bars otherwise draw once before their first layout.
          scrollbox.verticalScrollBar.resetVisibilityControl()
          scrollbox.horizontalScrollBar.resetVisibilityControl()
        }}
        width="100%" flexGrow={1} minHeight={0} paddingRight={1} scrollX={false}
      >
        <text width="100%" flexShrink={0} wrapMode="char" fg={props.theme().text.muted} bg={background()} attributes={TextAttributes.ITALIC}>
          {`id: ${props.skill.id}`}
        </text>
        <text width="100%" flexShrink={0} wrapMode="char" fg={props.theme().text.muted} bg={background()} attributes={TextAttributes.ITALIC}>
          {`stats: chars ${chars} · list entry ${tok("listing")} · load cost ${tok("load-delta")} · total cost ${tok("loaded-total")}`}
        </text>
        <text width="100%" flexShrink={0} wrapMode="char" fg={props.theme().text.muted} bg={background()} attributes={TextAttributes.ITALIC}>
          {`path: ${source}`}
        </text>
        <box id="skills-preview.separator" width="100%" flexShrink={0} marginBottom={1}
          onSizeChange={function () { setSeparatorWidth(this.width) }}>
          <text content={separator()} width="100%" flexShrink={0} wrapMode="char" fg={props.theme().text.muted} bg={background()} attributes={TextAttributes.ITALIC} />
        </box>
        <markdown
          ref={(renderable) => { markdown = renderable; updateMarkdownCode(renderable, syntaxStyle()) }}
          width="100%"
          content={content}
          syntaxStyle={syntaxStyle()}
          fg={props.theme().markdown.text}
          bg={background()}
          tableOptions={{ wrapMode: "char" }}
          onMouseUp={onPreviewMouseUp}
        />
      </scrollbox>
    </box>
  )
}

export default definePlugin({
  id: "opencode-skills-mcp-tui",
  setup(ctx) {
    // Declared before createRoot so the migration/linkage effects can observe shutdown.
    let disposed = false
    const pendingAdminTimers = new Set<ReturnType<typeof setTimeout>>()
    const pendingAdminResolvers = new Map<ReturnType<typeof setTimeout>, () => void>()

    // Keep collapse/tab per-terminal; durable settings live in the `settings` store.
    type SidebarMemoryState = SkillsSiderSettings & {
      collapsed: boolean
      activeTab: SidebarTab
      displayMode?: SkillDisplayMode
      filters?: ManagerFilters
    }
    const [ui, mutateUI] = ctx.storage.memory<SidebarMemoryState>("prefs", {
      initial: {
        collapsed: false, activeTab: "mcp", switch: "on", scope: "model", visibleSkills: 10,
        preview: "left-click", mention: "right-click", token: "listing", state: "on",
        filters: { ...DEFAULT_MANAGER_FILTERS },
      },
    })
    // Factory per setup so instances never share one mutable default object.
    const [settingsStore, mutateSettings] = ctx.storage.store<StoredSettings>("settings", {
      initial: defaultStoredSettings(),
    })
    // Read-only derivation; migration is applied to the live store by the effect below.
    const settings = (): SkillsSiderSettings => migrateStoredSettings(settingsStore)
    const effectiveTab = (): SidebarTab => settings().switch === "off" ? "mcp" : (ui.activeTab ?? "mcp")
    const changeSettings = (update: Partial<SkillsSiderSettings>) => {
      void mutateSettings((draft) => {
        // Mutate the latest disk values, not a possibly stale TUI snapshot.
        const migrated = migrateStoredSettings(draft)
        const next = { ...migrated, ...update }
        if (next.preview !== "off" && next.preview === next.mention) throw new Error("Mouse button conflict")
        Object.assign(draft, migrated, next)
        draft.settingsVersion = CURRENT_SETTINGS_VERSION
      }).catch((error) => {
        if (disposed) return
        ctx.ui.toast.show({
          variant: "error",
          title: "MCP & Skills Sidebar",
          message: `Failed to save skills sidebar settings: ${error instanceof Error ? error.message : String(error)}`,
          duration: 5000,
        })
      })
      if (update.switch === "off") {
        mutateUI((draft) => { draft.activeTab = "mcp" })
      }
    }

    const disposePrefsScope = createRoot((dispose) => {
      let migrating = false
      createEffect(() => {
        const version = settingsStore.settingsVersion
        // Initial defaults are already current; only migrate hydrated legacy records.
        if (disposed || migrating || version === CURRENT_SETTINGS_VERSION) return
        migrating = true
        void mutateSettings((draft) => {
          const migrated = migrateStoredSettings(draft)
          Object.assign(draft, migrated)
          draft.settingsVersion = CURRENT_SETTINGS_VERSION
        }).catch((error) => {
          if (disposed) return
          ctx.ui.toast.show({
            variant: "error",
            title: "MCP & Skills Sidebar",
            message: `Failed to migrate skills sidebar settings: ${error instanceof Error ? error.message : String(error)}`,
            duration: 5000,
          })
        }).finally(() => { migrating = false })
      })
      createEffect(() => {
        // `off` hides the SKILL tab only; force the visible tab back to MCP.
        if (settings().switch === "off" && ui.activeTab !== "mcp") {
          mutateUI((draft) => { draft.activeTab = "mcp" })
        }
      })
      return dispose
    })

    const [loadedBySession, setLoadedBySession] = createSignal(new Map<string, Set<string>>())
    const [invokingBySession, setInvokingBySession] = createSignal(new Map<string, Set<string>>())
    const [invokingMcpBySession, setInvokingMcpBySession] = createSignal(new Map<string, Set<string>>())
    const [usedMcpBySession, setUsedMcpBySession] = createSignal(new Map<string, Set<string>>())
    const [dismissedSkillsBySession, setDismissedSkillsBySession] = createSignal(new Map<string, Set<string>>())
    const [dismissedMcpBySession, setDismissedMcpBySession] = createSignal(new Map<string, Set<string>>())
    const mcpUsedCountsBySession = new Map<string, Map<string, number>>()
    const retryingMcpBySession = new Map<string, Set<string>>()
    const knownParentBySession = new Map<string, string>()
    const descendantHistoryBySession = new Map<string, readonly unknown[]>()
    const descendantHistoryPending = new Map<string, AbortController>()
    const descendantSyncRequested = new Set<string>()
    const descendantHistoryRequested = new Set<string>()
    const [descendantRevision, setDescendantRevision] = createSignal(0)
    const bumpDescendantRevision = () => {
      if (!disposed) setDescendantRevision((revision) => revision + 1)
    }
    const [fileSamples, setFileSamples] = createSignal(new Map<string, readonly string[] | undefined>())
    const sampling = new Map<string, AbortController>()
    const backfilled = new Set<string>()
    const backfilling = new Map<string, AbortController>()
    const [refreshByLocation, setRefreshByLocation] = createSignal(
      new Map<string, { id: number; failure?: { skills: unknown; agents: unknown } }>(),
    )
    const compactionBySession = new Map<string, string>()
    const deletedSessions = new Set<string>()
    let refreshID = 0
    let initialRefreshTimer: ReturnType<typeof setTimeout> | undefined
    let stopNativeSelection: (() => void) | undefined

    const sampleKey = (skill: SkillSummary, location: LocationRef) => `${locationKey(location)}\0${skill.path}`
    const clearFileSamples = (location: LocationRef) => {
      const prefix = `${locationKey(location)}\0`
      for (const [key, controller] of sampling) {
        if (!key.startsWith(prefix)) continue
        controller.abort()
        sampling.delete(key)
      }
      setFileSamples((current) => {
        const next = new Map([...current].filter(([key]) => !key.startsWith(prefix)))
        return next.size === current.size ? current : next
      })
    }
    const ensureFileSamples = (skill: SkillSummary, location: LocationRef, refresh = false) => {
      if (disposed || skill.name === undefined || !skill.path || !/(?:^|[\\/])SKILL\.md$/.test(skill.path)) return
      const key = sampleKey(skill, location)
      if (sampling.has(key) || (!refresh && fileSamples().has(key))) return
      const controller = new AbortController()
      sampling.set(key, controller)
      // ponytail: samples refresh with the catalog or preview; no directory watcher. Reads stop after 5s.
      void loadSkillFileSamples(ctx, skill, location, AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]))
        .catch(() => undefined) // Unavailable paths remain unknown, not an invented empty sample.
        .then((files) => {
          if (disposed || controller.signal.aborted || sampling.get(key) !== controller) return
          setFileSamples((current) => new Map(current).set(key, files))
        })
        .finally(() => { if (sampling.get(key) === controller) sampling.delete(key) })
    }

    const markLoaded = (sessionID: string, skillID: string) => {
      if (disposed || deletedSessions.has(sessionID)) return
      setLoadedBySession((current) => {
        const loaded = current.get(sessionID)
        if (loaded?.has(skillID)) return current

        const next = new Map(current)
        next.set(sessionID, new Set(loaded).add(skillID))
        return next
      })
    }

    const applyInvoking = (sessionID: string, invoking: Set<string>) => {
      if (disposed || deletedSessions.has(sessionID)) return
      setInvokingBySession((current) => {
        const previous = current.get(sessionID)
        if (previous && previous.size === invoking.size && [...invoking].every((id) => previous.has(id))) return current
        const next = new Map(current)
        if (invoking.size === 0) next.delete(sessionID)
        else next.set(sessionID, invoking)
        return next
      })
    }

    const applyInvokingMcp = (sessionID: string, invoking: Set<string>) => {
      if (disposed || deletedSessions.has(sessionID)) return
      setInvokingMcpBySession((current) => {
        const previous = current.get(sessionID)
        if (previous && previous.size === invoking.size && [...invoking].every((name) => previous.has(name))) return current
        const next = new Map(current)
        if (invoking.size === 0) next.delete(sessionID)
        else next.set(sessionID, invoking)
        return next
      })
    }

    const applyUsedMcp = (sessionID: string, used: Set<string>) => {
      if (disposed || deletedSessions.has(sessionID)) return
      setUsedMcpBySession((current) => {
        const previous = current.get(sessionID)
        if (previous && previous.size === used.size && [...used].every((name) => previous.has(name))) return current
        const next = new Map(current)
        if (used.size === 0) next.delete(sessionID)
        else next.set(sessionID, used)
        return next
      })
    }

    const resetInvoking = (sessionID: string) => {
      setInvokingBySession((current) => {
        if (!current.has(sessionID)) return current
        const next = new Map(current)
        next.delete(sessionID)
        return next
      })
      setInvokingMcpBySession((current) => {
        if (!current.has(sessionID)) return current
        const next = new Map(current)
        next.delete(sessionID)
        return next
      })
    }

    type DismissedSetter = Setter<Map<string, Set<string>>>
    const dismissKey = (setter: DismissedSetter, sessionID: string, key: string) => {
      if (disposed || deletedSessions.has(sessionID)) return
      setter((current) => {
        const keys = current.get(sessionID)
        if (keys?.has(key)) return current
        const next = new Map(current)
        next.set(sessionID, new Set(keys).add(key))
        return next
      })
    }
    const undismissKeys = (setter: DismissedSetter, sessionID: string, keysToRemove: Iterable<string>) => {
      const remove = new Set(keysToRemove)
      if (remove.size === 0) return
      setter((current) => {
        const keys = current.get(sessionID)
        if (!keys) return current
        const nextKeys = new Set(keys)
        let changed = false
        for (const key of remove) if (nextKeys.delete(key)) changed = true
        if (!changed) return current
        const next = new Map(current)
        if (nextKeys.size === 0) next.delete(sessionID)
        else next.set(sessionID, nextKeys)
        return next
      })
    }
    const clearDismissedSession = (setter: DismissedSetter, sessionID: string) => {
      setter((current) => {
        if (!current.has(sessionID)) return current
        const next = new Map(current)
        next.delete(sessionID)
        return next
      })
    }
    const resetDismissed = (sessionID: string) => {
      clearDismissedSession(setDismissedSkillsBySession, sessionID)
      clearDismissedSession(setDismissedMcpBySession, sessionID)
      mcpUsedCountsBySession.delete(sessionID)
    }

    const resetLoaded = (sessionID: string) => {
      backfilling.get(sessionID)?.abort()
      backfilling.delete(sessionID)
      backfilled.delete(sessionID)
      setLoadedBySession((current) => {
        if (!current.has(sessionID)) return current
        const next = new Map(current)
        next.delete(sessionID)
        return next
      })
      setUsedMcpBySession((current) => {
        if (!current.has(sessionID)) return current
        const next = new Map(current)
        next.delete(sessionID)
        return next
      })
      resetDismissed(sessionID)
    }

    const applyLoads = (sessionID: string, state: ReturnType<typeof extractSkillLoadState>) => {
      if (disposed || deletedSessions.has(sessionID)) return
      if (state.compactionID && state.compactionID !== compactionBySession.get(sessionID)) {
        compactionBySession.set(sessionID, state.compactionID)
        resetLoaded(sessionID)
      }
      for (const id of state.loaded) markLoaded(sessionID, id)
    }

    const ensureBackfill = (sessionID: string) => {
      if (
        disposed || deletedSessions.has(sessionID) ||
        backfilled.has(sessionID) || backfilling.has(sessionID)
      ) return

      const controller = new AbortController()
      backfilling.set(sessionID, controller)
      void backfillLoadedSkills(ctx, sessionID, controller.signal)
        .then((state) => {
          if (disposed || controller.signal.aborted || !state) return
          // Detach this read before a newly discovered boundary invalidates older reads.
          backfilling.delete(sessionID)
          applyLoads(sessionID, state)
          applyLoads(sessionID, extractSkillLoadState(ctx.data.session.message.list(sessionID)))
          backfilled.add(sessionID)
        })
        .catch(() => {
          // History unreachable: live message scans still mark loads.
        })
        .finally(() => {
          if (backfilling.get(sessionID) === controller) backfilling.delete(sessionID)
        })
    }

    const storedSessionMessages = (sessionID: string): readonly unknown[] => {
      try {
        const list = ctx.data.session?.message?.list
        if (typeof list !== "function") return []
        return list(sessionID) ?? []
      } catch {
        return []
      }
    }

    const mergeSessionHistory = (
      fetched: readonly unknown[] | undefined,
      stored: readonly unknown[],
    ): readonly unknown[] => {
      if (!fetched || fetched.length === 0) return stored
      if (stored.length === 0) return fetched
      const storedIDs = new Set<string>()
      for (const message of stored) {
        const id = (message as { id?: unknown })?.id
        if (typeof id === "string" && id) storedIDs.add(id)
      }
      // Without IDs there is no safe way to tell an older page from a duplicate.
      if (storedIDs.size === 0) return stored
      let firstOverlap = -1
      for (let index = 0; index < fetched.length; index++) {
        const id = (fetched[index] as { id?: unknown })?.id
        if (typeof id === "string" && storedIDs.has(id)) {
          firstOverlap = index
          break
        }
      }
      const olderSource = firstOverlap >= 0 ? fetched.slice(0, firstOverlap) : fetched
      const older = olderSource.filter((message) => {
        const id = (message as { id?: unknown })?.id
        return typeof id === "string" && id.length > 0 && !storedIDs.has(id)
      })
      return older.length === 0 ? stored : [...older, ...stored]
    }

    const requestDescendantHistory = (sessionID: string) => {
      const controller = new AbortController()
      descendantHistoryPending.set(sessionID, controller)
      void (async () => {
        let collectedAny = false
        try {
          const collected: unknown[] = []
          let cursor: string | undefined
          let pages = 0
          while (
            pages < DESCENDANT_HISTORY_MAX_PAGES &&
            !controller.signal.aborted && !disposed && !deletedSessions.has(sessionID)
          ) {
            const list = ctx.client?.message?.list
            if (typeof list !== "function") break
            const response = await list({
              sessionID,
              limit: DESCENDANT_HISTORY_PAGE_SIZE,
              ...(cursor ? { cursor } : { order: "desc" as const }),
            })
            if (controller.signal.aborted || disposed || deletedSessions.has(sessionID)) return
            const data: readonly unknown[] = Array.isArray(response?.data) ? response.data : []
            let cut = data.length
            for (let index = 0; index < data.length; index++) {
              const entry = data[index] as { type?: unknown; status?: unknown }
              if (entry?.type === "compaction" && entry?.status === "completed") {
                cut = index
                break
              }
            }
            for (let index = 0; index < cut; index++) collected.push(data[index])
            pages++
            const hitCompaction = cut < data.length
            const next = response?.cursor?.next
            if (hitCompaction || typeof next !== "string" || !next) break
            cursor = next
          }
          if (controller.signal.aborted || disposed || deletedSessions.has(sessionID)) return
          if (collected.length > 0) {
            descendantHistoryBySession.set(sessionID, collected.slice().reverse())
            collectedAny = true
          }
        } catch {
          // History unavailable: the reactive message store still drives the sidebar.
        } finally {
          if (descendantHistoryPending.get(sessionID) === controller) descendantHistoryPending.delete(sessionID)
          if (collectedAny && !disposed) bumpDescendantRevision()
        }
      })()
    }

    const ensureDescendantSession = (sessionID: string) => {
      if (disposed || deletedSessions.has(sessionID)) return
      if (!descendantSyncRequested.has(sessionID)) {
        descendantSyncRequested.add(sessionID)
        try {
          const message = ctx.data.session?.message
          if (message && typeof message.invalidate === "function") message.invalidate(sessionID)
          if (message && typeof message.sync === "function") {
            const pending = message.sync(sessionID)
            if (pending && typeof pending.catch === "function") {
              void pending.catch(() => {
                // Keep the request marker so reactive updates cannot start a sync loop.
              })
            }
          }
        } catch {
          // Message sync unavailable: live scans remain best effort.
        }
      }
      if (!descendantHistoryRequested.has(sessionID)) {
        descendantHistoryRequested.add(sessionID)
        requestDescendantHistory(sessionID)
      }
    }

    const sessionInfo = (sessionID: string): { parentID?: unknown } | undefined => {
      try {
        return ctx.data.session?.get?.(sessionID)
      } catch {
        return undefined
      }
    }

    const knownParentID = (sessionID: string): string | undefined => {
      const known = knownParentBySession.get(sessionID)
      if (typeof known === "string" && known.length > 0) return known
      const parentID = sessionInfo(sessionID)?.parentID
      return typeof parentID === "string" && parentID.length > 0 ? parentID : undefined
    }

    const isStrictDescendant = (candidate: string, ancestor: string): boolean => {
      if (candidate === ancestor) return false
      const seen = new Set<string>([candidate])
      let current = knownParentID(candidate)
      while (current) {
        if (deletedSessions.has(current)) return false
        if (current === ancestor) return true
        if (seen.has(current)) return false
        seen.add(current)
        current = knownParentID(current)
      }
      try {
        const root = ctx.data.session?.root?.(candidate)
        return typeof root === "string" && root === ancestor && !deletedSessions.has(candidate)
      } catch {
        return false
      }
    }

    const directDescendantIDs = (sessionID: string, messages: readonly unknown[]): Set<string> => {
      const children = new Set<string>()
      const add = (value: unknown) => {
        if (typeof value !== "string" || !value || value === sessionID || deletedSessions.has(value)) return
        children.add(value)
      }
      for (const id of extractSubagentSessionIDs(messages)) add(id)
      for (const [child, parent] of knownParentBySession) {
        if (parent === sessionID) add(child)
      }
      let family: readonly string[] = []
      try {
        const fn = ctx.data.session?.family
        if (typeof fn === "function") {
          const result = fn(sessionID)
          if (Array.isArray(result)) family = result
        }
      } catch {
        family = []
      }
      for (const candidate of family) {
        if (typeof candidate !== "string" || candidate === sessionID || deletedSessions.has(candidate)) continue
        if (isStrictDescendant(candidate, sessionID)) add(candidate)
      }
      return children
    }

    const descendantMessages = (sessionID: string): readonly unknown[] =>
      mergeSessionHistory(descendantHistoryBySession.get(sessionID), storedSessionMessages(sessionID))

    // Aggregate only strict descendants so a child view never inherits its
    // ancestor or sibling sessions' activity.
    const collectDescendantIDs = (rootID: string, rootMessages: readonly unknown[]): string[] => {
      const result: string[] = []
      const seen = new Set<string>([rootID])
      const queue: Array<{ id: string; messages: readonly unknown[] }> = [{ id: rootID, messages: rootMessages }]
      while (queue.length > 0 && result.length < MAX_DESCENDANT_SESSIONS) {
        const current = queue.shift()!
        for (const childID of directDescendantIDs(current.id, current.messages)) {
          if (seen.has(childID)) continue
          seen.add(childID)
          result.push(childID)
          if (!knownParentID(childID)) knownParentBySession.set(childID, current.id)
          if (result.length >= MAX_DESCENDANT_SESSIONS) break
          queue.push({ id: childID, messages: descendantMessages(childID) })
        }
      }
      return result
    }

    const toggleCollapsed = () => {
      mutateUI((draft) => {
        draft.collapsed = !draft.collapsed
      })
    }

    const retryMcpServer = (server: McpServer, sessionID?: string) => {
      if (disposed || (server.status.status !== "failed" && server.status.status !== "disabled")) return
      if (!sessionID) {
        ctx.ui.toast.show({
          variant: "warning",
          title: "MCP",
          message: `Cannot reconnect MCP server ${server.name}: no active session`,
          duration: 5000,
        })
        return
      }
      const location = ctx.data.session.get(sessionID)?.location ?? ctx.location ?? ctx.data.location.default()
      if (!location) return
      let retrying = retryingMcpBySession.get(sessionID)
      if (!retrying) {
        retrying = new Set()
        retryingMcpBySession.set(sessionID, retrying)
      }
      if (retrying.has(server.name)) return
      retrying.add(server.name)
      void ctx.client.mcp.connect({ server: server.name, location: { directory: location.directory } })
        .catch((error) => {
          if (disposed) return
          ctx.ui.toast.show({
            variant: "error",
            title: "MCP",
            message: `Failed to reconnect MCP server ${server.name}: ${error instanceof Error ? error.message : String(error)}`,
            duration: 5000,
          })
        })
        .finally(() => {
          const active = retryingMcpBySession.get(sessionID)
          active?.delete(server.name)
          if (active && active.size === 0) retryingMcpBySession.delete(sessionID)
        })
    }

    const renderSkillPreview = (skill: SkillSummary, location: LocationRef) => {
      // Read the SKILL.md from disk and render it verbatim; normalize CRLF so
      // Windows line endings can't leak into the rendered lines. Unreadable
      // files fall back to the stripped server content.
      let raw: string | undefined
      if (skill.path) {
        try {
          raw = readFileSync(skill.path, "utf8").replace(/\r\n/g, "\n")
        } catch {
          // Unreadable (missing, permissions, remote skill): fall back below.
        }
      }
      const previewSkill = createMemo(() => ({ ...skill, fileSamples: fileSamples().get(sampleKey(skill, location)) }))
      return <SkillPreviewDialog ctx={ctx} skill={previewSkill()} raw={raw} theme={() => ctx.theme} renderer={ctx.renderer} />
    }

    const openSkillPreview = (skill: SkillSummary, location: LocationRef) => {
      ensureFileSamples(skill, location, true)
      // The host backdrop swallows the first dismiss click while a selection
      // exists (mousedown sets dismiss=!!getSelection()), so a zero-width
      // selection left over from the opening click would force users to
      // click outside twice. Clear it before the dialog mounts.
      ctx.renderer.clearSelection()
      // dialog.set() targets the active dialog, so show it first.
      ctx.ui.dialog.show(() => renderSkillPreview(skill, location))
      ctx.ui.dialog.set({ size: "xlarge", centered: true })
    }

    const refreshSkills = async (location: LocationRef): Promise<boolean> => {
      if (disposed) return true
      const requestID = ++refreshID
      const key = locationKey(location)
      setRefreshByLocation((current) => new Map(current).set(key, { id: requestID }))
      try {
        const available = await loadAvailableSkills(ctx, location)
        if (disposed || refreshByLocation().get(key)?.id !== requestID) return true
        return available.length > 0
      } catch (error) {
        if (disposed || refreshByLocation().get(key)?.id !== requestID) return true
        // A host-owned cache refresh can recover without another plugin refresh.
        setRefreshByLocation((current) => new Map(current).set(key, {
          id: requestID,
          failure: {
            skills: ctx.data.location.skill.list(location),
            agents: ctx.data.location.agent.list(location),
          },
        }))
        if (requestID !== refreshID) return true
        ctx.ui.toast.show({
          variant: "error",
          title: "Skills",
          message: `Failed to load skills: ${error instanceof Error ? error.message : String(error)}`,
          duration: 5000,
        })
        return false
      }
    }

    const [refreshing, setRefreshing] = createSignal(false)
    const waitAtLeast = (started: number) => new Promise<void>((resolve) => {
      const remaining = REFRESH_MIN_SPIN_MS - (Date.now() - started)
      if (remaining <= 0) {
        resolve()
        return
      }
      let timer: ReturnType<typeof setTimeout>
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        pendingAdminTimers.delete(timer)
        pendingAdminResolvers.delete(timer)
        resolve()
      }
      timer = setTimeout(finish, remaining)
      pendingAdminTimers.add(timer)
      pendingAdminResolvers.set(timer, finish)
    })
    const refreshAll = async () => {
      if (disposed || refreshing()) return
      setRefreshing(true)
      const started = Date.now()
      const route = ctx.ui.router.current()
      const sessionID = route.type === "session" ? route.sessionID : undefined
      const current = sessionID ? ctx.data.session.get(sessionID) : undefined
      const location = current?.location ?? ctx.location ?? ctx.data.location.default()
      const mcpServer = ctx.data.location.mcp?.server
      ctx.data.location.skill.invalidate(location)
      clearFileSamples(location)
      mcpServer?.invalidate?.(location)
      const refreshMcp = async () => {
        await mcpServer?.sync?.(location)
        const servers = mcpServer?.list?.(location) ?? []
        const failed = servers.filter((server) => server.status.status === "failed")
        const client = ctx.client
        if (failed.length === 0 || typeof client?.mcp?.connect !== "function") return
        const results = await Promise.allSettled(failed.map((server) =>
          client.mcp.connect({ server: server.name, location: { directory: location.directory } })))
        // connect may update host server state synchronously or via events; sync
        // again even when some reconnects failed so the UI sees the latest state.
        mcpServer?.invalidate?.(location)
        await mcpServer?.sync?.(location)
        const failures: string[] = []
        for (const [index, result] of results.entries()) {
          if (result.status !== "rejected") continue
          const reason = result.reason instanceof Error ? result.reason.message : String(result.reason)
          failures.push(`Failed to reconnect MCP server ${failed[index].name}: ${reason}`)
        }
        if (failures.length > 0) throw new Error(failures.join("; "))
      }
      try {
        const [mcpResult, skillResult] = await Promise.allSettled([
          refreshMcp(),
          refreshSkills(location),
        ])
        if (disposed) return
        const failures: string[] = []
        if (mcpResult.status === "rejected") {
          failures.push(mcpResult.reason instanceof Error ? mcpResult.reason.message : String(mcpResult.reason))
        }
        if (skillResult.status === "rejected") {
          failures.push(skillResult.reason instanceof Error ? skillResult.reason.message : String(skillResult.reason))
        } else if (skillResult.value === false) {
          failures.push("skill refresh failed")
        }
        await waitAtLeast(started)
        if (disposed) return
        if (failures.length > 0) {
          ctx.ui.toast.show({
            variant: "error",
            title: "MCP & Skills",
            message: `Failed to refresh MCP and skills: ${failures.join("; ")}`,
            duration: 5000,
          })
        }
      } catch (error) {
        await waitAtLeast(started)
        if (disposed) return
        ctx.ui.toast.show({
          variant: "error",
          title: "MCP & Skills",
          message: `Failed to refresh MCP and skills: ${error instanceof Error ? error.message : String(error)}`,
          duration: 5000,
        })
      } finally {
        if (!disposed) setRefreshing(false)
      }
    }

    // Retry only an empty/failed initial discovery. Do not race a slow first
    // request or repeat a successful refresh triggered by a host event.
    const initialLocation = ctx.location ?? ctx.data.location.default()
    void refreshSkills(initialLocation).then((ready) => {
      if (ready || disposed || refreshID !== 1) return
      initialRefreshTimer = setTimeout(() => {
        if (refreshID !== 1) return
        ctx.data.location.skill.invalidate(initialLocation)
        void refreshSkills(initialLocation)
      }, 250)
    })

    const unregisterSkillUpdated = ctx.data.on("skill.updated", (event) => {
      const location = event.location ?? initialLocation
      clearFileSamples(location)
      void refreshSkills(location)
    })

    const unregisterProjectUpdated = ctx.data.on("project.updated", () => {
      const location = ctx.location ?? ctx.data.location.default()
      clearFileSamples(location)
      void refreshSkills(location)
    })

    const entryMatchesSkill = (entryPath: string | undefined, skillMdPath: string): boolean => {
      if (!entryPath || !skillMdPath) return false
      if (isSameCanonicalPath(entryPath, skillMdPath)) return true
      // Hosts may report the skill directory or a differently normalized trailing slash.
      return basename(entryPath) === "SKILL.md" && isSameCanonicalPath(dirname(entryPath), dirname(skillMdPath))
    }

    const effectivePermissions = (
      sessionID: string | undefined,
      location: LocationRef,
      current = sessionID ? ctx.data.session.get(sessionID) : undefined,
      agents = ctx.data.location.agent.list(location),
    ) => {
      if (sessionID && !current) return []
      const agent = current?.agent === undefined ? agents?.[0] : agents?.find((item) => item.id === current.agent)
      return [...(agent?.permissions ?? []), ...(current?.permissions ?? [])]
    }

    const managerSkillItems = (sessionID: string | undefined, location: LocationRef): SkillAdminRow[] => {
      const registered = ctx.data.location.skill.list(location) ?? []
      const roots = sourceRootsFor(location.directory, homedir())
      // Registered list only: no loaded IDs, so unregistered ghosts never appear; real permissions still drive model-visible.
      const permissions = effectivePermissions(sessionID, location)
      return toSummaries(registered, permissions, undefined, "registered").map((skill) => {
        const source = classifySkillSource(skill.path, roots)
        const deletable = (source === "project" || source === "user") &&
          isDirectChildOfScopeRoot(skill.path, source, roots)
        return { ...skill, source, deletable }
      })
    }

    const runSkillAdminWithRefresh = async (
      location: LocationRef,
      scope: "project" | "user",
      mode: "import" | "trash",
      action: () => Promise<AdminActionResult>,
    ): Promise<AdminActionResult> => {
      const affected = new Map<string, LocationRef>()
      affected.set(locationKey(location), location)
      if (scope === "user") {
        // The user skills root may belong to the default location instead of the session's.
        const fallback = ctx.data.location.default()
        if (fallback && !affected.has(locationKey(fallback))) affected.set(locationKey(fallback), fallback)
      }
      const locations = [...affected.values()]
      const refreshLocations = async () => {
        for (const loc of locations) {
          // Same precedence as the existing initial refresh retry: invalidate before syncing.
          ctx.data.location.skill.invalidate(loc)
          clearFileSamples(loc)
          await refreshSkills(loc)
        }
      }
      const entryPresent = (loc: LocationRef, skillMdPath: string): boolean => {
        const entries = ctx.data.location.skill.list(loc) ?? []
        return entries.some((entry) => entryMatchesSkill(entry.path, skillMdPath))
      }
      const reflected = (skillMdPath: string): boolean => mode === "import"
        // User-scope imports only need to surface in any affected location's registry.
        ? locations.some((loc) => entryPresent(loc, skillMdPath))
        : locations.every((loc) => !entryPresent(loc, skillMdPath))

      let res: AdminActionResult
      try {
        res = await action()
      } catch (error) {
        res = { ok: false, error: error instanceof Error ? error.message : String(error) }
      }
      if (!res.ok) {
        if (!disposed) ctx.ui.toast.show({ variant: "error", title: "Skills", message: res.error, duration: 5000 })
        return res
      }
      const okRes = res

      await refreshLocations()
      if (disposed) return { ...okRes }
      const isReflected = () => reflected(okRes.skillMdPath)
      const reportSuccess = () => {
        if (disposed) return
        ctx.ui.toast.show({ variant: "success", title: "Skills", message: okRes.message, duration: 5000 })
      }
      if (isReflected()) {
        reportSuccess()
        return { ...okRes }
      }

      // The registry can lag behind disk; re-check once before reporting an honest warning.
      const recheck = (): Promise<boolean> => new Promise((resolve) => {
        let timer: ReturnType<typeof setTimeout>
        let settled = false
        const finish = (value: boolean) => {
          if (settled) return
          settled = true
          pendingAdminTimers.delete(timer)
          pendingAdminResolvers.delete(timer)
          resolve(value)
        }
        timer = setTimeout(() => {
          if (disposed) { finish(false); return }
          void refreshLocations().then(() => {
            if (disposed) { finish(false); return }
            finish(isReflected())
          }).catch(() => finish(false))
        }, 600)
        pendingAdminTimers.add(timer)
        pendingAdminResolvers.set(timer, () => finish(false))
      })
      const reflectedAfterRecheck = await recheck()
      if (disposed) return { ...okRes }
      if (reflectedAfterRecheck) {
        reportSuccess()
        return { ...okRes }
      }
      const message = `Files updated (${okRes.name}), but OpenCode's skill registry has not refreshed yet. Restart OpenCode TUI or refresh skills manually to update the list.`
      ctx.ui.toast.show({ variant: "warning", title: "Skills", message, duration: 7000 })
      return { ...okRes, warning: true, message }
    }

    const trashSkillItem = (location: LocationRef, row: SkillAdminRow): Promise<AdminActionResult> => {
      const label = row.name ?? row.id
      if (!row.deletable || (row.source !== "project" && row.source !== "user")) {
        return Promise.resolve({ ok: false, error: `Skill "${label}" is read-only and cannot be moved to trash` })
      }
      if (!row.path) {
        return Promise.resolve({ ok: false, error: `Skill "${label}" has no local SKILL.md path` })
      }
      const roots = sourceRootsFor(location.directory, homedir())
      if (!isDirectChildOfScopeRoot(row.path, row.source, roots)) {
        return Promise.resolve({ ok: false, error: `Refusing to trash skill "${label}": not a direct child of the ${row.source} skills root` })
      }
      const scope = row.source
      const dirName = basename(dirname(row.path))
      return runSkillAdminWithRefresh(location, scope, "trash", () =>
        trashLocalSkill({
          workspaceDirectory: location.directory,
          scope,
          dirName,
          ...(scope === "user" ? { homeDir: homedir() } : {}),
        }))
    }

    // v2.0.24 does not project direct skill activations into the live client cache.
    // Refresh messages, not load flags: a later compaction must still win.
    const unregisterSkillActivated = ctx.data.on("session.skill.activated", (event) => {
      const sessionID = event.data.sessionID
      if (disposed || deletedSessions.has(sessionID)) return
      ctx.data.session.message.invalidate(sessionID)
      void ctx.data.session.message.sync(sessionID).catch(() => {
        // Keep existing marks; later message syncs/backfills can recover.
      })
    })

    // OpenCode 2.0.16 does not emit durable skill activations for skill-tool
    // loads (session event logs stay empty), so loads are detected from
    // message data.
    // Subagent sessions created under a parent are discovered even before the
    // parent message part exposes their session ID.
    const unregisterSessionCreated = ctx.data.on("session.created", (event) => {
      const sessionID = event?.data?.sessionID
      const parentID = event?.data?.parentID
      if (typeof sessionID !== "string" || !sessionID) return
      if (typeof parentID === "string" && parentID) {
        knownParentBySession.set(sessionID, parentID)
      } else {
        const known = sessionInfo(sessionID)?.parentID
        if (typeof known === "string" && known) knownParentBySession.set(sessionID, known)
      }
      bumpDescendantRevision()
    })

    // Live tool events update the child's own message store; bumping the
    // revision also recalculates when a store projection is unavailable.
    const unregisterDescendantEvents = ([
      "session.tool.input.started",
      "session.tool.input.ended",
      "session.tool.called",
      "session.tool.progress",
      "session.tool.success",
      "session.tool.failed",
      "session.execution.succeeded",
      "session.execution.failed",
      "session.execution.interrupted",
    ] as const).map((type) => ctx.data.on(type, () => {
      bumpDescendantRevision()
    }))

    const unregisterSessionDeleted = ctx.data.on("session.deleted", (event) => {
      const sessionID = event.data.sessionID
      deletedSessions.add(sessionID)
      knownParentBySession.delete(sessionID)
      descendantHistoryPending.get(sessionID)?.abort()
      descendantHistoryPending.delete(sessionID)
      descendantHistoryBySession.delete(sessionID)
      descendantSyncRequested.delete(sessionID)
      descendantHistoryRequested.delete(sessionID)
      resetLoaded(sessionID)
      resetInvoking(sessionID)
      compactionBySession.delete(sessionID)
      bumpDescendantRevision()
    })

    const unregisterCompactionEnded = ctx.data.on("session.compaction.ended", (event) => {
      const sessionID = event.data.sessionID
      if (disposed || deletedSessions.has(sessionID)) return
      // The host projects ended events into completed messages, even for inactive sessions.
      const state = extractSkillLoadState(ctx.data.session.message.list(sessionID))
      if (state.compactionID) applyLoads(sessionID, state)
      else resetLoaded(sessionID)
      ensureBackfill(sessionID)
      bumpDescendantRevision()
    })

    const skillsView = (sessionID: string | undefined, mode: SkillDisplayMode, loaded: ReadonlySet<string>) => {
      const current = sessionID ? ctx.data.session.get(sessionID) : undefined
      const empty = { skills: [], modelVisibleCount: 0, registeredCount: 0, emptyMessage: "Loading skills…" }
      if (disposed || (sessionID && !current)) return empty
      const location = current?.location ?? ctx.location ?? ctx.data.location.default()
      const registered = ctx.data.location.skill.list(location)
      const agents = ctx.data.location.agent.list(location)
      const failure = refreshByLocation().get(locationKey(location))?.failure
      const failed = failure && (
        registered === undefined || agents === undefined ||
        (registered === failure.skills && agents === failure.agents)
      )
      const emptyMessage = failed ? "Failed to load skills" : "Loading skills…"
      if (registered === undefined || (mode === "model" && agents === undefined)) return { ...empty, emptyMessage }
      // V2 returns the effective default agent first when Session.agent is unset.
      const agent = current?.agent === undefined ? agents?.[0] : agents?.find((item) => item.id === current.agent)
      if (!agent && mode === "model") return {
        ...empty,
        emptyMessage: failed ? emptyMessage : `Agent unavailable${current?.agent === undefined ? "" : `: ${current.agent}`}`,
      }
      const permissions = effectivePermissions(sessionID, location, current, agents)
      return {
        skills: toSummaries(registered, permissions, loaded, mode).map((skill) => {
          const files = fileSamples().get(sampleKey(skill, location))
          return files === undefined ? skill : { ...skill, fileSamples: files }
        }),
        modelVisibleCount: agent ? toSummaries(registered, permissions).length : 0,
        registeredCount: toSummaries(registered, [], undefined, "registered").length,
        emptyMessage: failed ? emptyMessage : mode === "loaded" ? "No skills loaded" : mode === "registered" || registered.length === 0
          ? "No skills registered" : "No model-visible skills",
      }
    }

    const insertSkill = (skill: SkillSummary, location: LocationRef) => {
      if (disposed) return
      const registered = ctx.data.location.skill.list(location)
      const index = registered?.findIndex((entry) => entry.id === skill.id) ?? -1
      const warn = (message: string) => ctx.ui.toast.show({ title: "Skills", variant: "warning", message })
      if (!registered || index < 0) return warn("Skill is no longer registered")
      const ids = registered.map((entry) => entry.id)
      const route = JSON.stringify(ctx.ui.router.current())
      stopNativeSelection?.()
      let prompt: typeof ctx.renderer.currentFocusedEditor | undefined
      let active = true
      // The native filter focuses on a timer, after a frame may already be drawn.
      // Hold only that rendering transaction; keep the native attachment callback.
      let releaseFrame!: () => void
      const gate = new Promise<void>((resolve) => { releaseFrame = resolve })
      const beforeFrame = () => gate

      // Reuse /skills itself: it owns typed attachments, extmarks and duplicate handling.
      // ponytail: O(n) navigation and <=5s frame wait; replace with a host prompt attachment API.
      const ready = () => {
        if (!active || disposed) return
        const currentRoute = ctx.ui.router.current()
        const currentLocation = currentRoute.type === "session" ? ctx.data.session.get(currentRoute.sessionID)?.location
          : ctx.location ?? ctx.data.location.default()
        if (JSON.stringify(currentRoute) !== route || !currentLocation || locationKey(currentLocation) !== locationKey(location)) {
          stopNativeSelection?.()
          return warn("Session changed; try again")
        }
        const editor = ctx.renderer.currentFocusedEditor
        if (!prompt) {
          // These host traits distinguish the composer from unrelated editors.
          const traits = editor?.traits as { owner?: string; role?: string; status?: string } | undefined
          if (traits?.owner !== "opencode" || traits.role !== "prompt") return
          if (traits.status === "SHELL") {
            stopNativeSelection?.()
            return warn("Prompt busy; try again")
          }
          if (!ctx.keymap.commands().some((command) => command.id === "prompt.skills")) return
          prompt = editor
          ctx.renderer.setFrameCallback(beforeFrame)
          ctx.keymap.dispatch("prompt.skills")
          return
        }
        if (editor === prompt) { stopNativeSelection?.(); return } // Native picker cancelled.
        if (!(editor instanceof InputRenderable) || editor.traits.status !== "FILTER") return
        stopNativeSelection?.()
        const current = ctx.data.location.skill.list(location)
        if (disposed || prompt.isDestroyed ||
          !current || current.length !== ids.length || current.some((entry, i) => entry.id !== ids[i])) {
          if (!disposed) warn("Skills changed; pick the skill again")
          return
        }
        ctx.keymap.dispatch("dialog.select.home")
        for (let i = 0; i < index; i++) ctx.keymap.dispatch("dialog.select.next")
        ctx.keymap.dispatch("dialog.select.submit")
      }
      const timer = setTimeout(() => {
        stopNativeSelection?.()
        if (!disposed) warn("Skill picker unavailable; close and try again")
      }, 5000)
      stopNativeSelection = () => {
        active = false
        clearTimeout(timer)
        ctx.renderer.off(CliRenderEvents.FOCUSED_EDITOR, ready)
        ctx.renderer.removeFrameCallback(beforeFrame)
        releaseFrame()
        stopNativeSelection = undefined
      }
      ctx.renderer.on(CliRenderEvents.FOCUSED_EDITOR, ready)
      ctx.ui.dialog.clear()
      queueMicrotask(ready)
    }

    const openNativeMcp = () => {
      ctx.renderer.clearSelection()
      ctx.ui.dialog.clear()
      ctx.keymap.dispatch("mcp.list")
    }

    const openManagerDialog = (initialPage: DialogPage) => {
      if (disposed) return
      stopNativeSelection?.()
      ctx.renderer.clearSelection()
      const route = ctx.ui.router.current()
      const sessionID = route.type === "session" ? route.sessionID : undefined
      const location: LocationRef =
        (sessionID ? ctx.data.session.get(sessionID)?.location : undefined) ??
        ctx.location ??
        ctx.data.location.default()
      ctx.ui.dialog.show(() => (
        <SkillsDialog
          ctx={ctx}
          initialPage={initialPage}
          settings={settings}
          onChange={changeSettings}
          servers={() => prioritizeMcpErrors(ctx.data.location.mcp?.server?.list(location) ?? [])}
          filters={() => ui.filters ?? DEFAULT_MANAGER_FILTERS}
          onChangeFilters={(update) => mutateUI((draft) => {
            draft.filters = { ...(draft.filters ?? DEFAULT_MANAGER_FILTERS), ...update }
          })}
          onServerRetry={(server) => retryMcpServer(server, sessionID)}
          onOpenNativeMcp={openNativeMcp}
          skillItems={() => managerSkillItems(sessionID, location)}
          location={() => location}
          onImportSkill={(sourceDir, scope) => runSkillAdminWithRefresh(location, scope, "import", () =>
            importSkillFromDirectory({
              workspaceDirectory: location.directory,
              sourceDir,
              scope,
              ...(scope === "user" ? { homeDir: homedir() } : {}),
            }))}
          onTrashSkill={(row) => trashSkillItem(location, row)}
        />
      ))
      ctx.ui.dialog.set({ size: "large", centered: true })
    }

    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "opencode-skills-mcp-tui.sider",
          title: "MCP & Skills Sidebar",
          description: "Configure the MCP & Skills sidebar",
          group: "Skills",
          palette: true,
          slash: { name: "skills-sidebar" },
          run: () => openManagerDialog("settings"),
        },
        {
          id: "opencode-skills-mcp-tui.tab.mcp",
          title: "Show MCP sidebar tab",
          palette: true,
          group: "Skills",
          run: () => mutateUI((draft) => { draft.activeTab = "mcp"; draft.collapsed = false }),
        },
        {
          id: "opencode-skills-mcp-tui.tab.skill",
          title: "Show SKILL sidebar tab",
          palette: true,
          group: "Skills",
          enabled: () => settings().switch === "on",
          run: () => mutateUI((draft) => { draft.activeTab = "skill"; draft.collapsed = false }),
        },
        {
          id: "opencode-skills-mcp-tui.toggle",
          title: "Toggle MCP & Skills sidebar",
          palette: true,
          group: "Skills",
          run: toggleCollapsed,
        },
        {
          id: "opencode-skills-mcp-tui.manage",
          title: "Open MCP & Skills manager",
          palette: true,
          group: "Skills",
          run: () => openManagerDialog(effectiveTab()),
        },
      ],
    }))

    const unregisterSlot = ctx.ui.slot({
      prepend: "sidebar.content",
      render: (input) => {
        const session = createMemo(() => ctx.data.session.get(input.sessionID))
        createEffect(() => {
          const location: LocationRef | undefined = session()?.location
          if (!location || disposed) return
          // Read directory/workspace fields so moving the same Session also syncs.
          void refreshSkills({ directory: location.directory, workspaceID: location.workspaceID })
        })
        const panel = createMemo(() => skillsView(input.sessionID, settings().scope, loadedBySession().get(input.sessionID) ?? EMPTY_LOADED_SKILLS))
        const mcpServers = createMemo(() => prioritizeMcpErrors(ctx.data.location.mcp?.server?.list(session()?.location) ?? []))
        const slotLocation = (): LocationRef => session()?.location ?? ctx.location ?? ctx.data.location.default()

        // Slot renders run once, untracked. Effects follow its reactive Session
        // input and the message window instead of relying on claim re-renders.
        createEffect(() => {
          const messages = ctx.data.session.message.list(input.sessionID)
          // Track async descendant discovery/backfill and reactive server catalog.
          descendantRevision()
          const serverNames = mcpServers().map((server) => server.name)
          const invokingSkills = extractInvokingSkillIDs(messages)
          applyLoads(input.sessionID, extractSkillLoadState(messages))
          applyInvoking(input.sessionID, invokingSkills)
          undismissKeys(setDismissedSkillsBySession, input.sessionID, invokingSkills)

          // Aggregate each session's MCP and skill state independently: never
          // concatenate parent and child message arrays across a compaction boundary.
          const descendantIDs = collectDescendantIDs(input.sessionID, messages)
          for (const descendantID of descendantIDs) ensureDescendantSession(descendantID)
          const aggregatedInvokingSkills = new Set(invokingSkills)
          const invokingCountsBySession: Map<string, number>[] = [
            extractInvokingMcpCallCounts(messages, serverNames),
          ]
          const usedCountsBySession: Map<string, number>[] = [
            extractUsedMcpCallCounts(messages, serverNames),
          ]
          for (const descendantID of descendantIDs) {
            const childMessages = descendantMessages(descendantID)
            // A child may load a skill the parent agent cannot see; parent view
            // still surfaces it as loaded and pins it above unloaded rows.
            applyLoads(input.sessionID, { loaded: extractSkillLoadState(childMessages).loaded })
            for (const id of extractInvokingSkillIDs(childMessages)) aggregatedInvokingSkills.add(id)
            invokingCountsBySession.push(extractInvokingMcpCallCounts(childMessages, serverNames))
            usedCountsBySession.push(extractUsedMcpCallCounts(childMessages, serverNames))
          }
          if (aggregatedInvokingSkills.size !== invokingSkills.size) {
            applyInvoking(input.sessionID, aggregatedInvokingSkills)
            undismissKeys(setDismissedSkillsBySession, input.sessionID, aggregatedInvokingSkills)
          }
          const invokingMcp = new Set(aggregateMcpCallCounts(invokingCountsBySession).keys())
          applyInvokingMcp(input.sessionID, invokingMcp)
          undismissKeys(setDismissedMcpBySession, input.sessionID, invokingMcp)
          const usedCounts = aggregateMcpCallCounts(usedCountsBySession)
          applyUsedMcp(input.sessionID, new Set(usedCounts.keys()))
          const previousCounts = mcpUsedCountsBySession.get(input.sessionID)
          const newlySettled: string[] = []
          for (const [name, count] of usedCounts) {
            if (count > (previousCounts?.get(name) ?? 0)) newlySettled.push(name)
          }
          if (usedCounts.size === 0) mcpUsedCountsBySession.delete(input.sessionID)
          else mcpUsedCountsBySession.set(input.sessionID, new Map(usedCounts))
          if (newlySettled.length > 0) undismissKeys(setDismissedMcpBySession, input.sessionID, newlySettled)
          ensureBackfill(input.sessionID)
        })

        return (
          <SkillsMcpBar
            collapsed={() => ui.collapsed}
            activeTab={effectiveTab}
            switchOn={() => settings().switch === "on"}
            onToggleCollapsed={toggleCollapsed}
            onSelectTab={(tab) => mutateUI((draft) => { draft.activeTab = tab; draft.collapsed = false })}
            onOpenManage={() => openManagerDialog(effectiveTab())}
            refreshing={() => refreshing()}
            onRefresh={() => { void refreshAll() }}
            servers={mcpServers}
            invoking={() => invokingMcpBySession().get(input.sessionID) ?? EMPTY_MCP_SERVERS}
            used={() => usedMcpBySession().get(input.sessionID) ?? EMPTY_MCP_SERVERS}
            dismissed={() => dismissedMcpBySession().get(input.sessionID) ?? EMPTY_DISMISSED_IDS}
            onServerClick={(server) => {
              const sessionID = input.sessionID
              const used = usedMcpBySession().get(sessionID)?.has(server.name) ?? false
              const invoking = invokingMcpBySession().get(sessionID)?.has(server.name) ?? false
              const dismissed = dismissedMcpBySession().get(sessionID)?.has(server.name) ?? false
              if (used && !invoking && !dismissed) dismissKey(setDismissedMcpBySession, sessionID, server.name)
            }}
            onServerRetry={(server) => retryMcpServer(server, input.sessionID)}
            skills={() => panel().skills}
            skillScope={() => settings().scope}
            loadedIDs={() => loadedBySession().get(input.sessionID) ?? EMPTY_LOADED_SKILLS}
            invokingIDs={() => invokingBySession().get(input.sessionID) ?? EMPTY_INVOKING_SKILLS}
            dismissedIDs={() => dismissedSkillsBySession().get(input.sessionID) ?? EMPTY_DISMISSED_IDS}
            emptyMessage={() => panel().emptyMessage}
            locationDirectory={() => slotLocation().directory}
            visibleSkills={() => settings().visibleSkills}
            onSkillClick={(skill, button) => {
              const sessionID = input.sessionID
              const loaded = loadedBySession().get(sessionID)?.has(skill.id) ?? false
              const invoking = invokingBySession().get(sessionID)?.has(skill.id) ?? false
              const dismissed = dismissedSkillsBySession().get(sessionID)?.has(skill.id) ?? false
              if (loaded && !invoking && !dismissed) dismissKey(setDismissedSkillsBySession, sessionID, skill.id)
              const click = (["left-click", "middle-click", "right-click"] as const)[button]
              if (settings().mention === click) {
                const location = session()?.location
                if (location) insertSkill(skill, location)
              } else if (settings().preview === click) {
                openSkillPreview(skill, session()?.location ?? ctx.location ?? ctx.data.location.default())
              }
            }}
            theme={() => ctx.theme}
            themeMode={() => ctx.themeMode}
          />
        )
      },
    })

    return () => {
      disposed = true
      disposePrefsScope()
      stopNativeSelection?.()
      if (initialRefreshTimer !== undefined) clearTimeout(initialRefreshTimer)
      for (const timer of [...pendingAdminTimers]) {
        clearTimeout(timer)
        pendingAdminResolvers.get(timer)?.()
      }
      pendingAdminTimers.clear()
      pendingAdminResolvers.clear()
      for (const controller of backfilling.values()) controller.abort()
      backfilling.clear()
      for (const controller of sampling.values()) controller.abort()
      sampling.clear()
      for (const controller of descendantHistoryPending.values()) controller.abort()
      descendantHistoryPending.clear()

      unregisterSlot()
      unregisterSkillUpdated()
      unregisterProjectUpdated()
      unregisterSkillActivated()
      unregisterSessionCreated()
      for (const unregister of unregisterDescendantEvents) unregister()
      unregisterSessionDeleted()
      unregisterCompactionEnded()
    }
  },
})
