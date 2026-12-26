/** @jsxImportSource @opentui/solid */
import { expect, spyOn, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import * as os from "node:os"
import { basename, dirname, join } from "node:path"
import { Show, createComponent, createRoot, createSignal, getOwner, onCleanup } from "solid-js"
import { createData } from "@opencode/client/solid"
import { CliRenderEvents, CodeRenderable, RGBA, Selection, SyntaxStyle, TextAttributes, TextBufferRenderable, TextTableRenderable } from "@opentui/core"
import { TestRecorder } from "@opentui/core/testing"
import type { KeyEvent, Renderable, ScrollBoxRenderable, TextareaRenderable } from "@opentui/core"
import { testRender, useRenderer } from "@opentui/solid"
import { createStore, produce } from "solid-js/store"
import type { Plugin } from "@opencode/plugin/tui"
import { PluginContextProvider } from "@opencode/plugin/tui"
import type { KeymapLayer } from "@opencode/plugin/tui/context"
import { estimateSkillTokens, estimateTokens, formatTokenCount } from "../src/skill-data"
import { CURRENT_SETTINGS_VERSION, defaultStoredSettings, migrateStoredSettings } from "../src/settings-migrate"
import { badgeWidthOf, computeHeaderLayout } from "../src/components/skills-mcp-bar"
import { DEFAULT_MANAGER_FILTERS } from "../src/sidebar-types"
import { contrastRatio, mixRgba, pickContrastColor, relativeLuminance } from "../src/color-utils"
import { ActivityIndicator, SPINNER_FRAMES, SPINNER_INTERVAL_MS, USED_COLOR } from "../src/components/activity-spinner"

const { default: plugin } = await import(process.env.PLUGIN_TEST_ENTRY ?? "../src/tui")

/** Mock server's empty directory sample plus the registered, not preview, payloads. */
const previewStatsLabel = (chars: number, skill: Parameters<typeof estimateSkillTokens>[0]) =>
  `stats: chars ${chars.toLocaleString("en-US")} · list entry ${tokenLabel(estimateSkillTokens(skill, "listing"))} · load cost ${tokenLabel(estimateSkillTokens({ ...skill, fileSamples: [] }, "load-delta"))} · total cost ${tokenLabel(estimateSkillTokens({ ...skill, fileSamples: [] }, "loaded-total"))}`
const tokenLabel = (tokens: number | undefined) => tokens === undefined ? "-" : `~${formatTokenCount(tokens)} tok`

const white = RGBA.fromHex("#ffffff")
const USED_RGBA = RGBA.fromHex(USED_COLOR)
const DOT_CHARS = ["•", ...SPINNER_FRAMES]
/** Loaded/invoked rows in an active turn animate; normalize frames for layout/state assertions. */
const normalizeDots = (text: string) => [...text].map((char) => DOT_CHARS.includes(char) ? "•" : char).join("")
const isDotText = (text: string) => DOT_CHARS.some((char) => text.includes(char))
const dotSpanOf = (spans: any[]) => spans.find((span) => isDotText(span.text))!
const dotCharOf = (spans: any[]) => DOT_CHARS.find((char) => dotSpanOf(spans).text.includes(char))!
function rowDotSpan(view: Awaited<ReturnType<typeof testRender>>, id: string) {
  const node = view.renderer.root.findDescendantById(id)
  if (!node) return undefined
  const spans = view.captureSpans().lines[node.y]?.spans ?? []
  return spans.find((item) => DOT_CHARS.some((char) => item.text.includes(char)))
}
/** Visual dot state: blue bullet = used, spinner = active invocation, otherwise idle/unloaded. */
function rowDotState(view: Awaited<ReturnType<typeof testRender>>, id: string): "used" | "active" | "idle" | undefined {
  const span = rowDotSpan(view, id)
  if (!span) return undefined
  if (SPINNER_FRAMES.some((frame) => span.text.includes(frame))) return "active"
  return span.text.includes("•") && span.fg.equals(USED_RGBA) ? "used" : "idle"
}
/** A displayed loaded row shows either its blue used bullet or an active spinner. */
const rowIsLoaded = (view: Awaited<ReturnType<typeof testRender>>, id: string) => {
  const state = rowDotState(view, id)
  return state === "used" || state === "active"
}
const rowIsIdle = (view: Awaited<ReturnType<typeof testRender>>, id: string) => rowDotState(view, id) === "idle"

/** Plugin context stand-in; tests override only what they assert on. */
const makeContext = (overrides: {
  storage?: Record<string, unknown>
  prefs?: Record<string, unknown>
  settings?: Record<string, unknown>
  useProductionCollapsed?: boolean
  useProductionDefaults?: boolean
  messages?: (sessionID: string) => unknown[]
  skills?: (location?: any) => unknown[]
  skillSync?: (location: any) => Promise<void>
  agentSync?: (location: any) => Promise<void>
  session?: (sessionID: string) => any
  family?: (sessionID: string) => string[]
  root?: (sessionID: string) => string
  sessionSync?: (sessionID: string, options?: any) => Promise<void>
  sessionInvalidate?: (sessionID: string) => void
  messageSync?: (sessionID: string) => Promise<void>
  messageInvalidate?: (sessionID: string) => void
  agents?: (location: any) => any[] | undefined
  mcpServers?: (location?: any) => unknown[]
  mcpServerSync?: (location?: any) => Promise<void>
  mcpServerInvalidate?: (location?: any) => void
  messageList?: (input: any) => Promise<any>
  fileList?: (input: any, options?: any) => Promise<any>
  mcpConnect?: (input: any) => Promise<void>
  toastShow?: (options: any) => void
  clearSelection?: () => void
  on?: (name: string, callback: (event: any) => void) => () => void
  slot?: (options: { render: (input: { sessionID: string }) => any }) => () => void
  dialogShow?: () => void
  onDialogShow?: (render: () => any) => void
  onDialogClear?: () => void
  dialogSet?: (options: any) => void
  keymap?: Partial<Plugin.Context["keymap"]>
} = {}) => {
  // The host keeps reactive catalogs per location, not a single UI-wide list.
  const [revision, setRevision] = createSignal(0)
  const catalogs = new Map<string, unknown[]>()
  const defaultAgents = [{ id: "build", permissions: [] }]
  const ready = new Set<string>()
  const pending = new Map<string, Promise<void>>()
  const key = (location: any) => JSON.stringify([location.directory, location.workspaceID])
  const skill = {
    sync(location: any): Promise<void> {
      const id = key(location)
      if (pending.has(id)) return pending.get(id)!
      if (ready.has(id)) return Promise.resolve()
      const request = Promise.resolve(overrides.skillSync?.(location)).then(() => {
        catalogs.set(id, overrides.skills?.(location) ?? [])
        ready.add(id)
        setRevision((value) => value + 1)
      }).finally(() => pending.delete(id))
      pending.set(id, request)
      return request
    },
    list(location: any) { revision(); return catalogs.get(key(location)) },
    invalidate(location: any) { ready.delete(key(location)) },
  }
  const dialogSetCalls: any[] = []
  const useProd = overrides.useProductionDefaults || overrides.useProductionCollapsed
  const context = {
    location: { directory: process.cwd() },
    themeMode: "dark",
    renderer: { clearSelection: overrides.clearSelection ?? (() => {}) },
    storage: {
      store: (_key: string, options: { initial: object }) => {
        const initialState = {
          ...structuredClone(options.initial),
          ...(overrides.settings ? { ...structuredClone(overrides.settings), settingsVersion: 2 } : {}),
        }
        const [state, setState] = createStore(structuredClone(initialState))
        return [state, async (mutation: (draft: object) => void) => {
          setState(produce((draft) => { mutation(draft) }))
        }]
      },
      memory: (_key: string, options: { initial: object }) => {
        const [state, setState] = createStore(structuredClone({
          ...options.initial,
          ...(useProd ? {} : { collapsed: false, activeTab: "skill" }),
          ...overrides.prefs,
        }))
        return [state, (mutation: (draft: object) => void) => setState(produce(mutation))]
      },
      ...overrides.storage,
    },
    theme: {
      hue: {
        accent: {
          100: RGBA.fromHex("#eadcf7"), 200: RGBA.fromHex("#c792ea"), 300: RGBA.fromHex("#b07be0"),
          400: RGBA.fromHex("#9d7cd8"), 500: RGBA.fromHex("#7e5cc4"), 600: RGBA.fromHex("#6548a8"),
          700: RGBA.fromHex("#4d3784"), 800: RGBA.fromHex("#35265e"), 900: RGBA.fromHex("#1f1738"),
        },
        interactive: { 200: RGBA.fromHex("#4f9cf7"), 600: RGBA.fromHex("#1d4ed8") },
      },
      categorical: [{ 200: white }],
      background: {
        base: white,
        raised: { base: RGBA.fromHex("#21262d"), high: RGBA.fromHex("#30363d"), max: RGBA.fromHex("#3d444d") },
        action: { primary: { focused: white } },
      },
      border: { base: RGBA.fromHex("#30363d") },
      text: {
        base: white, muted: white,
        action: { primary: { focused: white } },
        feedback: {
          success: { base: RGBA.fromHex("#22c55e") }, error: { base: RGBA.fromHex("#ff5555") },
          warning: { base: RGBA.fromHex("#ffaa00") }, info: { base: white },
        },
      },
      markdown: {
        text: white, heading: white, strong: white, emphasis: white,
        listItem: white, blockQuote: white, code: white, link: white, linkText: white,
      },
      surface: () => context.theme,
    },
    client: {
      message: { list: overrides.messageList ?? (async () => ({ data: [], cursor: {} })) },
      file: { list: overrides.fileList ?? (async () => ({ location: context.location, data: [] })) },
      mcp: { connect: overrides.mcpConnect ?? (async () => {}) },
    },
    keymap: { layer: () => {}, commands: () => [], dispatch: () => {}, ...overrides.keymap },
    data: {
      session: {
        get: (sessionID: string) => overrides.session ? overrides.session(sessionID) : { agent: "build", location: context.location },
        root: (sessionID: string) => overrides.root ? overrides.root(sessionID) : sessionID,
        family: (sessionID: string) => overrides.family ? overrides.family(sessionID) : [],
        sync: async (sessionID: string, options?: any) => { await overrides.sessionSync?.(sessionID, options) },
        invalidate: (sessionID: string) => { overrides.sessionInvalidate?.(sessionID) },
        message: {
          list: (sessionID: string) => overrides.messages?.(sessionID) ?? [],
          sync: async (sessionID: string) => { await overrides.messageSync?.(sessionID) },
          invalidate: (sessionID: string) => { overrides.messageInvalidate?.(sessionID) },
        },
      },
      location: {
        default: () => ({ directory: process.cwd() }),
        skill,
        agent: {
          sync: async (location: any) => { await overrides.agentSync?.(location) },
          list: (location: any) => overrides.agents ? overrides.agents(location) : defaultAgents,
        },
        mcp: {
          server: {
            list: (location?: any) => overrides.mcpServers?.(location) ?? [],
            sync: async (location?: any) => { await overrides.mcpServerSync?.(location) },
            invalidate: (location?: any) => { overrides.mcpServerInvalidate?.(location) },
          },
        },
      },
      on: (name: string, callback: (event: any) => void) => overrides.on?.(name, (event) => {
        if (name === "skill.updated") skill.invalidate(event.location ?? context.location)
        callback(event)
      }) ?? (() => {}),
    },
    ui: {
      slot: overrides.slot ?? (() => () => {}),
      dialog: {
        show: (render: () => any) => {
          overrides.onDialogShow?.(() => {
            const renderer = useRenderer() as { nativeScene?: unknown }
            Object.assign(context.renderer, { nativeScene: renderer.nativeScene ?? context.renderer })
            return render()
          })
          overrides.dialogShow?.()
        },
        set: (options: any) => {
          dialogSetCalls.push(options)
          overrides.dialogSet?.(options)
        },
        clear: () => { overrides.onDialogClear?.() },
      },
      router: { current: () => ({ type: "session", sessionID: "session-1" }) },
      toast: { show: overrides.toastShow ?? (() => {}) },
    },
  }
  return Object.assign(context, { __dialogSetCalls: dialogSetCalls }) as unknown as Plugin.Context
}

function nodeOf(view: Awaited<ReturnType<typeof testRender>>, id: string) {
  const node = view.renderer.root.findDescendantById(id)
  if (!node) throw new Error(`Missing node: ${id}`)
  return node
}

const clickPoint = (node: { x: number; y: number; width: number }) =>
  ({ x: node.x + Math.min(2, Math.max(0, node.width - 1)), y: node.y })

async function clickNode(view: Awaited<ReturnType<typeof testRender>>, id: string, button = 0) {
  const point = clickPoint(nodeOf(view, id))
  await view.mockMouse.click(point.x, point.y, button)
  await view.flush()
}

async function pressNode(view: Awaited<ReturnType<typeof testRender>>, id: string, button = 0) {
  const point = clickPoint(nodeOf(view, id))
  await view.mockMouse.pressDown(point.x, point.y, button)
}

async function releaseNode(view: Awaited<ReturnType<typeof testRender>>, id: string, button = 0) {
  const point = clickPoint(nodeOf(view, id))
  await view.mockMouse.release(point.x, point.y, button)
  await view.flush()
}

async function waitUntil(
  view: Awaited<ReturnType<typeof testRender>>,
  predicate: () => boolean,
  timeoutMs = 4000,
) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    await view.flush()
    if (predicate()) return
    if (Date.now() >= deadline) throw new Error("Timed out waiting for condition after " + timeoutMs + "ms")
    await Bun.sleep(25)
  }
}

const modalLayerOf = (host: { rawLayers: () => KeymapLayer[] }) =>
  host.rawLayers().find((layer) => layer.mode === "modal" && layer.priority === 10)

const modalCommandOf = (host: { rawLayers: () => KeymapLayer[] }, bind: string) => {
  const layer = modalLayerOf(host)
  if (!layer) throw new Error("Missing modal layer")
  const command = layer.commands?.find((item) => typeof item.bind === "string" && item.bind.split(",").includes(bind))
  if (!command) throw new Error("Missing modal command: " + bind)
  return command
}

async function openSkillManagerPage(view: Awaited<ReturnType<typeof testRender>>, host: { rawLayers: () => KeymapLayer[]; open: () => void }) {
  host.open()
  await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
  modalCommandOf(host, "tab").run!()
  await view.flush()
  modalCommandOf(host, "tab").run!()
  await view.waitForFrame((frame) => frame.includes("skills · proj "))
}

async function openFilterManagerPage(view: Awaited<ReturnType<typeof testRender>>, host: { open: () => void }) {
  host.open()
  await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
  await clickNode(view, "manager-dialog.nav.filter")
  await view.waitForFrame((frame) => frame.includes("MCP status") && frame.includes("MCP name") && frame.includes("SKILL source") && frame.includes("SKILL name") && frame.includes("Clear filters"))
}

/** Fixed-session panels share a lifecycle; layout and session-switch tests stay explicit. */
async function withPanel(
  context: Plugin.Context,
  check: (view: Awaited<ReturnType<typeof testRender>>) => Promise<void>,
  { width = 60, height = 12, sessionID = "session-1" } = {},
) {
  let render!: (input: { sessionID: string }) => any
  Object.assign(context.ui, { slot: (claim: { render: typeof render }) => { render = claim.render; return () => {} } })
  const cleanup = plugin.setup!(context) as () => void
  let view: Awaited<ReturnType<typeof testRender>> | undefined
  try {
    view = await testRender(() => createComponent(render, { sessionID }), { width, height })
    await check(view)
  } finally {
    cleanup()
    view?.renderer.destroy()
  }
}

/** Slice a rendered line by terminal columns (surrogate-pair glyphs count by display width, not UTF-16 units). */
function sliceColumns(line: string, start: number, width: number) {
  let column = 0
  let result = ""
  for (const char of line) {
    const charWidth = Bun.stringWidth(char)
    if (column + charWidth > start && column < start + width) result += char
    column += charWidth
    if (column >= start + width) break
  }
  return result
}

function cell(view: Awaited<ReturnType<typeof testRender>>, id: string) {
  const node = view.renderer.root.findDescendantById(id)!
  return sliceColumns(view.captureCharFrame().split("\n")[node.y], node.x, node.width).trim()
}

async function waitForMarkdown(view: Awaited<ReturnType<typeof testRender>>) {
  // Worker-backed highlighting can outlive render-idle. Wait for the public
  // completion promises instead of adding sleeps/retries to a frame assertion.
  await view.renderOnce()
  const pending: Promise<void>[] = []
  const visit = (node: Renderable) => {
    if (node instanceof CodeRenderable) pending.push(node.highlightingDone)
    for (const child of node.getChildren()) visit(child)
  }
  visit(view.renderer.root)
  await Promise.all(pending)
  await view.flush()
}

/** Minimal host: modal keymap lifetime, composer refocus, and the native /skills callback. */
async function withSider(
  context: Plugin.Context,
  check: (view: Awaited<ReturnType<typeof testRender>>, host: {
    open: () => void
    escape: () => Promise<void>
    prompt: TextareaRenderable
    draft: { text: string; files: unknown[]; skills: any[] }
    dispatches: string[]
    submits: () => number
    cleanup: () => void
    setCalls: any[]
    rawLayers: () => KeymapLayer[]
    change: (setting: string, direction?: "left" | "right" | "enter") => Promise<void>
  }) => Promise<void>,
  { width = 80, height = 26, kittyKeyboard = false, nativeReady = true as boolean | (() => boolean), onNativeOpen = () => {}, text = "keep @file ", shell = false, sessionID = () => "session-1" } = {},
) {
  const [dialog, setDialog] = createSignal<() => any>()
  const layers = new Set<() => KeymapLayer>()
  const setCalls: any[] = []
  const dispatches: string[] = []
  const draft = { text, files: [{ uri: "file:///keep.txt" }], skills: [] as any[] }
  let prompt!: TextareaRenderable
  let sidebar!: (input: { sessionID: string }) => any
  let submits = 0
  const commandEnabled = (command: any) => typeof command.enabled === "function" ? command.enabled() : command.enabled !== false
  const commands = () => [...layers].map((layer) => layer())
    .filter((layer) => (layer.mode === "global" || (layer.mode ?? "base") === (dialog() ? "modal" : "base")))
    .filter((layer) => typeof layer.enabled === "function" ? layer.enabled() : layer.enabled !== false)
    .toSorted((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
    .flatMap((layer) => layer.commands ?? [])
    .filter(commandEnabled)
    .concat(dialog() ? [{ bind: "escape", run: () => setDialog(undefined) }] : [])

  function NativeSkills() {
    // Same input order and onSelect semantics as the v2.0.24 native DialogSkill.
    const registered = context.data.location.skill.list(context.location) ?? []
    let index = 0
    context.keymap.layer(() => ({ mode: "modal", commands: [
      { id: "dialog.select.home", run: () => { index = 0 } },
      { id: "dialog.select.next", run: () => { index = (index + 1) % registered.length } },
      { id: "dialog.select.submit", run: () => {
        const id = registered[index]?.id
        if (id && !draft.skills.some((skill) => skill.id === id)) {
          const mentionText = `@${id}`
          const start = prompt.cursorOffset
          prompt.insertText(mentionText + " ")
          draft.text = prompt.plainText
          draft.skills.push({ id, mention: { start, end: start + mentionText.length, text: mentionText } })
        }
        context.ui.dialog.clear()
      } },
    ] }))
    return <Show when={typeof nativeReady === "function" ? nativeReady() : nativeReady} fallback={<text>Loading native skills…</text>}>
      <input ref={(value) => {
        value.traits = { status: "FILTER" }
        queueMicrotask(() => { if (!value.isDestroyed) value.focus() })
      }} placeholder="Native skills" />
    </Show>
  }

  Object.assign(context, { keymap: {
    layer: (factory: () => KeymapLayer) => {
      layers.add(factory)
      if (getOwner()) onCleanup(() => layers.delete(factory))
    },
    commands: () => [...commands(), ...(!dialog() ? [{ id: "prompt.skills", run: () => { setDialog(() => NativeSkills); onNativeOpen() } }] : [])],
    dispatch: (id: string) => {
      dispatches.push(id)
      context.keymap.commands().find((command) => command.id === id)?.run()
    },
  } })
  Object.assign(context.ui, {
    slot: (claim: { render: typeof sidebar }) => { sidebar = claim.render; return () => {} },
    dialog: {
      show: (render: () => any) => setDialog(() => () => <PluginContextProvider value={context}>{render()}</PluginContextProvider>),
      clear: () => setDialog(undefined),
      set: (options: any) => { setCalls.push(options) },
    },
  })
  Object.assign(context.theme, {
    hue: { ...context.theme.hue, accent: { ...context.theme.hue.accent, 200: RGBA.fromHex("#c792ea") } },
    background: {
      ...context.theme.background,
      base: RGBA.fromHex("#161b22"),
      formfield: { focused: RGBA.fromHex("#21262d") },
      action: { primary: { focused: RGBA.fromHex("#fab283") } },
    },
    text: { ...context.theme.text, action: { primary: { focused: RGBA.fromHex("#161b22") } }, formfield: { focused: white } },
  })
  const pluginCleanup = plugin.setup!(context) as () => void
  let stopped = false
  const cleanup = () => { if (!stopped) { stopped = true; pluginCleanup() } }
  const view = await testRender(() => {
    Object.assign(context, { renderer: useRenderer() })
    return <box width="100%" height="100%">
      {createComponent(sidebar, { get sessionID() { return sessionID() } })}
      <textarea ref={(value) => { prompt = value; Object.assign(value, { traits: { owner: "opencode", role: "prompt", capture: shell ? undefined : ["tab"], status: shell ? "SHELL" : undefined } }) }}
        initialValue={text} height={2} focused={!dialog()} onSubmit={() => { submits++ }} />
      <Show when={dialog()} keyed>{(render) => <box position="absolute" top={0} width="100%" height="100%" zIndex={100} backgroundColor="#161b22">{render}</box>}</Show>
    </box>
  }, { width, height, kittyKeyboard })
  const onKey = (event: KeyEvent) => {
    const key = [event.ctrl ? "ctrl" : "", event.shift ? "shift" : "", event.name].filter(Boolean).join("+")
    const command = commands().find((command) => typeof command.bind === "string" && command.bind.split(",").includes(key))
    if (!command) return
    event.preventDefault()
    event.stopPropagation()
    command.run(undefined, event)
  }
  view.renderer.keyInput.on("keypress", onKey)
  const open = () => context.keymap.dispatch("opencode-skills-mcp-tui.sider")
  // A bare ESC is an ambiguous sequence prefix; let its parser deadline expire.
  const escape = () => view.mockInput.pressKeys(["ESCAPE"], 100)
  const change = async (setting: string, direction: "left" | "right" | "enter" = "right") => {
    open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    view.mockInput.pressKey("HOME")
    const index = ["switch", "scope", "visibleSkills", "preview", "mention"].indexOf(setting)
    expect(index).toBeGreaterThanOrEqual(0)
    for (let i = 0; i < index; i++) view.mockInput.pressArrow("down")
    if (direction === "enter") view.mockInput.pressEnter()
    else view.mockInput.pressArrow(direction)
    await view.flush()
    await escape()
    await view.flush()
  }
  try {
    await view.flush()
    await check(view, { open, escape, prompt, draft, dispatches, submits: () => submits, cleanup, setCalls, rawLayers: () => [...layers].map((layer) => layer()), change })
  } finally {
    cleanup()
    view.renderer.keyInput.off("keypress", onKey)
    view.renderer.destroy()
    layers.clear()
  }
}

test("left and right sidebar headers click on release without opening settings; badges select and only the arrow toggles collapse", async () => {
  let render!: (input: { sessionID: string }) => any
  let unregistered = false
  let dialogShown = 0
  let clearSelectionCalls = 0
  const events = new Map<string, (event: any) => void>()
  // Reactive stand-in for the host's message store: the plugin rescans it
  // whenever the slot claim re-renders.
  const [sessionID] = createSignal("session-1")
  const [messageRevision, setMessageRevision] = createSignal(0)
  const messages: any[] = [
    {
      id: "msg_tool",
      type: "assistant",
      content: [
        {
          type: "tool",
          id: "call_1",
          name: "skill",
          executed: false,
          state: {
            status: "completed",
            input: { id: "beta" },
            content: [{ type: "text", text: '<skill_content name="beta">\n# Skill: beta\n' }],
          },
          time: { created: 1, completed: 2 },
        },
      ],
    },
  ]
  const context = makeContext({
    settings: { mention: "off" },
    messages: () => { messageRevision(); return messages },
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "# Alpha" }, { id: "beta", name: "beta", description: "Beta", content: "# Beta" }],
    on: (name, callback) => {
      events.set(name, callback)
      return () => { events.delete(name) }
    },
    slot: (options) => {
      render = options.render
      return () => { unregistered = true }
    },
    dialogShow: () => { dialogShown++ },
    clearSelection: () => { clearSelectionCalls++ },
  })
  const cleanup = plugin.setup!(context) as () => void
  const view = await testRender(() => (
    <box width="100%" height={12}>
      <scrollbox>{createComponent(render, { get sessionID() { return sessionID() } })}</scrollbox>
    </box>
  ), { width: 40, height: 16 })
  try {
    // Message-store scan marks the skill-tool load from history.
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.includes("beta"))
    await view.waitForFrame((frame) => frame.indexOf("beta") < frame.indexOf("alpha"))
    // A later message (user attachment for alpha) is picked up when the claim
    // re-renders, without any durable activation event.
    messages.push({
      id: "msg_user",
      type: "user",
      text: "@alpha",
      files: [],
      agents: [],
      skills: [{ id: "alpha", name: "alpha" }],
    })
    setMessageRevision(1)
    // Only the arrow toggles collapse/expand, once per left release, never on press; middle clicks stay no-ops.
    for (const button of [0, 2] as const) {
      await pressNode(view, "mcp-skill-bar.toggle", button)
      expect(view.captureCharFrame()).toContain("▼")
      expect(view.captureCharFrame()).toContain("alpha")
      expect(dialogShown).toBe(0)
      await releaseNode(view, "mcp-skill-bar.toggle", button)
      if (button === 0) {
        await view.waitForFrame((frame) => frame.includes("▶"))
        expect(view.captureCharFrame()).not.toContain("alpha")
        expect(view.captureCharFrame()).toContain("MCP ")
        expect(view.captureCharFrame()).toContain("SKILL  2")
      } else {
        expect(view.captureCharFrame()).toContain("▼")
      }
      await view.mockMouse.click(nodeOf(view, "mcp-skill-bar.toggle").x + 1, nodeOf(view, "mcp-skill-bar.toggle").y, 1)
      await view.flush()
      expect(view.captureCharFrame()).toContain(button === 0 ? "▶" : "▼")
      expect(dialogShown).toBe(0)
      if (button === 0) {
        await clickNode(view, "mcp-skill-bar.toggle")
        await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("alpha"))
        expect(dialogShown).toBe(0)
      }
    }
    // Clicking the active SKILL badge never collapses, on press/release or middle click.
    for (const button of [0, 2] as const) {
      await pressNode(view, "mcp-skill-bar.tab-skill", button)
      expect(view.captureCharFrame()).toContain("▼")
      expect(view.captureCharFrame()).toContain("alpha")
      await releaseNode(view, "mcp-skill-bar.tab-skill", button)
      await view.flush()
      expect(view.captureCharFrame()).toContain("▼")
      expect(view.captureCharFrame()).toContain("alpha")
      expect(dialogShown).toBe(0)
    }
    for (let index = 0; index < 3; index++) await clickNode(view, "mcp-skill-bar.tab-skill")
    expect(view.captureCharFrame()).toContain("▼")
    expect(view.captureCharFrame()).toContain("alpha")

    // Inactive badge selects its tab and expands; repeated clicks on the now-active badge keep it expanded.
    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("MCP  0") && frame.includes("No MCP servers configured"))
    for (let index = 0; index < 3; index++) await clickNode(view, "mcp-skill-bar.tab-mcp")
    expect(view.captureCharFrame()).toContain("▼")
    expect(view.captureCharFrame()).toContain("No MCP servers configured")
    expect(dialogShown).toBe(0)
    // Collapsed MCP tab expands when its active badge is clicked (no fold).
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("No MCP servers configured"))
    expect(dialogShown).toBe(0)
    // Back to SKILL, then collapse and click its active badge: expands again instead of staying folded.
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("alpha"))
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("alpha"))
    expect(dialogShown).toBe(0)
    expect(clearSelectionCalls).toBe(0)
    for (const button of [0, 2] as const) {
      const before = dialogShown
      await pressNode(view, "skills-panel.alpha", button)
      expect(dialogShown).toBe(before)
      await releaseNode(view, "skills-panel.alpha", button)
      expect(dialogShown).toBe(before + (button === 0 ? 1 : 0))
      // Clear leftover selections so the host backdrop can dismiss on one click.
      expect(clearSelectionCalls).toBe(dialogShown)
      expect(view.captureCharFrame()).toContain("▼")
      await waitUntil(view, () => rowIsLoaded(view, "skills-panel.alpha") && rowIsLoaded(view, "skills-panel.beta"))
    }
    // Gear clicks toggle the manager dialog once per release; middle clicks stay no-ops.
    for (const button of [0, 2] as const) {
      const before = dialogShown
      await pressNode(view, "mcp-skill-bar.manage", button)
      expect(dialogShown).toBe(before)
      await releaseNode(view, "mcp-skill-bar.manage", button)
      expect(dialogShown).toBe(before + (button === 0 ? 1 : 0))
      expect(clearSelectionCalls).toBe(dialogShown)
      expect(view.captureCharFrame()).toContain("▼")
    }
    await view.mockMouse.click(nodeOf(view, "mcp-skill-bar.toggle").x + 1, nodeOf(view, "mcp-skill-bar.toggle").y, 1)
    await view.mockMouse.click(nodeOf(view, "mcp-skill-bar.manage").x + 1, nodeOf(view, "mcp-skill-bar.manage").y, 1)
    await view.flush()
    expect(view.captureCharFrame()).toContain("▼")
    expect(dialogShown).toBe(2)
  } finally {
    cleanup()
    view.renderer.destroy()
  }
  expect(unregistered).toBe(true)
  expect(events.size).toBe(0)
})

test("collapsing stays per-terminal instead of syncing across TUI instances", async () => {
  // Host semantics: storage.store is durable AND live-synced across running
  // TUI instances, storage.memory is scoped to one TUI process. Both contexts
  // here share one durable backend, so using storage.store for the collapse
  // toggle would flip the other terminal too (the reported bug).
  const [sharedDurable, setSharedDurable] = createStore({ ...defaultStoredSettings(), collapsed: false })
  let storeCalls = 0
  let durableWrites = 0
  const memories: { collapsed: boolean }[] = []
  const renders: ((input: { sessionID: string }) => any)[] = []
  const makeTerminalContext = () => {
    const [memoryState, setMemoryState] = createStore({
      collapsed: false, activeTab: "skill", switch: "on", scope: "model",
      preview: "left-click", mention: "right-click", token: "listing", state: "on",
    })
    memories.push(memoryState)
    return makeContext({
      storage: {
        store: () => {
          storeCalls++
          return [sharedDurable, async (mutation: (draft: object) => void) => {
            durableWrites++
            setSharedDurable(produce(mutation))
          }]
        },
        memory: () => [memoryState, (mutation: (draft: object) => void) => setMemoryState(produce(mutation))],
      },
      skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "# Alpha" }],
      slot: (options) => {
        renders.push(options.render)
        return () => {}
      },
    })
  }

  const cleanupA = plugin.setup!(makeTerminalContext()) as () => void
  const cleanupB = plugin.setup!(makeTerminalContext()) as () => void
  const view = await testRender(() => (
    <box width="100%" height={12}>
      <scrollbox>{renders[0]({ sessionID: "session-1" })}</scrollbox>
    </box>
  ), { width: 40, height: 16 })
  try {
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.includes("▼"))
    // Collapse in the first terminal…
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶") && !frame.includes("alpha"))
    // …the second terminal keeps its own state, and no shared durable write happened.
    expect(memories[0].collapsed).toBe(true)
    expect(memories[1].collapsed).toBe(false)
    expect(storeCalls).toBe(2)
    expect(durableWrites).toBe(0)
    expect(sharedDurable.collapsed).toBe(false)
  } finally {
    cleanupA()
    cleanupB()
    view.renderer.destroy()
  }
})

test("preview dialog renders wrapped description and body without title or overlap", async () => {
  // Regression: the description used to be a wrapping <text> that lays out as
  // one line but draws every wrapped line, overwriting the dialog contents.
  let dialogRender!: () => any
  const skill = {
    id: "find-skills",
    name: "find-skills",
    description: `Helps users discover and install agent skills when they ask questions like "how do I do X", "find a skill for X", or express interest in extending capabilities.`,
    content: "# Find Skills\n\nBody paragraph.\n",
  }
  const context = makeContext({
    skills: () => [skill],
    onDialogShow: (render) => { dialogRender = render },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("find-skills"))
    await clickNode(view, "skills-panel.find-skills")
    const fromStyles = spyOn(SyntaxStyle, "fromStyles")
    const dialogView = await testRender(() => (
      <box width="100%" height={20}>{dialogRender()}</box>
    ), { width: 110, height: 24 })
    try {
      expect((fromStyles.mock.calls.at(-1) as unknown[])?.[1]).toBe((context.renderer as { nativeScene?: unknown }).nativeScene)
      await waitForMarkdown(dialogView)
      await dialogView.waitForFrame((frame) => frame.includes("Find Skills"))
      const frame = dialogView.captureCharFrame()
      expect(frame.split("\n")[0].trim()).toBe("id: find-skills")
      expect(frame.split("\n")[1].trim()).toBe(previewStatsLabel(195, skill))
      expect(frame.split("\n")[2].trim()).toBe("path: -")
      expect(frame).toContain("Helps users discover and install agent skills")
      expect(frame).toContain("Find Skills")
      expect(frame).toContain("Body paragraph.")
      expect(frame).not.toContain("# find-skills") // no injected title
    } finally {
      fromStyles.mockRestore()
      dialogView.renderer.destroy()
    }
  }, { width: 110, height: 24 })
})

test("preview dialog closes through its own modal escape binding", async () => {
  // Regression (issue #3): the host's default modal escape can stay unreachable
  // for a dialog shown synchronously from a mouseup handler, so the preview must
  // bring its own binding — the pattern SkillsDialog already uses.
  let dialogRender!: () => any
  const layers: (() => any)[] = []
  let clears = 0
  let clearedSelection = 0
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "alpha", description: "", content: "Body.\n" }],
    onDialogShow: (render) => { dialogRender = render },
    onDialogClear: () => { clears++ },
    clearSelection: () => { clearedSelection++ },
    keymap: { layer: (factory: () => any) => { layers.push(factory) } },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("alpha"))
    await clickNode(view, "skills-panel.alpha")
    const dialogView = await testRender(() => (
      <box width="100%" height={20}>{dialogRender()}</box>
    ), { width: 110, height: 24 })
    try {
      await waitForMarkdown(dialogView)
      const escape = layers.map((layer) => layer().commands ?? [])
        .flat()
        .find((command) => command.bind === "escape")
      expect(escape).toBeDefined()
      const selectionsBefore = clearedSelection
      escape!.run()
      expect(clears).toBe(1)
      expect(clearedSelection).toBe(selectionsBefore + 1)
    } finally {
      dialogView.renderer.destroy()
    }
  }, { width: 110, height: 24 })
})

for (const initialMode of ["light", "dark"] as const) {
  test(`sidebar and preview colors follow ${initialMode} mode, including native text selections and live theme changes`, async () => {
    let dialogRender!: () => any
    const [mode, setMode] = createSignal<"light" | "dark">(initialMode)
    const palettes = {
      light: { text: "#24292f", background: "#f6f8fa", muted: "#57606a", link: "#0969da", code: "#8250df" },
      dark: { text: "#c9d1d9", background: "#161b22", muted: "#8b949e", link: "#58a6ff", code: "#d2a8ff" },
    }
    const palette = () => palettes[mode()]
    const skill = {
      id: "alpha", name: "alpha", description: "",
      content: "Paragraph with `inline` and [link](https://example.com).\n\n# Heading\n\n> Quote\n\n- Item\n\n```text\nCode block\n```\n\n| Name | Value |\n| ---- | ----- |\n| Cell | `CellCode` |\n",
    }
    const context = makeContext({ skills: () => [skill], onDialogShow: (render) => { dialogRender = render } })
    Object.defineProperty(context, "themeMode", { get: mode })
    const theme = context.theme
    Object.defineProperty(context, "theme", { get: () => ({
      ...theme,
      text: { ...theme.text, base: RGBA.fromHex(palette().text), muted: RGBA.fromHex(palette().muted) },
      markdown: {
        ...theme.markdown,
        text: RGBA.fromHex(palette().text), heading: RGBA.fromHex(palette().text),
        strong: RGBA.fromHex(palette().text), emphasis: RGBA.fromHex(palette().text),
        listItem: RGBA.fromHex(palette().text), blockQuote: RGBA.fromHex(palette().text),
        code: RGBA.fromHex(palette().code), link: RGBA.fromHex(palette().link), linkText: RGBA.fromHex(palette().link),
      },
      // The dialog surface differs from the base background on purpose.
      surface: () => ({ ...theme, background: { ...theme.background, base: RGBA.fromHex(palette().background) } }),
    }) })
    await withPanel(context, async (view) => {
      await view.waitForFrame((frame) => frame.includes("alpha"))
      const sidebarSpans = view.captureSpans().lines.flatMap((line) => line.spans)
      for (const text of ["▼", "alpha", "•"]) {
        expect(sidebarSpans.find((span) => span.text.includes(text))!.fg.equals(RGBA.fromHex(initialMode === "light" ? "#000000" : "#ffffff"))).toBe(true)
      }
      await clickNode(view, "skills-panel.alpha")
      const dialogView = await testRender(() => dialogRender(), { width: 110, height: 40 })
      const nodes: (TextBufferRenderable | TextTableRenderable)[] = []
      const visit = (node: Renderable) => {
        if (node instanceof TextBufferRenderable || node instanceof TextTableRenderable) nodes.push(node)
        for (const child of node.getChildren()) visit(child)
      }
      try {
        for (const nextMode of [initialMode, initialMode === "light" ? "dark" : "light", initialMode] as const) {
          setMode(nextMode)
          // Markdown propagates styles on the next frame; existing highlighters must stay valid meanwhile.
          for (const node of nodes) {
            if (node instanceof CodeRenderable) expect(() => node.syntaxStyle.getStyle("default")).not.toThrow()
          }
          await waitForMarkdown(dialogView)
          await dialogView.flush()
          const samples = ["id: alpha", "stats:", "path:", "provided by plugin", "Paragraph", "inline", "link", "Heading", "Quote", "Item", "Code block", "Cell", "CellCode"]
          const foreground = (text: string) => /id:|stats:|path:|provided by plugin/.test(text) ? palette().muted
            : text === "inline" || text === "CellCode" ? palette().code : text === "link" ? palette().link : palette().text
          const spans = () => dialogView.captureSpans().lines.flatMap((line) => line.spans)
          for (const text of samples) {
            const span = spans().find((span) => span.text.includes(text))!
            expect({ text, mode: nextMode, fg: span.fg.toInts(), bg: span.bg.toInts() }).toEqual({
              text, mode: nextMode, fg: RGBA.fromHex(foreground(text)).toInts(), bg: RGBA.fromHex(palette().background).toInts(),
            })
          }
          nodes.length = 0
          visit(dialogView.renderer.root)
          const first = nodes[0]
          const last = nodes.at(-1)!
          // Exercise native selection painting directly; mouse selection is disabled in testRender.
          const selection = new Selection(first, { x: first.x, y: first.y }, { x: last.x + last.width - 1, y: last.y + last.height - 1 })
          const frame = dialogView.captureCharFrame()
          for (const node of nodes) node.onSelectionChanged(selection)
          await dialogView.flush()
          expect(dialogView.captureCharFrame()).toBe(frame)
          for (const text of samples) {
            const span = spans().find((span) => span.text.includes(text))!
            expect({ text, mode: nextMode, fg: span.fg.toInts(), bg: span.bg.toInts() }).toEqual({
              text, mode: nextMode, fg: RGBA.fromHex(palette().background).toInts(), bg: RGBA.fromHex(foreground(text)).toInts(),
            })
          }
          const copied = nodes.map((node) => node.getSelectedText()).join("\n")
          for (const text of samples) expect(copied).toContain(text)
          for (const node of nodes) node.onSelectionChanged(null)
        }
      } finally {
        dialogView.renderer.destroy()
      }
    }, { width: 110, height: 40 })
  })
}

test("overview plugin data is italic and separated from the raw SKILL.md without title or frontmatter rules", async () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-tui-test-"))
  const skillPath = join(dir, "SKILL.md")
  writeFileSync(
    skillPath,
    `---\nname: find-skills\ndescription: Helps users discover and install agent skills.\n---\n\n# Find Skills\n\nBody paragraph.\n`,
  )
  let dialogRender!: () => any
  const skill = {
    id: "find-skills",
    name: "find-skills",
    description: "Helps users discover and install agent skills.",
    path: skillPath,
    content: "# Find Skills\n\nBody paragraph.\n",
  }
  const context = makeContext({
    skills: () => [skill],
    onDialogShow: (render) => { dialogRender = render },
  })
  const purple = RGBA.fromHex("#bc8cff")
  const cyan = RGBA.fromHex("#39c5cf")
  const [color, setColor] = createSignal(purple)
  const [mutedColor, setMutedColor] = createSignal(RGBA.fromHex("#8b949e"))
  const theme = context.theme
  Object.defineProperty(context, "theme", { get: () => ({
    ...theme,
    categorical: [{ 200: color() }],
    text: { ...theme.text, base: RGBA.fromHex("#c9d1d9"), muted: mutedColor() },
  }) })
  try {
    await withPanel(context, async (view) => {
      await view.waitForFrame((frame) => frame.includes("find-skills"))
      await clickNode(view, "skills-panel.find-skills")
      const dialogView = await testRender(() => (
        <box width="100%" height={20}>{dialogRender()}</box>
      ), { width: 110, height: 24 })
      const recorder = new TestRecorder(dialogView.renderer)
      recorder.rec()
      try {
        await waitForMarkdown(dialogView)
        await dialogView.waitForFrame((frame) => frame.includes("Find Skills"))
        const frame = dialogView.captureCharFrame()
        const rows = frame.split("\n").map((line) => line.trim())
        expect(rows[0]).toBe("id: find-skills")
        expect(rows[1]).toBe(previewStatsLabel(110, skill))
        expect(rows[2]).toBe(`path: ${skillPath}`)
        expect(rows[3]).toMatch(/^-+ provided by plugin -{7}$/)
        expect(rows[4]).toBe("")
        expect(rows[5]).toBe("name: find-skills")
        const headerSpans = () => dialogView.captureSpans().lines.slice(0, 4).flatMap((line) => line.spans)
          .filter((span) => /id:|stats:|path:|provided by plugin/.test(span.text))
        const headerColors = () => headerSpans().map((span) => span.fg.equals(mutedColor()))
        expect(headerColors()).toEqual([true, true, true, true])
        expect(headerSpans().map((span) => (span.attributes & TextAttributes.ITALIC) !== 0)).toEqual([true, true, true, true])
        const bodySpans = dialogView.captureSpans().lines.slice(5).flatMap((line) => line.spans)
          .filter((span) => /name: find-skills|Body paragraph\./.test(span.text))
        expect(bodySpans.map((span) => (span.attributes & TextAttributes.ITALIC) !== 0)).toEqual([false, false])
        setColor(cyan)
        await dialogView.flush()
        expect(headerColors()).toEqual([true, true, true, true])
        setMutedColor(RGBA.fromHex("#6f767e"))
        await dialogView.flush()
        expect(headerColors()).toEqual([true, true, true, true])
        // The raw file renders verbatim: frontmatter labels visible, no
        // injected title, and the `---` fences never become a rule line.
        expect(frame).toContain("name: find-skills")
        expect(frame).toContain("description: Helps users discover and install agent skills.")
        expect(frame).toContain("Find Skills")
        expect(frame).toContain("Body paragraph.")
        expect(frame).not.toContain("─")
        expect(rows.filter((line) => /^-+$/.test(line))).toEqual([])
        await dialogView.flush()
        expect(recorder.recordedFrames.length).toBeGreaterThan(0)
        expect(recorder.recordedFrames.some(({ frame }) => /[█▀▄]/.test(frame))).toBe(false)
        const scrollbox = dialogView.renderer.root.getChildren()[0].getChildren()[0].getChildren()[0] as ScrollBoxRenderable
        expect(scrollbox.verticalScrollBar.visible).toBe(false)
        // A smaller terminal needs scrolling; initializing visibility must not disable it.
        dialogView.resize(110, 10)
        await dialogView.flush()
        expect(scrollbox.verticalScrollBar.visible).toBe(true)
        await dialogView.mockMouse.scroll(4, 2, "down")
        expect(scrollbox.scrollTop).toBeGreaterThan(0)
        dialogView.resize(110, 24)
        await dialogView.flush()
        expect(scrollbox.verticalScrollBar.visible).toBe(false)
      } finally {
        recorder.stop()
        dialogView.renderer.destroy()
      }
    }, { width: 110, height: 24 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test.each([
  "/builtin/opencode.md",
  "/builtin/report.md",
  "",
  String.raw`C:\Users\Example\.cache\opencode\npm\@dietrichgebert\ponytail@latest\1700000000000\node_modules\@dietrichgebert\ponytail\skills\ponytail\SKILL.md`,
  "/srv/.claude/skills/opencode/SKILL.md",
])("preview shows the API's registered path verbatim or wraps it: %s", async (path) => {
  let dialogRender!: () => any
  const skill = { id: "opencode", name: "opencode", description: "", path, content: "name: opencode\n\nBody paragraph." }
  const context = makeContext({
    // The API's path is shown verbatim, including virtual /builtin/* paths.
    skills: () => [skill],
    onDialogShow: (render) => { dialogRender = render },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("opencode"))
    await clickNode(view, "skills-panel.opencode")
    const dialogView = await testRender(() => dialogRender(), { width: 80, height: 24 })
    try {
      await waitForMarkdown(dialogView)
      await dialogView.waitForFrame((frame) => frame.includes("Body paragraph."))
      const rows = dialogView.captureCharFrame().split("\n").map((line) => line.trim())
      const nameRow = rows.indexOf("name: opencode")
      const pathRow = rows.findIndex((line) => line.startsWith("path:"))
      const separatorRow = rows.findIndex((line) => line.includes("provided by plugin"))
      expect(rows[0]).toBe("id: opencode")
      expect(rows.slice(1, pathRow).join("").replace(/\s/g, "")).toBe(previewStatsLabel(31, skill).replace(/\s/g, ""))
      expect(rows.slice(pathRow, separatorRow).join("")).toBe(`path: ${path || "-"}`)
      expect(separatorRow).toBe(nameRow - 2)
      expect(rows[nameRow - 1]).toBe("")
      expect(nameRow).toBeGreaterThanOrEqual(5)
      expect(rows).toContain("Body paragraph.")
    } finally { dialogView.renderer.destroy() }
  }, { width: 50, height: 24 })
})


test("a stale discovery cannot replace the latest location's skills", async () => {
  const first = Promise.withResolvers<void>()
  const second = Promise.withResolvers<void>()
  const events = new Map<string, (event: any) => void>()
  let calls = 0
  const [location, setLocation] = createSignal({ directory: process.cwd() })
  const context = makeContext({
    session: () => ({ agent: "build", location: location() }),
    skillSync: () => (++calls === 1 ? first.promise : second.promise),
    skills: (location) => {
      const id = location.directory === "new" ? "beta" : "alpha"
      return [{ id, name: id, description: "Skill", content: "" }]
    },
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  await withPanel(context, async (view) => {
    Object.assign(context, { location: { directory: "new" } })
    setLocation({ directory: "new" })
    events.get("project.updated")!({ data: {} })
    second.resolve()
    await Bun.sleep(0)
    await view.waitForFrame((frame) => frame.includes("beta"))
    first.resolve()
    await Bun.sleep(0)
    await view.flush()
    expect(view.captureCharFrame()).toContain("beta")
    expect(view.captureCharFrame()).not.toContain("alpha")
    expect(calls).toBe(2)
  })
})

test("inactive-location discovery errors do not notify after a newer location succeeds", async () => {
  const pending = Promise.withResolvers<void>()
  const toasts: unknown[] = []
  let refresh!: () => void
  let calls = 0
  const cleanup = plugin.setup!(makeContext({
    skillSync: () => ++calls === 1 ? pending.promise : Promise.resolve(),
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }],
    toastShow: (options) => toasts.push(options),
    on: (name, callback) => {
      if (name === "skill.updated") refresh = () => callback({ location: { directory: "new" }, data: {} })
      return () => {}
    },
  })) as () => void
  try {
    refresh()
    await Bun.sleep(0)
    pending.reject(new Error("stale failure"))
    await Bun.sleep(0)
    expect(toasts).toEqual([])
  } finally { cleanup() }
})

test("successful initial discovery does not schedule another refresh", async () => {
  let calls = 0
  const cleanup = plugin.setup!(makeContext({
    skillSync: async () => { calls++ },
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }],
  })) as () => void
  try {
    await Bun.sleep(300)
    expect(calls).toBe(1)
  } finally { cleanup() }
})

test("empty initial discovery gets one delayed retry", async () => {
  let calls = 0
  const cleanup = plugin.setup!(makeContext({
    skillSync: async () => { calls++ },
    skills: () => calls === 1 ? [] : [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }],
  })) as () => void
  try {
    await Bun.sleep(300)
    expect(calls).toBe(2)
    await Bun.sleep(300)
    expect(calls).toBe(2)
  } finally { cleanup() }
})

test("deleting a session invalidates its pending history and live scans", async () => {
  const pending = Promise.withResolvers<any>()
  const events = new Map<string, (event: any) => void>()
  const [revision, setRevision] = createSignal(0)
  let historyCalls = 0
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }],
    messages: () => { revision(); return [{ type: "skill", skill: "alpha", name: "alpha" }] },
    messageList: () => { historyCalls++; return pending.promise },
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    events.get("session.deleted")!({ data: { sessionID: "session-1" } })
    pending.resolve({ data: [{ type: "skill", skill: "alpha", name: "alpha" }], cursor: { next: "older" } })
    await Bun.sleep(0)
    setRevision(1)
    await waitUntil(view, () => view.captureCharFrame().includes("alpha") && rowIsIdle(view, "skills-panel.alpha"))
    expect(historyCalls).toBe(1)
  })
})

test("cleanup discards pending discovery and history without toasts or more pages", async () => {
  const discovery = Promise.withResolvers<void>()
  const history = Promise.withResolvers<any>()
  const toasts: unknown[] = []
  let render!: (input: { sessionID: string }) => any
  let historyCalls = 0
  const cleanup = plugin.setup!(makeContext({
    skillSync: () => discovery.promise,
    messageList: () => { historyCalls++; return history.promise },
    toastShow: (options) => toasts.push(options),
    slot: (claim) => { render = claim.render; return () => {} },
  })) as () => void
  const view = await testRender(() => <box>{render({ sessionID: "session-1" })}</box>, { width: 60, height: 12 })
  try {
    cleanup()
    discovery.reject(new Error("offline"))
    history.resolve({ data: [{ type: "skill", skill: "alpha", name: "alpha" }], cursor: { next: "older" } })
    await Bun.sleep(0)
    expect(toasts).toEqual([])
    expect(historyCalls).toBe(1)
  } finally { view.renderer.destroy() }
})


test("a slow initial discovery is not raced by the startup retry timer", async () => {
  const pending = Promise.withResolvers<void>()
  let calls = 0
  const cleanup = plugin.setup!(makeContext({
    skillSync: () => { calls++; return pending.promise },
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }],
  })) as () => void
  try {
    await Bun.sleep(300)
    expect(calls).toBe(1)
    pending.resolve()
    await Bun.sleep(300)
    expect(calls).toBe(1)
  } finally { cleanup() }
})

test("a host refresh supersedes the pending empty-startup retry", async () => {
  let calls = 0
  let refresh!: () => void
  const cleanup = plugin.setup!(makeContext({
    skillSync: async () => { calls++ },
    skills: () => calls === 1 ? [] : [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }],
    on: (name, callback) => {
      if (name === "skill.updated") refresh = () => callback({ data: {} })
      return () => {}
    },
  })) as () => void
  try {
    await Bun.sleep(0)
    refresh()
    await Bun.sleep(300)
    expect(calls).toBe(2)
  } finally { cleanup() }
})

test.each(["session", "skills", "agents"])("empty panel waits for the %s cache instead of claiming no registered skills", async (dependency) => {
  const pending = Promise.withResolvers<void>()
  const [ready, setReady] = createSignal(false)
  const context = makeContext({
    skills: () => [],
    skillSync: () => dependency === "skills" ? pending.promise : Promise.resolve(),
    agentSync: () => dependency === "agents" ? pending.promise : Promise.resolve(),
    agents: () => dependency === "agents" && !ready() ? undefined : [{ id: "build", permissions: [] }],
    session: () => dependency === "session" && !ready() ? undefined : { agent: "build", location: context.location },
  })
  await withPanel(context, async (view) => {
    try {
      await view.flush()
      expect(view.captureCharFrame()).toContain("Loading skills…")
      expect(view.captureCharFrame()).not.toContain("No skills registered")
      setReady(true)
      pending.resolve()
      await view.waitForFrame((frame) => frame.includes("No skills registered"))
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      expect(view.captureCharFrame()).not.toContain(" est.")
    } finally { pending.resolve() }
  })
})

test("a registered catalog hidden entirely by metadata is not reported as unregistered", async () => {
  const context = makeContext({
    skills: () => [
      { id: "missing-description", name: "Missing description" },
      { id: "manual", name: "Manual", description: "Manual only", autoinvoke: false },
    ],
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("No model-visible skills"))
    expect(view.captureCharFrame()).not.toContain("No skills registered")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
  })
})

test.each(["skill", "agent"])("failed %s reads stay explicit after the toast disappears and clear on recovery", async (catalog) => {
  const pending = Promise.withResolvers<void>()
  const agents = [{ id: "build", permissions: [] }]
  const toasts: any[] = []
  const events = new Map<string, (event: any) => void>()
  let recovering = false
  const context = makeContext({
    skillSync: () => catalog === "skill" && !recovering ? pending.promise : Promise.resolve(),
    agentSync: () => catalog === "agent" && !recovering ? pending.promise : Promise.resolve(),
    agents: () => catalog === "agent" && !recovering ? undefined : agents,
    toastShow: (toast) => toasts.push(toast),
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  await withPanel(context, async (view) => {
    try {
      pending.reject(new Error("offline"))
      await view.waitForFrame((frame) => frame.includes("Failed to load skills"))
      expect(toasts).toEqual([{ variant: "error", title: "Skills", message: "Failed to load skills: offline", duration: 5000 }])
      // A toast's lifetime does not own the persistent empty-panel status.
      toasts.length = 0
      await view.flush()
      expect(view.captureCharFrame()).toContain("Failed to load skills")
      recovering = true
      events.get("skill.updated")!({ location: context.location, data: {} })
      await view.waitForFrame((frame) => frame.includes("No skills registered"))
      expect(view.captureCharFrame()).not.toContain("Failed to load skills")
    } finally { pending.resolve() }
  })
})

test("failed initial discovery gets only one delayed retry", async () => {
  let calls = 0
  const toasts: unknown[] = []
  const cleanup = plugin.setup!(makeContext({
    skillSync: async () => { if (++calls === 1) throw new Error("offline") },
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha" }],
    toastShow: (toast) => toasts.push(toast),
  })) as () => void
  try {
    await Bun.sleep(300)
    expect(calls).toBe(2)
    expect(toasts.length).toBe(1)
    await Bun.sleep(300)
    expect(calls).toBe(2)
  } finally { cleanup() }
})

test("discovery status stays isolated across workspace IDs and late inactive failures", async () => {
  const pending = Promise.withResolvers<void>()
  const toasts: unknown[] = []
  const [workspaceID, setWorkspaceID] = createSignal("workspace-a")
  const context = makeContext({
    session: () => ({ agent: "build", location: { directory: process.cwd(), workspaceID: workspaceID() } }),
    skillSync: (location) => location.workspaceID === "workspace-a" ? pending.promise : Promise.resolve(),
    toastShow: (toast) => toasts.push(toast),
  })
  Object.assign(context, { location: { directory: process.cwd(), workspaceID: "workspace-a" } })
  await withPanel(context, async (view) => {
    try {
      await view.flush()
      expect(view.captureCharFrame()).toContain("Loading skills…")
      setWorkspaceID("workspace-b")
      await view.waitForFrame((frame) => frame.includes("No skills registered"))
      pending.reject(new Error("workspace A offline"))
      await Bun.sleep(0)
      await view.flush()
      expect(view.captureCharFrame()).toContain("No skills registered")
      expect(toasts).toEqual([])
      setWorkspaceID("workspace-a")
      await view.waitForFrame((frame) => frame.includes("Failed to load skills"))
      setWorkspaceID("workspace-b")
      await view.waitForFrame((frame) => frame.includes("No skills registered"))
      expect(view.captureCharFrame()).not.toContain("Failed to load skills")
    } finally { pending.resolve() }
  })
})

test("host cache failures keep visible rows, reject stale errors and recover to an empty catalog", async () => {
  const requests = Array.from({ length: 4 }, () => Promise.withResolvers<any>())
  const toasts: unknown[] = []
  const events = new Map<string, (event: any) => void>()
  let calls = 0
  let disposeData!: () => void
  const context = makeContext({
    toastShow: (toast) => toasts.push(toast),
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  const data = createRoot((dispose) => {
    disposeData = dispose
    return createData({
      api: () => ({
        skill: { list: () => requests[calls++].promise },
        agent: { list: async () => ({ location: context.location, data: [{ id: "build", permissions: [] }] }) },
      }) as any,
      directory: process.cwd(),
      event: { on: () => () => {}, listen: () => () => {} },
    })
  })
  Object.assign(context.data.location, { skill: data.location.skill, agent: data.location.agent })
  const refresh = () => {
    data.location.skill.invalidate(context.location)
    events.get("skill.updated")!({ location: context.location, data: {} })
  }
  try {
    await withPanel(context, async (view) => {
      try {
        await view.flush()
        expect(view.captureCharFrame()).toContain("Loading skills…")
        refresh()
        // The host serializes an invalidated read behind its previous request.
        requests[0].reject(new Error("stale failure"))
        await Bun.sleep(0)
        await view.flush()
        expect(toasts).toEqual([])
        expect(view.captureCharFrame()).toContain("Loading skills…")
        requests[1].resolve({ location: context.location, data: [{ id: "alpha", name: "alpha", description: "Alpha" }] })
        await view.waitForFrame((frame) => frame.includes("alpha"))
        refresh()
        await view.flush()
        expect(view.captureCharFrame()).toContain("alpha")
        requests[2].reject(new Error("refresh failed"))
        await Bun.sleep(0)
        await view.flush()
        expect(toasts.length).toBe(1)
        expect(view.captureCharFrame()).toContain("alpha")
        expect(view.captureCharFrame()).not.toContain("Failed to load skills")
        // Host-owned cache recovery need not emit another plugin refresh.
        data.location.skill.invalidate(context.location)
        const recovery = data.location.skill.sync(context.location)
        requests[3].resolve({ location: context.location, data: [] })
        await recovery
        await view.waitForFrame((frame) => frame.includes("No skills registered"))
        expect(view.captureCharFrame()).not.toContain("Failed to load skills")
        expect(calls).toBe(4)
      } finally {
        for (const request of requests) request.resolve({ location: context.location, data: [] })
      }
    })
  } finally { disposeData() }
})

test("historical loads restore once per session and stay isolated on revisit", async () => {
  const [sessionID, setSessionID] = createSignal("session-1")
  const calls: string[] = []
  let render!: (input: { sessionID: string }) => any
  const cleanup = plugin.setup!(makeContext({
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }, { id: "beta", name: "beta", description: "Beta", content: "" }],
    messageList: async (input) => {
      calls.push(input.sessionID)
      return {
        data: [{ type: "skill", skill: input.sessionID === "session-1" ? "beta" : "alpha", name: input.sessionID === "session-1" ? "beta" : "alpha" }],
        cursor: {},
      }
    },
    slot: (claim) => { render = claim.render; return () => {} },
  })) as () => void
  const view = await testRender(() => (
    <box>{createComponent(render, { get sessionID() { return sessionID() } })}</box>
  ), { width: 60, height: 12 })
  try {
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.indexOf("beta") < frame.indexOf("alpha"))
    setSessionID("session-2")
    await Bun.sleep(0)
    await view.waitForFrame((frame) => frame.includes("beta") && frame.indexOf("alpha") < frame.indexOf("beta"))
    setSessionID("session-1")
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.indexOf("beta") < frame.indexOf("alpha"))
    await waitUntil(view, () => rowDotState(view, "skills-panel.beta") === "used" && rowIsIdle(view, "skills-panel.alpha"))
    expect(calls).toEqual(["session-1", "session-2"])
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test.each(["manual", "auto"])("successful %s compaction removes loaded-only hidden rows until a new load", async (reason) => {
  const events = new Map<string, (event: any) => void>()
  const old = [
    { id: "msg_alpha", type: "user", skills: [{ id: "alpha", name: "alpha" }] },
    { id: "msg_beta", type: "skill", skill: "beta", name: "beta" },
  ]
  const [messages, setMessages] = createSignal<any[]>(old)
  const skills = [{ id: "alpha", name: "alpha", description: "Alpha" }, { id: "beta", name: "beta", description: "Beta", autoinvoke: false }]
  const context = makeContext({
    skills: () => skills,
    messages,
    messageList: async () => ({ data: [...messages()].reverse(), cursor: {} }),
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  const purple = RGBA.fromHex("#bc8cff")
  Object.assign(context.theme.background.action.primary, { focused: purple })
  context.theme.text.muted = RGBA.fromHex("#8b949e")
  await withPanel(context, async (view) => {
    const foreground = (name: string) => view.captureSpans().lines.flatMap((line) => line.spans)
      .find((span) => span.text.includes(name))!.fg
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.alpha") && rowIsLoaded(view, "skills-panel.beta"))
    expect(foreground("alpha").equals(white)).toBe(true)
    expect(foreground("beta").equals(white)).toBe(true)
    const compaction = { id: "msg_compact", type: "compaction", reason, summary: "alpha and beta were loaded", recent: '<skill_content name="beta">' }
    for (const status of ["running", "failed"]) {
      setMessages([...old, { ...compaction, status }])
      await view.flush()
      expect(rowIsLoaded(view, "skills-panel.alpha")).toBe(true)
      expect(rowIsLoaded(view, "skills-panel.beta")).toBe(true)
      expect(foreground("beta").equals(white)).toBe(true)
    }
    setMessages([...old, { ...compaction, status: "completed" }])
    events.get("session.compaction.ended")!({ data: { sessionID: "session-1", reason } })
    await waitUntil(view, () => view.renderer.root.findDescendantById("skills-panel.beta") === undefined)
    expect(foreground("alpha").equals(white)).toBe(true)
    expect(view.captureCharFrame()).not.toContain("beta")
    // A cache rescan and a preview must not revive the old loads.
    setMessages([...messages(), { id: "msg_plain", type: "user", text: "continue" }])
    await view.flush()
    await clickNode(view, "skills-panel.alpha")
    expect(view.renderer.root.findDescendantById("skills-panel.beta")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain("beta")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(view.captureCharFrame()).not.toContain("alpha")
    await clickNode(view, "mcp-skill-bar.toggle")
    await waitUntil(view, () => view.captureCharFrame().includes("▼") && view.captureCharFrame().includes("alpha"))
    setMessages([...messages(), {
      id: "msg_reload", type: "assistant", content: [{
        type: "tool", name: "skill", state: {
          status: "completed", input: { id: "beta" },
          content: [{ type: "text", text: '<skill_content name="beta">\n# Beta' }],
        },
      }],
    }])
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.beta")
      && view.captureCharFrame().indexOf("beta") < view.captureCharFrame().indexOf("alpha"))
    await view.flush()
    expect(foreground("alpha").equals(white)).toBe(true)
    expect(foreground("beta").equals(white)).toBe(true)
    expect(view.captureCharFrame().indexOf("beta")).toBeLessThan(view.captureCharFrame().indexOf("alpha"))
  })
  expect(events.size).toBe(0)
})

test("host event projection changes the same compaction message in place and clears only successful loads", async () => {
  let project!: (event: any) => void
  let disposeData!: () => void
  let history = () => [{ id: "msg_alpha", type: "skill", skill: "alpha", name: "alpha", text: "# Alpha", time: { created: 1 } }]
  const events = new Map<string, (event: any) => void>()
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha" }],
    messageList: async () => ({ data: [...history()].reverse(), cursor: {} }),
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  const data = createRoot((dispose) => {
    disposeData = dispose
    return createData({
      api: () => context.client,
      directory: process.cwd(),
      event: {
        on: () => () => {},
        listen: (callback) => { project = (event) => callback({ name: event.type, details: event }); return () => {} },
      },
    })
  })
  await data.session.message.sync("session-1")
  history = () => data.session.message.list("session-1") as any
  Object.assign(context.data.session, { message: data.session.message })
  const emit = (type: string, id: string, extra: object = {}) => {
    const event = { type, id, created: 2, data: { sessionID: "session-1", reason: "auto", ...extra } }
    project(event)
    events.get(type)?.(event)
  }
  try {
    await withPanel(context, async (view) => {
      await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
      emit("session.compaction.started", "evt_failed", { recent: "" })
      await view.flush()
      expect(rowDotState(view, "skills-panel.alpha")).toBe("used")
      emit("session.compaction.failed", "evt_failure", { error: { type: "compaction.interrupted", message: "Cancelled" } })
      await view.flush()
      expect(rowDotState(view, "skills-panel.alpha")).toBe("used")
      emit("session.compaction.started", "evt_success", { recent: "" })
      await view.flush()
      const running = data.session.message.get("session-1", "msg_success")
      expect(running?.type).toBe("compaction")
      emit("session.compaction.ended", "evt_end", { text: "alpha was loaded", recent: '<skill_content name="alpha">' })
      await waitUntil(view, () => rowIsIdle(view, "skills-panel.alpha"))
      expect(data.session.message.get("session-1", "msg_success")).toBe(running)
      expect((running as any).status).toBe("completed")
      expect(data.session.message.list("session-1").length).toBe(3)
    })
  } finally { disposeData() }
})

test("direct activation refreshes the real host message cache without bypassing successful-compaction boundaries", async () => {
  let project!: (event: any) => void
  let disposeData!: () => void
  let history: any[] = []
  const events = new Map<string, (event: any) => void>()
  const context = makeContext({
    settings: { scope: "loaded" },
    skills: () => [{ id: "manual", name: "Manual", description: "Manual", autoinvoke: false }],
    messageList: async () => ({ data: [...history].reverse(), cursor: {} }),
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  const data = createRoot((dispose) => {
    disposeData = dispose
    return createData({
      api: () => context.client,
      directory: process.cwd(),
      event: {
        on: () => () => {},
        listen: (callback) => { project = (event) => callback({ name: event.type, details: event }); return () => {} },
      },
    })
  })
  await data.session.message.sync("session-1")
  Object.assign(context.data.session, { message: data.session.message })
  const activation = { type: "session.skill.activated", id: "evt_manual", created: 2, data: { sessionID: "session-1", id: "manual", name: "Manual", text: "Manual body" } }
  try {
    await withPanel(context, async (view) => {
      await view.waitForFrame((frame) => frame.includes("No skills loaded"))
      history = [{ id: "msg_manual", type: "skill", skill: "manual", name: "Manual", text: "Manual body", time: { created: 2 } }]
      project(activation)
      // The host omits this event; the plugin must refresh the authoritative messages.
      expect(data.session.message.list("session-1")).toEqual([])
      events.get(activation.type)!(activation)
      await waitUntil(view, () => rowDotState(view, "skills-panel.manual") === "used")
      history.push({ id: "msg_compacted", type: "compaction", status: "completed", text: "Manual mentioned in summary", recent: "", time: { created: 3, completed: 4 } })
      // Even a late direct-activation notification cannot resurrect a pre-compaction load.
      events.get(activation.type)!(activation)
      await view.waitForFrame((frame) => frame.includes("No skills loaded") && !frame.includes("Manual"))
      history.push({ id: "msg_reloaded", type: "skill", skill: "manual", name: "Manual", text: "Manual body", time: { created: 5 } })
      events.get(activation.type)!({ ...activation, id: "evt_reloaded", created: 5 })
      await waitUntil(view, () => rowDotState(view, "skills-panel.manual") === "used")
    })
    expect(events.size).toBe(0)
  } finally { disposeData() }
})

test("restart backfill restores only current-stage hidden rows and keeps sessions isolated", async () => {
  // A new plugin setup on each run models a restart, not retained plugin state.
  for (let restart = 0; restart < 2; restart++) {
    let render!: (input: { sessionID: string }) => any
    const [sessionID, setSessionID] = createSignal("session-a")
    const calls: string[] = []
    const histories: Record<string, any[]> = {
      "session-a": [
        { type: "skill", skill: "beta" },
        { id: "msg_latest", type: "compaction", status: "completed", summary: "alpha was loaded" },
        { type: "skill", skill: "alpha" },
        { id: "msg_old", type: "compaction", status: "completed" },
      ],
      "session-b": [{ type: "user", skills: [{ id: "alpha", name: "alpha" }] }],
    }
    const cleanup = plugin.setup!(makeContext({
      skills: () => [{ id: "alpha", name: "alpha", description: "Alpha" }, { id: "beta", name: "beta", description: "Beta", autoinvoke: false }],
      messageList: async (input) => { calls.push(input.sessionID); return { data: histories[input.sessionID], cursor: {} } },
      slot: (claim) => { render = claim.render; return () => {} },
    })) as () => void
    const view = await testRender(() => createComponent(render, {
      get sessionID() { return sessionID() },
    }), { width: 60, height: 12 })
    try {
      await waitUntil(view, () => rowDotState(view, "skills-panel.beta") === "used" && rowIsIdle(view, "skills-panel.alpha"))
      expect(view.captureCharFrame().indexOf("beta")).toBeLessThan(view.captureCharFrame().indexOf("alpha"))
      setSessionID("session-b")
      await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used" && !view.captureCharFrame().includes("beta"))
      expect(view.captureCharFrame()).not.toContain("beta")
      setSessionID("session-a")
      await waitUntil(view, () => rowDotState(view, "skills-panel.beta") === "used" && rowIsIdle(view, "skills-panel.alpha"))
      expect(calls).toEqual(["session-a", "session-b"])
    } finally {
      cleanup()
      view.renderer.destroy()
    }
  }
})

test("compaction invalidates a slow old-stage backfill but keeps a new load arriving during its replacement", async () => {
  const oldRead = Promise.withResolvers<any>()
  const newRead = Promise.withResolvers<any>()
  const events = new Map<string, (event: any) => void>()
  const [messages, setMessages] = createSignal<any[]>([{ id: "msg_old", type: "skill", skill: "alpha" }])
  let calls = 0
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", autoinvoke: false }, { id: "beta", name: "beta", description: "Beta", autoinvoke: false }],
    messages,
    messageList: () => (++calls === 1 ? oldRead.promise : newRead.promise),
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.alpha"))
    const compaction = { id: "msg_compact", type: "compaction", status: "completed" }
    setMessages([...messages(), compaction])
    events.get("session.compaction.ended")!({ data: { sessionID: "session-1" } })
    await waitUntil(view, () => view.renderer.root.findDescendantById("skills-panel.alpha") === undefined)
    oldRead.resolve({ data: [{ type: "skill", skill: "alpha" }], cursor: { next: "stale-page" } })
    await Bun.sleep(0)
    await view.flush()
    expect(view.captureCharFrame()).not.toContain("alpha")
    setMessages([...messages(), { id: "msg_new", type: "user", skills: [{ id: "beta" }] }])
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.beta"))
    // The replacement read began before this new attachment: its commit must not lose it.
    newRead.resolve({ data: [compaction], cursor: {} })
    await Bun.sleep(0)
    await view.flush()
    expect(rowIsLoaded(view, "skills-panel.beta")).toBe(true)
    expect(view.captureCharFrame()).not.toContain("alpha")
    expect(calls).toBe(2)
  })
})

test("a successful compaction in an inactive session removes only that session's hidden rows on revisit", async () => {
  let render!: (input: { sessionID: string }) => any
  const [sessionID, setSessionID] = createSignal("session-a")
  const events = new Map<string, (event: any) => void>()
  const [compacted, setCompacted] = createSignal(false)
  const histories = (id: string) => id === "session-b" && compacted()
    ? [{ id: "msg_compact", type: "compaction", status: "completed" }]
    : [{ type: "skill", skill: "alpha" }]
  const cleanup = plugin.setup!(makeContext({
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", autoinvoke: false }],
    messages: histories,
    messageList: async (input) => ({ data: histories(input.sessionID), cursor: {} }),
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
    slot: (claim) => { render = claim.render; return () => {} },
  })) as () => void
  const view = await testRender(() => createComponent(render, {
    get sessionID() { return sessionID() },
  }), { width: 60, height: 12 })
  try {
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    setSessionID("session-b")
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    await Bun.sleep(0)
    setSessionID("session-a")
    setCompacted(true)
    events.get("session.compaction.ended")!({ data: { sessionID: "session-b" } })
    await view.flush()
    expect(rowDotState(view, "skills-panel.alpha")).toBe("used")
    setSessionID("session-b")
    await view.waitForFrame((frame) => !frame.includes("alpha"))
    expect(view.captureCharFrame()).not.toContain("alpha")
    setSessionID("session-a")
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test("late successful discovery cannot update an unloaded plugin", async () => {
  const pending = Promise.withResolvers<void>()
  let render!: (input: { sessionID: string }) => any
  const cleanup = plugin.setup!(makeContext({
    skillSync: () => pending.promise,
    skills: () => [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }],
    slot: (claim) => { render = claim.render; return () => {} },
  })) as () => void
  const view = await testRender(() => <box>{render({ sessionID: "session-1" })}</box>, { width: 60, height: 12 })
  try {
    await view.waitForFrame((frame) => frame.includes("Loading skills…"))
    cleanup()
    pending.resolve()
    await Bun.sleep(0)
    await view.flush()
    expect(view.captureCharFrame()).toContain("Loading skills…")
    expect(view.captureCharFrame()).not.toContain("alpha")
  } finally { view.renderer.destroy() }
})

test("sidebar shows skill rows with badge counts and sources but no meta row or token column", async () => {
  const renders: ((input: { sessionID: string }) => any)[] = []
  const alpha = { id: "alpha", name: "alpha", description: "Alpha does things.", content: "" }
  const beta = { id: "beta", name: "beta", description: undefined, content: "" }
  const gamma = { id: "gamma", name: "gamma", description: "Gamma.", autoinvoke: false, content: "" }
  const context = makeContext({
    skills: () => [alpha, beta, gamma],
    slot: (options) => {
      renders.push(options.render)
      return () => {}
    },
  })
  const cleanup = plugin.setup!(context) as () => void
  const view = await testRender(() => (
    <box width="100%" height={12}>
      <scrollbox>{renders[0]({ sessionID: "session-1" })}</scrollbox>
    </box>
  ), { width: 40, height: 16 })
  try {
    await view.waitForFrame((frame) => frame.includes("alpha"))
    const frame = view.captureCharFrame()
    expect(frame).toContain("MCP  0")
    expect(frame).toContain("SKILL  1")
    expect(frame).not.toContain(" est.")
    expect(frame).not.toContain("~")
    // The meta row and per-row token estimate column are removed entirely.
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.alpha.tokens")).toBeUndefined()
    const headerLine = frame.split("\n")[0]
    // The badge count is the single metric on the header row; no old parenthesis form remains.
    expect(headerLine).not.toContain("(")
    const row = nodeOf(view, "skills-panel.alpha")
    expect(row.height).toBe(1)
    expect(cell(view, "skills-panel.alpha.source")).toBe("ext")
    // Host-excluded skills do not appear in the panel or its visible count.
    expect(frame).not.toContain("beta")
    expect(frame).not.toContain("gamma")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    const collapsed = view.captureCharFrame()
    expect(collapsed).not.toContain("alpha")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(collapsed).not.toContain(" est.")
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test("expanded skill list keeps ten rows and a single-line badge header across resizes, and collapse hides the panel", async () => {
  let render!: (input: { sessionID: string }) => any
  const skills = Array.from({ length: 11 }, (_, index) => ({
    id: `skill-${index}`, name: `Skill ${index}`, description: "x".repeat(350), content: "",
  }))
  const cleanup = plugin.setup!(makeContext({
    skills: () => skills,
    messages: () => [0, 1, 2].map((index) => ({ type: "skill", skill: skills[index].id, name: skills[index].name })),
    slot: (claim) => { render = claim.render; return () => {} },
  })) as () => void
  // The host's 42 columns leave 37 for the panel after its padding and slot gutter.
  const view = await testRender(() => (
    <box width="100%" height={14} paddingLeft={2} paddingRight={2}>
      <scrollbox verticalScrollbarOptions={{ position: "absolute", right: 0, width: 1 }}>
        <box flexShrink={0} paddingRight={1}>{render({ sessionID: "session-1" })}</box>
      </scrollbox>
    </box>
  ), { width: 42, height: 16 })
  try {
    await view.waitForFrame((frame) => frame.includes("Skill 0"))
    const headerNode = nodeOf(view, "mcp-skill-bar.header")
    expect(headerNode.height).toBe(1)
    const gapNode = nodeOf(view, "mcp-skill-bar.gap")
    const firstRow = nodeOf(view, "skills-panel.skill-0")
    expect(gapNode.height).toBe(1)
    expect(gapNode.y).toBe(headerNode.y + 1)
    expect(firstRow.y).toBe(headerNode.y + 2)
    expect(view.captureCharFrame().split("\n")[headerNode.y + 1].trim()).toBe("")
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("11")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.skill-0.tokens")).toBeUndefined()
    // Three loaded skills pin first; the remaining seven visible rows are followed by "more".
    expect(view.captureCharFrame()).toContain("1 more")
    expect(view.captureCharFrame()).not.toContain("Skill 9")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(nodeOf(view, "mcp-skill-bar.header").height).toBe(1)
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.gap")).toBeUndefined()
    expect(view.captureCharFrame().split("\n").slice(nodeOf(view, "mcp-skill-bar.header").y + 1).join("").trim()).toBe("")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain("Skill 0")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("Skill 0"))
    for (const width of [30, 26, 70, 42]) {
      view.resize(width, 16)
      await view.flush()
      const header = nodeOf(view, "mcp-skill-bar.header")
      expect(header.height).toBe(1)
      const layout = computeHeaderLayout({ width: header.width, switchOn: true, mcpCount: 0, skillCount: 11 })
      expect(layout.tier).toBe(width === 70 || width === 42 ? "wide" : "minimal")
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill") === undefined).toBe(!layout.showSkillTab)
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill.count") === undefined).toBe(!layout.showCount)
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      expect(view.renderer.root.findDescendantById("skills-panel.skill-0.tokens")).toBeUndefined()
      expect(view.captureCharFrame()).not.toContain(" est.")
      expect(view.captureCharFrame()).not.toContain("~")
    }
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test("expanded bar leaves one blank row between header and first content row on both tabs, collapsed stays one row", async () => {
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [{ name: "srv", status: { status: "connected" } }],
    prefs: { activeTab: "skill", collapsed: false },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("• One"))
    const header = nodeOf(view, "mcp-skill-bar.header")
    const gap = nodeOf(view, "mcp-skill-bar.gap")
    expect(header.height).toBe(1)
    expect(gap.height).toBe(1)
    expect(gap.y).toBe(header.y + 1)
    expect(nodeOf(view, "skills-panel.one").y).toBe(header.y + 2)
    expect(view.captureCharFrame().split("\n")[header.y + 1].trim()).toBe("")

    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await view.waitForFrame((frame) => frame.includes("srv"))
    expect(nodeOf(view, "mcp-skill-bar.gap").y).toBe(header.y + 1)
    expect(nodeOf(view, "mcp-panel.srv").y).toBe(header.y + 2)

    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.gap")).toBeUndefined()
    expect(nodeOf(view, "mcp-skill-bar.header").height).toBe(1)
    expect(view.captureCharFrame().split("\n").slice(header.y + 1).join("").trim()).toBe("")
  }, { width: 60, height: 12 })
})

test.each(["model", "registered", "loaded"] as const)("%s scope controls sidebar rows and badge count without meta or token columns", async (scope) => {
  const skills = Array.from({ length: 12 }, (_, index) => ({
    id: `skill-${index}`, name: `Skill ${index}`, description: "Test", autoinvoke: index !== 11, path: "/builtin/test.md", content: "x".repeat(index === 0 ? 72400 : 800),
  }))
  const messages = () => [0, 1, 2].map((index) => ({ type: "skill", skill: `skill-${index}` }))
  const context = makeContext({ skills: () => skills, messages, settings: { scope, token: "listing", state: "on" } })
  const expectedCount = scope === "registered" ? 12 : scope === "loaded" ? 3 : 11
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("Skill 0"))
    await view.waitForFrame(() => cell(view, "mcp-skill-bar.tab-skill.count") === String(expectedCount))
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    for (const skill of skills) expect(view.renderer.root.findDescendantById(`skills-panel.${skill.id}.tokens`)).toBeUndefined()
    const frame = view.captureCharFrame()
    expect(frame).not.toContain(" est.")
    expect(frame).not.toContain("~")
    if (scope === "loaded") {
      for (const index of [0, 1, 2]) {
        expect(frame).toContain(`Skill ${index}`)
        expect(rowIsLoaded(view, `skills-panel.skill-${index}`)).toBe(true)
      }
      expect(frame).not.toContain("Skill 3")
      expect(frame).not.toContain("more")
    } else {
      // Loaded rows pin first, then the remaining rows sort by name: Skill 10 sorts before Skill 3.
      for (const index of [0, 1, 2]) {
        expect(frame).toContain(`Skill ${index}`)
        expect(rowIsLoaded(view, `skills-panel.skill-${index}`)).toBe(true)
      }
      for (const index of [10, 3]) {
        expect(frame).toContain(`Skill ${index}`)
        expect(rowIsIdle(view, `skills-panel.skill-${index}`)).toBe(true)
      }
      expect(frame).not.toContain("Skill 9")
      expect(frame).toContain("more")
    }
  }, { width: 60, height: 14 })
  // Narrow sidebars degrade to the minimal tier: labels stay, icon and counts disappear.
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("Skill 0"))
    const header = nodeOf(view, "mcp-skill-bar.header")
    const layout = computeHeaderLayout({ width: header.width, switchOn: true, mcpCount: 0, skillCount: expectedCount })
    expect(layout.tier).toBe("minimal")
    expect(layout.showCount).toBe(false)
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill.count")).toBeUndefined()
    expect(view.captureCharFrame()).toContain("SKILL")
    expect(view.captureCharFrame()).not.toContain("\u{29C9}")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
  }, { width: 22 })
})

test("skill rows and counts stay clear of an absolute scrollbar without shifting when it appears", async () => {
  let render!: (input: { sessionID: string }) => any
  let scrollbox!: ScrollBoxRenderable
  const [overflow, setOverflow] = createSignal(false)
  const skills = Array.from({ length: 11 }, (_, index) => ({
    id: `long-skill-name-${index}-${"x".repeat(17)}`, name: `Skill ${index}`, description: "x".repeat(450), content: "",
  }))
  const cleanup = plugin.setup!(makeContext({
    skills: () => skills,
    slot: (claim) => { render = claim.render; return () => {} },
  })) as () => void
  const view = await testRender(() => (
    <box width={42} height={16} paddingLeft={2} paddingRight={2}>
      <scrollbox
        ref={(value) => { scrollbox = value }}
        horizontalScrollbarOptions={{ visible: false }}
        verticalScrollbarOptions={{ position: "absolute", right: 0, top: 0, width: 1, height: "100%" }}
      >
        {/* The panel must protect its last column even without a host gutter. */}
        <box flexShrink={0}>
          {render({ sessionID: "session-1" })}
          <box height={overflow() ? 25 : 0} />
        </box>
      </scrollbox>
    </box>
  ), { width: 42, height: 16 })
  try {
    await view.waitForFrame((frame) => frame.includes("Skill 0"))
    const lineAt = (y: number) => sliceColumns(view.captureCharFrame().split("\n")[y], 2, 37)
    const headerBefore = lineAt(nodeOf(view, "mcp-skill-bar.header").y)
    expect(headerBefore).toContain("\u{29C9} MCP")
    expect(headerBefore).toContain("\u{2756} SKILL")
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("11")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    const rowNode = nodeOf(view, `skills-panel.${skills[0].id}`)
    const rowBefore = lineAt(rowNode.y)
    expect(scrollbox.verticalScrollBar.visible).toBe(false)
    setOverflow(true)
    await view.flush()
    const after = lineAt(nodeOf(view, "mcp-skill-bar.header").y)
    expect(scrollbox.verticalScrollBar.visible).toBe(true)
    expect(after.trimEnd()).toBe(headerBefore.trimEnd())
    const row = lineAt(rowNode.y)
    expect(row.trimEnd()).toBe(rowBefore.trimEnd())
    expect(row.trimStart()).toStartWith(`• ${skills[0].name}`)
    expect(row).toContain("ext")
    expect(row.trimEnd().length).toBeLessThanOrEqual(36)
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test.each([
  [`sample-skill${"1".repeat(80)}`, "x".repeat(400)],
  [`超长技能${"名称".repeat(40)}`, "x".repeat(4800)],
])("long skill labels use the row width, truncate without wrapping and still open previews: %s", async (id, description) => {
  let render!: (input: { sessionID: string }) => any
  let dialogShown = 0
  const skill = { id, name: id, description, content: "# Sample" }
  const cleanup = plugin.setup!(makeContext({
    skills: () => [skill],
    slot: (claim) => { render = claim.render; return () => {} },
    dialogShow: () => { dialogShown++ },
  })) as () => void
  const view = await testRender(() => (
    <box width="100%" height={12} paddingLeft={2} paddingRight={2}>
      <scrollbox>{createComponent(render, { sessionID: "session-1" })}</scrollbox>
    </box>
  ), { width: 42, height: 16 })
  try {
    await view.waitForFrame((frame) => frame.includes(id.slice(0, 3)))
    for (const width of [42, 26, 70, 42]) {
      view.resize(width, 16)
      await view.flush()
      const rowNode = nodeOf(view, `skills-panel.${id}`)
      const lines = view.captureCharFrame().split("\n")
      const row = lines[rowNode.y].replace(/█+$/, "").trimEnd()
      expect(row).not.toContain(id)
      expect(row).toMatch(/\.\.\.|…/)
      expect(row.trimStart()).toMatch(/^• /)
      expect(row).not.toContain(" tok")
      expect(lines.slice(rowNode.y + 1).join("\n").trim()).toBe("")
    }
    await clickNode(view, `skills-panel.${id}`)
    expect(dialogShown).toBe(1)
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test("a stable slot switches cached skills immediately by session, not by the UI location", async () => {
  let render!: (input: { sessionID: string }) => any
  const [sessionID, setSessionID] = createSignal("session-a")
  const context = makeContext({
    session: (id) => ({ agent: "build", location: { directory: id === "session-a" ? "project-a" : "project-b" } }),
    skills: (location) => [{ id: `${location.directory}-skill`, name: `${location.directory}-skill`, description: "Project skill", content: "" }],
    slot: (claim) => { render = claim.render; return () => {} },
  })
  await Promise.all(["project-a", "project-b"].map((directory) => context.data.location.skill.sync({ directory })))
  const cleanup = plugin.setup!(context) as () => void
  const view = await testRender(() => createComponent(render, {
    get sessionID() { return sessionID() },
  }), { width: 50, height: 12 })
  try {
    await view.waitForFrame((frame) => frame.includes("project-a-skill"))
    setSessionID("session-b")
    await view.flush()
    expect(view.captureCharFrame()).toContain("project-b-skill")
    expect(view.captureCharFrame()).not.toContain("project-a-skill")
    setSessionID("session-a")
    await view.flush()
    expect(view.captureCharFrame()).toContain("project-a-skill")
    expect(view.captureCharFrame()).not.toContain("project-b-skill")
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test("host catalog updates add and remove skills in a stable slot without another plugin refresh", async () => {
  let available = [{ id: "alpha", name: "alpha", description: "Alpha", content: "" }]
  const location = { directory: "session-project" }
  const events = new Map<string, (event: any) => void>()
  const context = makeContext({
    session: () => ({ agent: "build", location }),
    skills: (ref) => ref.directory === location.directory ? available : [{ id: "unrelated", name: "unrelated", description: "Other project" }],
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("alpha"))
    available = [{ id: "downloaded", name: "downloaded", description: "Installed during this session", content: "" }]
    context.data.location.skill.invalidate(location)
    await context.data.location.skill.sync(location)
    await view.flush()
    expect(view.captureCharFrame()).toContain("downloaded")
    expect(view.captureCharFrame()).not.toContain("alpha")
    available = []
    events.get("skill.updated")!({ location, data: {} })
    await view.waitForFrame((frame) => frame.includes("No skills registered"))
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain(" est.")
    expect(view.captureCharFrame()).not.toContain("unrelated")
  }, { width: 50 })
})

test("an uncached session starts discovery on switch without events or leaking the previous list", async () => {
  let render!: (input: { sessionID: string }) => any
  const [sessionID, setSessionID] = createSignal("project-a")
  const pending = Promise.withResolvers<void>()
  const calls: string[] = []
  const context = makeContext({
    session: (id) => ({ agent: "build", location: { directory: id } }),
    skillSync: (location) => {
      calls.push(location.directory)
      return location.directory === "project-b" ? pending.promise : Promise.resolve()
    },
    skills: (location) => [{ id: `${location.directory}-skill`, name: `${location.directory}-skill`, description: "Project skill" }],
    slot: (claim) => { render = claim.render; return () => {} },
  })
  const cleanup = plugin.setup!(context) as () => void
  const view = await testRender(() => createComponent(render, {
    get sessionID() { return sessionID() },
  }), { width: 50, height: 12 })
  try {
    await view.waitForFrame((frame) => frame.includes("project-a-skill"))
    setSessionID("project-b")
    await view.flush()
    expect(calls).toContain("project-b")
    expect(view.captureCharFrame()).not.toContain("project-a-skill")
    pending.resolve()
    await view.waitForFrame((frame) => frame.includes("project-b-skill"))
  } finally {
    pending.resolve()
    cleanup()
    view.renderer.destroy()
  }
})

test("agent changes and session permission overrides immediately filter the model-visible list", async () => {
  const [agentID, setAgentID] = createSignal<string | undefined>(undefined)
  const [permissions, setPermissions] = createSignal<any[]>([])
  const context = makeContext({
    session: () => ({ agent: agentID(), permissions: permissions(), location: { directory: process.cwd() } }),
    agents: () => [
      // The effective default may not be build; the host orders it first.
      { id: "custom-default", permissions: [{ action: "skill", resource: "private", effect: "deny" }] },
      { id: "build", permissions: [] },
    ],
    skills: () => [
      { id: "public", name: "public", description: "Public" },
      { id: "private", name: "private", description: "Private" },
      { id: "hidden", name: "hidden", description: "Hidden", autoinvoke: false },
      { id: "no-description", name: "no-description" },
    ],
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("public"))
    expect(view.captureCharFrame()).not.toContain("private")
    expect(view.captureCharFrame()).not.toContain("hidden")
    expect(view.captureCharFrame()).not.toContain("no-description")
    setAgentID("build")
    await view.flush()
    expect(view.captureCharFrame()).toContain("private")
    setPermissions([{ action: "skill", resource: "*", effect: "deny" }])
    await view.flush()
    expect(view.captureCharFrame()).toContain("No model-visible skills")
    setPermissions([{ action: "skill", resource: "*", effect: "ask" }])
    await view.flush()
    expect(view.captureCharFrame()).toContain("private")
    expect(view.captureCharFrame()).toContain("public")
    setAgentID("missing-agent")
    await view.flush()
    expect(view.captureCharFrame()).toContain("Agent unavailable: missing-agent")
  }, { width: 50 })
})

test("unloaded visible skills stay black or white when theme text matches the loaded highlight", async () => {
  const [mode, setMode] = createSignal<"light" | "dark">("light")
  const highlight = RGBA.fromHex("#3b7dd8")
  const muted = RGBA.fromHex("#8b949e")
  const context = makeContext({
    settings: { scope: "registered", token: "listing" },
    skills: () => [
      { id: "alpha", name: "Alpha", description: "Visible" },
      { id: "beta", name: "Beta", description: "Loaded" },
      { id: "gamma", name: "Gamma", description: "Hidden", autoinvoke: false },
      { id: "delta", name: "Delta", description: "Hidden loaded", autoinvoke: false },
    ],
    messages: () => ["beta", "delta"].map((skill) => ({ type: "skill", skill, name: skill })),
  })
  Object.defineProperty(context, "themeMode", { get: mode })
  Object.assign(context.theme.text, { base: highlight, muted })
  Object.assign(context.theme.background.action.primary, { focused: highlight })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("Gamma"))
    for (const nextMode of ["light", "dark", "light"] as const) {
      setMode(nextMode)
      await view.flush()
      const normal = RGBA.fromHex(nextMode === "light" ? "#000000" : "#ffffff")
      const used = RGBA.fromHex(USED_COLOR)
      for (const [id, name, color, dotColor] of [
        ["alpha", "Alpha", normal, normal],
        ["beta", "Beta", normal, used],
        ["gamma", "Gamma", normal, normal],
        ["delta", "Delta", normal, used],
      ] as const) {
        const row = view.renderer.root.findDescendantById(`skills-panel.${id}`)!
        const spans = view.captureSpans().lines[row.y].spans
        expect(spans.find((span) => span.text.includes(name))!.fg.equals(color)).toBe(true)
        expect(spans.find((span) => isDotText(span.text))!.fg.equals(dotColor)).toBe(true)
        expect(cell(view, `skills-panel.${id}.source`)).toBe("ext")
        const sourceSpan = spans.find((span) => span.text.includes("ext"))!
        expect(sourceSpan.fg.equals(muted)).toBe(true)
      }
      const header = view.captureSpans().lines[0].spans
      expect(header.find((span) => span.text.includes("▼"))!.fg.equals(normal)).toBe(true)
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    }
  }, { width: 70 })
})

test("loaded rows match the theme picker selection, not accent or agent colors; the panel has no count meta row", async () => {
  const orange = RGBA.fromHex("#fab283") // opencode dark primary highlight
  const blue = RGBA.fromHex("#3b7dd8") // opencode light primary highlight
  const [color, setColor] = createSignal(orange)
  const [agentColor, setAgentColor] = createSignal(RGBA.fromHex("#5c9cf5"))
  const context = makeContext({
    skills: () => [
      { id: "alpha", name: "alpha", description: "Alpha" },
      { id: "beta", name: "beta", description: "Beta" },
    ],
    messages: () => [{ type: "skill", skill: "beta", name: "beta" }],
  })
  Object.defineProperty(context, "themeMode", { get: () => color() === orange ? "dark" : "light" })
  const theme = context.theme
  Object.defineProperty(context, "theme", { get: () => ({
    ...theme,
    hue: { ...theme.hue, accent: { ...theme.hue.accent, 200: RGBA.fromHex("#9d7cd8") } },
    categorical: [{ 200: agentColor() }, { 200: RGBA.fromHex("#d68c27") }],
    // Dialog-specific selection overrides must win over base hues/tokens.
    surface: () => ({
      ...theme,
      background: { ...theme.background, action: { primary: { focused: color() } } },
    }),
    text: {
      ...theme.text,
      base: RGBA.fromHex(color() === orange ? "#c9d1d9" : "#24292f"),
      muted: RGBA.fromHex(color() === orange ? "#8aa68f" : "#aa8833"),
    },
  }) })
  await withPanel(context, async (view) => {
    const foreground = (text: string) => view.captureSpans().lines.flatMap((line) => line.spans)
      .find((span) => span.text.includes(text))!.fg
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.includes("beta"))
    expect(foreground("▼").equals(white)).toBe(true)
    expect(foreground("beta").equals(white)).toBe(true)
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    const usedDotColor = () => view.captureSpans().lines[nodeOf(view, "skills-panel.beta").y].spans.find((span) => isDotText(span.text))!.fg
    const usedBlue = RGBA.fromHex(USED_COLOR)
    expect(usedDotColor().equals(usedBlue)).toBe(true)
    expect(foreground("alpha").equals(white)).toBe(true)
    setColor(blue)
    await view.flush()
    expect(foreground("▼").equals(RGBA.fromHex("#000000"))).toBe(true)
    expect(foreground("beta").equals(RGBA.fromHex("#000000"))).toBe(true)
    expect(usedDotColor().equals(usedBlue)).toBe(true)
    expect(foreground("alpha").equals(RGBA.fromHex("#000000"))).toBe(true)
    setAgentColor(RGBA.fromHex("#70b48f"))
    await view.flush()
    expect(foreground("beta").equals(RGBA.fromHex("#000000"))).toBe(true)
    expect(usedDotColor().equals(usedBlue)).toBe(true)
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(foreground("▶").equals(RGBA.fromHex("#000000"))).toBe(true)
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    setColor(orange)
    await view.flush()
    expect(foreground("▶").equals(white)).toBe(true)
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("beta"))
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
  }, { width: 50 })
})

test("same-name skills share one label; only the loaded ID is colored and the preview tells them apart", async () => {
  const purple = RGBA.fromHex("#bc8cff")
  let dialogRender!: () => any
  const context = makeContext({
    skills: () => [
      { id: "one", name: "Review", description: "First" },
      { id: "two", name: "Review", description: "Second" },
    ],
    messages: () => [{ type: "skill", skill: "two", name: "Review" }],
    onDialogShow: (render) => { dialogRender = render },
  })
  Object.assign(context.theme.background.action.primary, { focused: purple })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => (frame.match(/Review/g) ?? []).length === 2)
    const rows = view.captureSpans().lines.flatMap((line) => line.spans).filter((span) => span.text.includes("Review"))
    expect(rows.map((row) => row.fg.equals(white))).toEqual([true, true])
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(view.captureCharFrame()).not.toContain("Review")
    await clickNode(view, "mcp-skill-bar.toggle")
    await waitUntil(view, () => view.captureCharFrame().includes("▼") && rowDotState(view, "skills-panel.two") === "used" && rowIsIdle(view, "skills-panel.one"))
    await clickNode(view, "skills-panel.two")
    const dialogView = await testRender(() => dialogRender(), { width: 60, height: 16 })
    try {
      await waitForMarkdown(dialogView)
      // 0.6 markdown paints body text only after async highlighting lands.
      await dialogView.waitForFrame((frame) => frame.includes("id: two") && frame.includes("Second"))
      expect(dialogView.captureCharFrame()).toContain("Second")
    } finally { dialogView.renderer.destroy() }
  }, { width: 50 })
})

test("successful hidden loads retain one highlighted row per loaded ID, even after definitions disappear", async () => {
  const visible = { id: "visible", name: "visible", description: "Visible", content: "" }
  const loaded = { id: "loaded", name: "loaded", description: "Loaded", content: "" }
  let available = [
    visible, loaded,
    { id: "manual", name: "manual-name", description: "Hidden even though its name matches another ID", autoinvoke: false, content: "" },
    { id: "disabled", name: "disabled", description: "disable-model-invocation normalizes to autoinvoke:false", autoinvoke: false, content: "" },
    { id: "missing", name: "no-description", content: "" },
    { id: "denied", name: "denied", description: "Permission denied", content: "" },
  ]
  const [messages, setMessages] = createSignal<any[]>([
    { type: "skill", skill: "manual", name: "visible" },
    { type: "user", skills: [{ id: "denied" }, { id: "disabled" }] },
    { type: "skill", skill: "another-project-id", name: "visible" },
    { type: "skill", name: "visible" }, // No ID: do not guess by display name.
    { type: "skill", skill: "loaded", name: "loaded" },
    { type: "assistant", content: [{ type: "tool", name: "skill", state: { status: "error", input: { id: "failed" } } }] },
  ])
  const history = [
    { type: "assistant", content: [{ type: "tool", name: "skill", state: {
      status: "completed", input: { id: "missing" },
      content: [{ type: "text", text: '<skill_content name="no-description">\n# Missing' }],
    } }] },
    { type: "user", skills: [{ id: "manual", name: "visible" }, { name: "visible" }] },
  ]
  const purple = RGBA.fromHex("#bc8cff")
  const context = makeContext({
    skills: () => available,
    agents: () => [{ id: "build", permissions: [{ action: "skill", resource: "denied", effect: "deny" }] }],
    messages,
    settings: { visibleSkills: 5 },
    messageList: async () => ({ data: [...history, ...messages()].reverse(), cursor: {} }),
  })
  Object.assign(context.theme.background.action.primary, { focused: purple })
  context.theme.text.muted = RGBA.fromHex("#8b949e")
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => normalizeDots(frame).includes("• loaded") && frame.includes("2 more"))
    await Bun.sleep(0) // Allow the history backfill to settle too.
    await view.flush()
    const moreRow = view.captureCharFrame().split("\n").findIndex((line) => line.includes("2 more"))
    const more = view.renderer.root.findDescendantById("skills-panel.more")!
    if (moreRow !== more.y) throw new Error("more row mismatch " + moreRow + " " + more.y)
    await clickNode(view, "skills-panel.more")
    await view.waitForFrame((next) => next.includes("no-description") && normalizeDots(next).includes("• visible"))
    const frame = view.captureCharFrame()
    const rowLines = () => view.captureSpans().lines.slice(nodeOf(view, "mcp-skill-bar.header").y + 1)
    const highlightedRows = () => rowLines()
      .filter((line) => line.spans.some((span) => isDotText(span.text) && span.fg.equals(purple)))
    const mutedRows = () => rowLines()
      .filter((line) => line.spans.some((span) => isDotText(span.text) && span.fg.equals(context.theme.text.muted)))
    const rowOrder = () => ["loaded", "another-project-id", "denied", "disabled", "manual", "missing", "visible"]
      .map((id) => view.renderer.root.findDescendantById(`skills-panel.${id}`))
      .filter((node): node is Renderable => node !== undefined)
      .toSorted((left, right) => left.y - right.y)
      .map((node) => node.id.slice("skills-panel.".length))
    expect(rowOrder()).toEqual(["loaded", "another-project-id", "denied", "disabled", "manual", "missing", "visible"])
    expect((frame.split("\n").slice(3).join("\n").match(/visible/g) ?? []).length).toBe(1)
    const rows = rowLines().flatMap((line) => line.spans)
    expect(rows.find((span) => span.text.includes("visible"))!.fg.equals(white)).toBe(true)
    expect(rows.find((span) => span.text.includes("loaded"))!.fg.equals(white)).toBe(true)
    expect(highlightedRows().length).toBe(0)
    expect(mutedRows().length).toBe(0)
    expect(frame).not.toContain("failed")
    for (const id of ["loaded", "another-project-id", "denied", "disabled", "manual", "missing"]) {
      expect(rowIsLoaded(view, `skills-panel.${id}`)).toBe(true)
    }
    expect(rowIsIdle(view, "skills-panel.visible")).toBe(true)
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    // Hiding a loaded skill changes visibility, never its load record.
    available = [visible, { ...loaded, autoinvoke: false }]
    context.data.location.skill.invalidate(context.location)
    await context.data.location.skill.sync(context.location)
    await view.flush()
    expect(view.renderer.root.findDescendantById("skills-panel.visible")).toBeUndefined()
    await clickNode(view, "mcp-skill-bar.toggle")
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.loaded") && rowIsIdle(view, "skills-panel.visible"))
    available = [{ ...visible, autoinvoke: false }]
    context.data.location.skill.invalidate(context.location)
    await context.data.location.skill.sync(context.location)
    await view.flush()
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.manual")
      && view.renderer.root.findDescendantById("skills-panel.visible") === undefined)
    expect(highlightedRows().length).toBe(0)
    expect(mutedRows().length).toBe(0)
    expect(view.captureCharFrame()).not.toContain("No model-visible skills")
    setMessages([...messages(), { id: "msg_compact", type: "compaction", status: "completed" }])
    await view.waitForFrame((frame) => frame.includes("No model-visible skills"))
    expect(view.renderer.root.findDescendantById("skills-panel.manual")).toBeUndefined()
    expect(highlightedRows().length).toBe(0)
    expect(mutedRows().length).toBe(0)
    setMessages([...messages(), { type: "user", skills: [{ id: "manual" }, { id: "manual" }] }])
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.manual")
      && view.renderer.root.findDescendantById("skills-panel.visible") === undefined)
    expect(highlightedRows().length).toBe(0)
    expect(mutedRows().length).toBe(0)
  }, { width: 60, height: 16 })
})

test.each(["tool", "attachment", "direct"])("hidden skills appear only after a successful %s load and still support read-only previews", async (source) => {
  const skill = { id: "hidden", name: "Hidden", description: "Manual only", autoinvoke: false, path: "/missing/SKILL.md", content: "Hidden body." }
  const tool = (status: string) => ({ type: "assistant", content: [{ type: "tool", name: "skill", state: {
    status, input: { id: skill.id }, content: [{ type: "text", text: '<skill_content name="Hidden">Hidden body.' }],
  } }] })
  const [messages, setMessages] = createSignal<any[]>([tool("running"), tool("error")])
  let dialogRender!: () => any
  const purple = RGBA.fromHex("#bc8cff")
  const context = makeContext({
    skills: () => [skill], messages,
    onDialogShow: (render) => { dialogRender = render },
  })
  Object.assign(context.theme.background.action.primary, { focused: purple })
  context.theme.text.muted = RGBA.fromHex("#8b949e")
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("No model-visible skills"))
    expect(view.captureCharFrame()).not.toContain("• Hidden")
    const success = source === "tool" ? tool("completed") : source === "attachment"
      ? { type: "user", skills: [{ id: skill.id }] } : { type: "skill", skill: skill.id }
    setMessages([...messages(), success, success])
    await view.waitForFrame((frame) => normalizeDots(frame).includes("• Hidden") && !frame.includes("No model-visible skills"))
    const row = view.captureSpans().lines[nodeOf(view, `skills-panel.${skill.id}`).y].spans
    const dotSpan = row.find((span) => isDotText(span.text))!
    if (SPINNER_FRAMES.some((frame) => dotSpan.text.includes(frame))) {
      expect(dotSpan.fg.equals(context.theme.text.feedback.success.base)).toBe(true)
    } else {
      expect(dotSpan.text).toBe("•")
      expect(dotSpan.fg.equals(RGBA.fromHex(USED_COLOR))).toBe(true)
    }
    expect(row.find((span) => span.text.includes(skill.name))!.fg.equals(white)).toBe(true)
    const before = JSON.stringify({ skill, messages: messages() })
    await clickNode(view, `skills-panel.${skill.id}`)
    const dialogView = await testRender(() => dialogRender(), { width: 60, height: 16 })
    try {
      await waitForMarkdown(dialogView)
      await dialogView.waitForFrame((frame) => frame.includes("Hidden body."))
      expect(dialogView.captureCharFrame()).toContain(`path: ${skill.path}`)
    } finally { dialogView.renderer.destroy() }
    expect(JSON.stringify({ skill, messages: messages() })).toBe(before)
    expect(view.captureCharFrame()).toContain("Hidden")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
  })
})

test("loaded counts only displayed rows while the registry is pending or the agent is unavailable", async () => {
  const pending = Promise.withResolvers<void>()
  const [agentID, setAgentID] = createSignal("build")
  const context = makeContext({
    skills: () => [{ id: "manual", name: "Manual", description: "Manual only", autoinvoke: false }],
    skillSync: () => pending.promise,
    session: () => ({ agent: agentID(), location: context.location }),
    messages: () => [{ type: "user", skills: [{ id: "manual" }] }],
  })
  await withPanel(context, async (view) => {
    try {
      await view.flush()
      expect(view.captureCharFrame()).toContain("Loading skills…")
      expect(view.captureCharFrame()).not.toContain("Manual")
      pending.resolve()
      await waitUntil(view, () => rowIsLoaded(view, "skills-panel.manual"))
      setAgentID("missing-agent")
      await view.flush()
      expect(view.captureCharFrame()).toContain("Agent unavailable: missing-agent")
      expect(view.captureCharFrame()).not.toContain("Manual")
      setAgentID("build")
      await waitUntil(view, () => rowIsLoaded(view, "skills-panel.manual"))
    } finally { pending.resolve() }
  })
})

test("moving the same session between workspace IDs syncs separate catalogs", async () => {
  const [workspaceID, setWorkspaceID] = createSignal("workspace-a")
  const calls: string[] = []
  const context = makeContext({
    session: () => ({ agent: "build", location: { directory: "shared-directory", workspaceID: workspaceID() } }),
    skillSync: async (location) => { calls.push(location.workspaceID) },
    skills: (location) => [{ id: location.workspaceID ?? "initial", name: location.workspaceID ?? "initial", description: "Workspace skill", content: "" }],
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("workspace-a"))
    setWorkspaceID("workspace-b")
    await view.waitForFrame((frame) => frame.includes("workspace-b"))
    expect(view.captureCharFrame()).not.toContain("workspace-a")
    setWorkspaceID("workspace-a")
    await view.flush()
    expect(view.captureCharFrame()).toContain("workspace-a")
    expect(view.captureCharFrame()).not.toContain("workspace-b")
    expect(calls.filter(Boolean)).toEqual(["workspace-a", "workspace-b"])
  }, { width: 50, sessionID: "same-session" })
})

test("host agent catalog permission changes update a stable slot without switching agents", async () => {
  const [permissions, setPermissions] = createSignal<any[]>([])
  const context = makeContext({
    agents: () => [{ id: "build", permissions: permissions() }],
    skills: () => [{ id: "review", name: "Review", description: "Review code" }],
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("Review"))
    setPermissions([{ action: "skill", resource: "review", effect: "deny" }])
    await view.flush()
    expect(view.captureCharFrame()).toContain("No model-visible skills")
    expect(view.captureCharFrame()).not.toContain("Review")
    setPermissions([{ action: "skill", resource: "review", effect: "ask" }])
    await view.flush()
    expect(view.captureCharFrame()).toContain("Review")
    expect(view.captureCharFrame()).toContain("SKILL  1")
  }, { width: 50 })
})

test.each([
  { content: "" },
  { content: "abcd" },
  { content: "中文😀" },
  { content: "x".repeat(12_345) },
])("overview stats field uses code points for chars and UTF-8 host-payload estimates for tokens: $content", async ({ content }) => {
  let dialogRender!: () => any
  const skill = { id: "stats", name: "Stats", description: "", content }
  const idRow = "id: stats"
  const label = previewStatsLabel([...content].length, skill)
  const context = makeContext({
    skills: () => [skill],
    onDialogShow: (render) => { dialogRender = render },
  })
  context.theme.text.muted = RGBA.fromHex("#8b949e")
  context.theme.text.base = RGBA.fromHex("#c9d1d9")
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("• Stats"))
    await clickNode(view, "skills-panel.stats")
    const dialogView = await testRender(() => dialogRender(), { width: 100, height: 24 })
    try {
      await waitForMarkdown(dialogView)
      await dialogView.waitForFrame((frame) => frame.includes(label))
      const rows = dialogView.captureCharFrame().split("\n")
      expect(rows[0].trim()).toContain(idRow)
      expect(rows[1]).toContain(label)
      expect(rows[1].trimStart()).toStartWith("stats: chars ")
      expect(rows[1]).not.toMatch(/chars:|list entry:|load cost:|total cost:/)
      expect(rows[2]).toContain("path: -")
      expect(rows[3].trim()).toMatch(/^-+ provided by plugin -{7}$/)
      expect(rows[4].trim()).toBe("")
      const statistics = dialogView.captureSpans().lines[1].spans.find((span) => span.text.includes("stats:"))!
      expect(statistics.text.trim()).toBe(label)
      expect(statistics.fg.equals(context.theme.text.muted)).toBe(true)
      expect(statistics.attributes & TextAttributes.ITALIC).toBe(TextAttributes.ITALIC)
      for (const width of [19, 26, 70, 100]) {
        dialogView.resize(width, 24)
        await dialogView.flush()
        const lines = dialogView.captureSpans().lines
        const pathRow = lines.findIndex((line) => line.spans.some((span) => span.text.includes("path:")))
        expect(pathRow).toBeGreaterThan(0)
        const wrapped = lines.slice(0, pathRow).flatMap((line) => line.spans)
          .filter((span) => span.fg.equals(context.theme.text.muted)).map((span) => span.text).join("")
        expect(wrapped.replace(/\s/g, "")).toBe((idRow + label).replace(/\s/g, ""))
        const separator = dialogView.renderer.root.findDescendantById("skills-preview.separator")!
        const separatorSpans = lines.slice(separator.y, separator.y + separator.height).flatMap((line) => line.spans)
          .filter((span) => span.text.trim())
        expect(separatorSpans.map((span) => span.text).join("").replace(/\s/g, "")).toMatch(/^-*providedbyplugin-*$/)
        expect(separatorSpans.every((span) => span.fg.equals(context.theme.text.muted) && (span.attributes & TextAttributes.ITALIC) !== 0)).toBe(true)
        expect(separatorSpans.reduce((width, span) => width + span.width, 0)).toBeLessThanOrEqual(separator.width * separator.height)
      }
      expect(view.captureCharFrame()).not.toContain("toks")
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    } finally { dialogView.renderer.destroy() }
  }, { width: 70, height: 24 })
})

test.each([0, 1, 2] as const)("preview normalizes CRLF and stays read-only even when disk and registered content differ (button %i)", async (button) => {
  const dir = mkdtempSync(join(tmpdir(), "skills-tui-readonly-"))
  const path = join(dir, "SKILL.md")
  const raw = "---\r\nname: Review\r\ndescription: Disk description\r\n---\r\n\r\n# Disk body\r\n"
  writeFileSync(path, raw)
  const skill = { id: "review", name: "Review", description: "Registered description", path, content: "# Registered body" }
  const session = { agent: "build", permissions: [], location: { directory: process.cwd() } }
  const before = JSON.stringify({ skill, session })
  const clientAccesses: PropertyKey[] = []
  let dialogRender!: () => any
  const context = makeContext({
    skills: () => [skill],
    session: () => session,
    settings: { preview: (["left-click", "middle-click", "right-click"] as const)[button], mention: "off" },
    onDialogShow: (render) => { dialogRender = render },
  })
  Object.assign(context, { client: new Proxy(context.client, {
    get(target, key, receiver) {
      clientAccesses.push(key)
      if (key !== "message" && key !== "file") throw new Error(`Preview must not access client.${String(key)}`)
      return Reflect.get(target, key, receiver)
    },
  }) })
  try {
    await withPanel(context, async (view) => {
      await view.waitForFrame((frame) => frame.includes("Review"))
      await clickNode(view, "skills-panel.review", button)
      const dialogView = await testRender(() => dialogRender(), { width: 70, height: 16 })
      try {
        await waitForMarkdown(dialogView)
        await dialogView.waitForFrame((frame) => frame.includes("Disk body"))
        const frame = dialogView.captureCharFrame()
        expect(frame.split("\n")[0].trim()).toBe("id: review")
        const rows = frame.split("\n").map((line) => line.trim())
        const pathRow = rows.findIndex((line) => line.startsWith("path:"))
        expect(rows.slice(1, pathRow).join(" ").replace(/\s/g, "")).toBe(previewStatsLabel(56, skill).replace(/\s/g, ""))
        expect(frame).toContain("description: Disk description")
        expect(frame).not.toContain("Registered body")
        expect(frame).not.toContain("\r")
        expect(readFileSync(path, "utf8")).toBe(raw)
        expect(JSON.stringify({ skill, session })).toBe(before)
        expect(view.captureCharFrame()).toContain("Review")
        expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
        expect(clientAccesses.every((key) => key === "message" || key === "file")).toBe(true)
      } finally { dialogView.renderer.destroy() }
    }, { width: 70, height: 16 })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test("preview Markdown exposes HTTP links through native renderer hit testing", async () => {
  let dialogRender!: () => any
  const url = "https://example.com/skills-verification"
  const context = makeContext({
    skills: () => [{ id: "links", name: "Links", description: "", content: `[Documentation](${url})` }],
    onDialogShow: (render) => { dialogRender = render },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("Links"))
    await clickNode(view, "skills-panel.links")
    const dialogView = await testRender(() => dialogRender(), { width: 70, height: 16 })
    try {
      await waitForMarkdown(dialogView)
      await dialogView.waitForFrame((frame) => frame.includes("Documentation"))
      const targets = new Set<string | null>()
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 70; x++) targets.add(dialogView.renderer.getLinkAt(x, y))
      }
      expect(targets.has(url)).toBe(true)
    } finally { dialogView.renderer.destroy() }
  }, { width: 70, height: 16 })
})

test.each([false, true])("Skills Sidebar groups clear setting labels without search, preserving keys and arrow/Enter cycling (Kitty: %s)", async (kittyKeyboard) => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    const command = context.keymap.commands().find((command) => command.id === "opencode-skills-mcp-tui.sider")!
    expect(command.slash).toEqual({ name: "skills-sidebar" })
    expect(command.palette).toBe(true)
    expect(command.description).toBe("Configure the MCP & Skills sidebar")
    expect(command.title).toBe("MCP & Skills Sidebar")
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("model-visible"))
    const frame = view.captureCharFrame()
    expect(frame).not.toContain("Search")
    expect(view.renderer.root.findDescendantById("skills-sider.search")).toBeUndefined()
    expect(frame).toContain("Sidebar Display")
    expect(frame).toContain("Mouse actions")
    const rows = frame.split("\n").map((line) => line.trim())
    expect(rows.filter((line) => ["Settings", "Sidebar Display", "Mouse actions"].includes(line))).toEqual(["Sidebar Display", "Mouse actions"])
    expect(rows.slice(rows.indexOf("Sidebar Display") + 1, rows.indexOf("Sidebar Display") + 4).map((line) => line.split(/\s{2,}/)[0]))
      .toEqual(["Show sidebar", "Display scope", "Visible skills"])
    expect(frame).not.toMatch(/Token estimation|Header counts|Skills Sider|Cursor Actions|Loaded total|\b(switch|state)\b/)
    expect(view.renderer.root.findDescendantById("skills-sider.token")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-sider.state")).toBeUndefined()
    expect(frame.split("\n").find((line) => line.includes("↑/↓"))!.indexOf("↑"))
      .toBe(frame.split("\n").find((line) => line.trim() === "Sidebar Display")!.indexOf("Sidebar Display"))
    for (const title of ["Sidebar Display", "Mouse actions"]) {
      const span = view.captureSpans().lines.flatMap((line) => line.spans).find((span) => span.text.trim() === title)!
      expect(span.fg.equals(context.theme.hue.accent[200])).toBe(true)
    }
    expect(frame).not.toContain("ctrl+o")
    expect(frame).not.toContain("• One")
    for (const [key, value] of [["Show sidebar", "on"], ["Display scope", "model-visible"], ["Visible skills", "10"], ["Skill overview", "left-click"], ["Insert @mention", "right-click"]]) {
      const row = frame.split("\n").find((line) => line.trim().startsWith(key))!
      expect(row.trimEnd().endsWith(value)).toBe(true)
    }
    for (const key of ["switch", "scope", "visibleSkills", "preview", "mention"]) {
      expect(view.renderer.root.findDescendantById(`skills-sider.${key}`)).toBeDefined()
    }
    const switchRow = view.renderer.root.findDescendantById("skills-sider.switch")!
    const [label, value] = switchRow.getChildren()
    expect(value.x).toBeGreaterThanOrEqual(label.x + label.width + 1)
    expect(switchRow.height).toBe(1)
    view.mockInput.pressArrow("right")
    await view.waitForFrame((frame) => /Show sidebar\s+off/.test(frame))
    view.mockInput.pressEnter()
    await view.waitForFrame((frame) => /Show sidebar\s+on/.test(frame))
    view.mockInput.pressArrow("down")
    view.mockInput.pressArrow("left")
    await view.waitForFrame((frame) => /Display scope\s+loaded-only/.test(frame))
    view.mockInput.pressEnter()
    await view.waitForFrame((frame) => /Display scope\s+model-visible/.test(frame))
    view.mockInput.pressKey("END")
    view.mockInput.pressArrow("right")
    await view.waitForFrame((frame) => /Insert @mention\s+off/.test(frame))
    await view.mockInput.typeText("MEN")
    expect(view.captureCharFrame()).toContain("Display scope")
    expect(host.draft.skills).toEqual([])
    await host.escape()
    host.open()
    await view.waitForFrame((frame) => /Skill overview\s+left-click/.test(frame) && /Insert @mention\s+off/.test(frame))
    await host.escape()
    await host.change("preview", "enter")
    host.open()
    await view.waitForFrame((frame) => /Skill overview\s+middle-click/.test(frame) && /Insert @mention\s+off/.test(frame))
    view.mockInput.pressKey("HOME")
    for (let i = 0; i < 3; i++) view.mockInput.pressArrow("down")
    for (const label of ["right-click", "off", "left-click", "middle-click"]) {
      view.mockInput.pressEnter()
      await view.waitForFrame((frame) => new RegExp(`Skill overview\\s+${label}`).test(frame))
    }
    view.mockInput.pressArrow("left")
    await view.waitForFrame((frame) => /Skill overview\s+left-click/.test(frame))
    // Removed options cannot be reached by cycling past the last row either.
    view.mockInput.pressKey("END")
    view.mockInput.pressArrow("down")
    await view.waitForFrame((frame) => /Show sidebar\s+on/.test(frame))
    expect(view.captureCharFrame()).not.toMatch(/Token estimation|Header counts/)
    expect(view.captureCharFrame()).not.toContain("not implemented")
    await host.escape()
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await view.waitForFrame((frame) => frame.includes("• One"))
    expect(view.renderer.root.findDescendantById("skills-panel.one.tokens")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(host.prompt.plainText).toBe("keep @file ")
    expect(host.submits()).toBe(0)
    expect(host.dispatches.every((id) => id === "opencode-skills-mcp-tui.sider")).toBe(true)
  }, { kittyKeyboard })
})

test("setting conflicts stay red and uncommitted, without changing previously valid mouse buttons", async () => {
  const [prefs, setPrefs] = createStore({ settingsVersion: 2, switch: "on", scope: "model", token: "off", state: "on", preview: "left-click", mention: "right-click", collapsed: false })
  const context = makeContext({ storage: { store: () => [prefs, async (change: (draft: typeof prefs) => void) => { setPrefs(produce(change)) }] } })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Mouse actions"))
    const previewRow = view.renderer.root.findDescendantById("skills-sider.preview")!
    await view.mockMouse.click(previewRow.x + 4, previewRow.y)
    await view.waitForFrame((frame) => /Skill overview\s+middle-click/.test(frame))
    expect(prefs.preview).toBe("middle-click")
    expect(prefs.mention).toBe("right-click")
    expect(view.captureCharFrame()).not.toContain("Button conflict")
    await view.mockMouse.click(previewRow.x + 4, previewRow.y)
    await view.waitForFrame((frame) => frame.includes("Button conflict"))
    for (const key of ["preview", "mention"]) {
      const row = view.renderer.root.findDescendantById(`skills-sider.${key}`)!
      const span = view.captureSpans().lines[row.y].spans.find((span) => span.text.includes("right-click"))!
      expect(span.fg.equals(context.theme.text.feedback.error.base)).toBe(true)
    }
    expect(prefs.preview).toBe("middle-click")
    expect(prefs.mention).toBe("right-click")
    // Unrelated settings still apply while a mouse-binding candidate is invalid.
    view.mockInput.pressKey("HOME")
    view.mockInput.pressArrow("down")
    view.mockInput.pressEnter()
    expect(prefs.scope).toBe("registered")
    await host.escape()
    host.open()
    await view.waitForFrame((frame) => /Skill overview\s+middle-click/.test(frame) && /Insert @mention\s+right-click/.test(frame))
    expect(view.captureCharFrame()).not.toContain("Button conflict")
    await host.escape()
    // Same edge case as the user's decision: default right-click is already occupied.
    await host.change("mention") // right-click -> off
    await host.change("preview") // middle-click -> right-click
    host.open()
    await view.flush()
    view.mockInput.pressKey("END")
    view.mockInput.pressArrow("left") // off -> right-click, conflicts
    await view.waitForFrame((frame) => frame.includes("Button conflict"))
    context.ui.dialog.clear() // Backdrop/replacement dismissal also discards the candidate.
    await view.flush()
    expect(prefs.preview).toBe("right-click")
    expect(prefs.mention).toBe("off")
    host.open()
    await view.flush()
    view.mockInput.pressKey("END")
    view.mockInput.pressEnter() // off -> left-click is valid
    await view.waitForFrame((frame) => /Insert @mention\s+left-click/.test(frame))
    expect(prefs.preview).toBe("right-click")
    expect(prefs.mention).toBe("left-click")
    expect(host.submits()).toBe(0)
  })
})

test.each(["preview", "mention"] as const)("middle-click conflicts for %s stay uncommitted and dismissal retains both valid bindings", async (key) => {
  const initial = key === "preview" ? { preview: "left-click", mention: "middle-click" } : { preview: "middle-click", mention: "right-click" }
  const [prefs, setPrefs] = createStore({ ...initial, settingsVersion: 2, switch: "on", scope: "model", token: "off", state: "on", collapsed: false })
  const context = makeContext({ storage: { store: () => [prefs, async (change: (draft: typeof prefs) => void) => { setPrefs(produce(change)) }] } })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Mouse actions"))
    view.mockInput.pressKey("END")
    if (key === "preview") view.mockInput.pressArrow("up")
    view.mockInput.pressArrow(key === "preview" ? "right" : "left")
    await view.waitForFrame((frame) => frame.includes("Button conflict"))
    for (const action of ["preview", "mention"]) {
      const row = view.renderer.root.findDescendantById(`skills-sider.${action}`)!
      const span = view.captureSpans().lines[row.y].spans.find((span) => span.text.includes("middle-click"))!
      expect(span.fg.equals(context.theme.text.feedback.error.base)).toBe(true)
    }
    expect(prefs).toMatchObject(initial)
    await host.escape()
    host.open()
    await view.waitForFrame((frame) => frame.includes("Mouse actions"))
    expect(view.captureCharFrame()).not.toContain("Button conflict")
    expect(prefs).toMatchObject(initial)
    expect(host.draft.skills).toEqual([])
    expect(host.submits()).toBe(0)
  })
})

test("settings hover uses the native selection highlight; press selects and release cycles", async () => {
  const context = makeContext()
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    const scope = view.renderer.root.findDescendantById("skills-sider.scope")!
    const x = scope.x + scope.width - 4
    await view.mockMouse.moveTo(x, scope.y)
    await view.flush()
    expect(scope.backgroundColor.equals(context.theme.background.action.primary.focused)).toBe(true)
    const selected = view.captureSpans().lines[scope.y].spans.find((span) => span.text.includes("Display scope"))!
    expect(selected.fg.equals(context.theme.text.action.primary.focused)).toBe(true)
    await view.mockMouse.pressDown(x, scope.y)
    expect(view.captureCharFrame()).toContain("model-visible")
    await view.mockMouse.release(x, scope.y)
    await view.waitForFrame((frame) => /Display scope\s+registered/.test(frame))
    const preview = view.renderer.root.findDescendantById("skills-sider.preview")!
    await view.mockMouse.moveTo(preview.x + 4, preview.y)
    await view.flush()
    expect(preview.backgroundColor.equals(context.theme.background.action.primary.focused)).toBe(true)
    expect(scope.backgroundColor.equals(context.theme.background.action.primary.focused)).toBe(false)
    view.mockInput.pressEnter()
    await view.waitForFrame((frame) => /Skill overview\s+middle-click/.test(frame))
    await host.escape()
    expect(view.captureCharFrame()).toContain("SKILL ")
    expect(view.captureCharFrame()).not.toContain("loaded")
    expect(host.prompt.plainText).toBe("keep @file ")
    expect(host.submits()).toBe(0)
  })
})

test("removed Header counts and Token estimation settings stay persisted but have no rows or sidebar output", async () => {
  const skill = { id: "one", name: "One", description: "One", path: "/builtin/one.md", content: "x".repeat(512) }
  const context = makeContext({
    skills: () => [skill],
    messages: () => [{ type: "skill", skill: "one" }],
    settings: { token: "listing", state: "on" },
  })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("One"))
    // Sidebar shows loaded row highlight but neither meta row nor per-row token column.
    const row = view.captureSpans().lines[nodeOf(view, "skills-panel.one").y]
    expect(row.spans.some((span) => span.text.includes("One") && span.fg.equals(white))).toBe(true)
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.one.tokens")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain(" est.")
    expect(view.captureCharFrame()).toContain("• One")
    expect(rowDotState(view, "skills-panel.one")).toBe("used")
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    const frame = view.captureCharFrame()
    expect(frame).not.toContain("Token estimation")
    expect(frame).not.toContain("Header counts")
    expect(view.renderer.root.findDescendantById("skills-sider.token")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-sider.state")).toBeUndefined()
    await host.escape()
    await view.waitForFrame((frame) => frame.includes("One"))
    expect(view.captureCharFrame()).not.toContain(" est.")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
  })
})

test("Show sidebar hides only the SKILL tab and forces MCP; Display scope retains loaded IDs and compaction rules", async () => {
  const [messages, setMessages] = createSignal<any[]>([{ type: "user", skills: [{ id: "manual" }] }])
  const context = makeContext({
    skills: () => [
      { id: "visible", name: "Visible", description: "Visible" },
      { id: "manual", name: "Manual", description: "Manual", autoinvoke: false },
      { id: "not-loaded", name: "No desc" },
    ],
    messages,
  })
  context.theme.text.muted = RGBA.fromHex("#8b949e")
  await withSider(context, async (view, host) => {
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.manual") && rowIsIdle(view, "skills-panel.visible"))
    expect(view.captureCharFrame()).not.toContain("not-loaded")
    await host.change("scope", "enter")
    await view.waitForFrame((frame) => frame.includes("• No desc") && frame.includes("• Visible"))
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("3")
    await host.change("scope")
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.manual") && view.renderer.root.findDescendantById("skills-panel.visible") === undefined)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("1")
    await host.change("switch")
    await view.flush()
    expect(view.captureCharFrame()).not.toContain("SKILL ")
    expect(view.captureCharFrame()).toContain("MCP  0")
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-mcp")).toBeDefined()
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.manage")).toBeDefined()
    expect(view.captureCharFrame()).toContain("No MCP servers configured")
    expect(host.prompt.plainText).toBe("keep @file ")
    setMessages([...messages(), { type: "skill", skill: "removed-definition" }])
    await host.change("switch", "left")
    await view.waitForFrame((frame) => frame.includes("SKILL  2"))
    // Re-enabling the label keeps the forced MCP tab until the user selects SKILL explicitly.
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill")).toBeDefined()
    expect(view.captureCharFrame()).toContain("No MCP servers configured")
    expect(view.captureCharFrame()).not.toContain("• removed-definition")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.removed-definition") && rowIsLoaded(view, "skills-panel.manual"))
    const highlightedRows = () => view.captureSpans().lines.filter((line) => line.spans.some((span) => isDotText(span.text) && span.fg.equals(context.theme.surface("dialog").background.action.primary.focused)))
    expect(highlightedRows().length).toBe(0)
    setMessages([...messages(), { id: "compact", type: "compaction", status: "running" }])
    await view.flush()
    expect(rowIsLoaded(view, "skills-panel.manual")).toBe(true)
    expect(rowIsLoaded(view, "skills-panel.removed-definition")).toBe(true)
    setMessages([...messages(), { id: "compact-failed", type: "compaction", status: "failed" }])
    await view.flush()
    expect(rowIsLoaded(view, "skills-panel.manual")).toBe(true)
    expect(rowIsLoaded(view, "skills-panel.removed-definition")).toBe(true)
    setMessages([...messages(), { id: "compact-done", type: "compaction", status: "completed" }])
    await view.waitForFrame((frame) => frame.includes("No skills loaded") && !frame.includes("removed-definition"))
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("0")
    expect(highlightedRows().length).toBe(0)
    setMessages([...messages(), { type: "user", skills: [{ id: "manual" }] }])
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.manual"))
    expect(highlightedRows().length).toBe(0)
    await host.change("scope", "left")
    await view.waitForFrame((frame) => normalizeDots(frame).includes("• Manual") && frame.includes("• Visible"))
    expect(view.captureCharFrame()).toContain("• No desc")
    await host.change("scope", "left")
    setMessages([...messages(), { id: "compact-again", type: "compaction", status: "completed" }])
    await view.waitForFrame((frame) => normalizeDots(frame).includes("• Visible") && !normalizeDots(frame).includes("• Manual"))
    expect(host.submits()).toBe(0)
  })
})

test("loaded hidden skills are pinned; rows use normal color with muted sources and no token column", async () => {
  const [permissions, setPermissions] = createSignal<any[]>([{ action: "skill", resource: "denied", effect: "deny" }])
  const [muted, setMuted] = createSignal(RGBA.fromHex("#8b949e"))
  const [scope, setScope] = createSignal("registered")
  const skills = [
    { id: "manual", name: "Shared", description: "Manual", autoinvoke: false },
    { id: "loaded", name: "Zulu", description: "Loaded" },
    { id: "denied", name: "A denied", description: "Denied" },
    { id: "missing", name: "B missing" },
    { id: "shared", name: "Shared", description: "Visible shared name" },
    { id: "visible", name: "Alpha", description: "Visible" },
  ]
  const context = makeContext({
    skills: () => skills, agents: () => [{ id: "build", permissions: permissions() }],
    messages: () => [{ type: "user", skills: [{ id: "manual" }, { id: "loaded" }] }],
    storage: { store: (_key: string, options: { initial: object }) => [
      { ...options.initial, settingsVersion: 2, visibleSkills: 5, get scope() { return scope() } }, async () => {},
    ] },
  })
  Object.assign(context.theme.background.action.primary, { focused: RGBA.fromHex("#fab283") })
  Object.defineProperty(context.theme.text, "muted", { get: muted })
  await withPanel(context, async (view) => {
    const node = (id: string) => view.renderer.root.findDescendantById(`skills-panel.${id}`)
    const order = () => skills.map((skill) => node(skill.id)).filter((row): row is Renderable => !!row)
      .toSorted((left, right) => left.y - right.y).map((row) => row.id.slice("skills-panel.".length))
    const spans = (id: string) => view.captureSpans().lines[node(id)!.y].spans.filter((span) => span.text.trim())
    const expectRowColors = (id: string) => {
      const row = spans(id).filter((span) => !isDotText(span.text))
      const source = cell(view, `skills-panel.${id}.source`)
      expect(row.some((span) => span.text.trim() === source || span.text.includes(` ${source}`))).toBe(true)
      const mutedSpans = row.filter((span) => span.text.includes(source))
      const normalSpans = row.filter((span) => !mutedSpans.includes(span))
      expect(normalSpans.every((span) => span.fg.equals(white))).toBe(true)
      expect(mutedSpans.every((span) => span.fg.equals(muted()))).toBe(true)
    }
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.loaded")
      && rowIsLoaded(view, "skills-panel.manual")
      && view.captureCharFrame().includes("1 more"))
    const more = view.renderer.root.findDescendantById("skills-panel.more")!
    await view.mockMouse.click(more.x + 1, more.y)
    await view.waitForFrame((frame) => !frame.includes("1 more"))
    expect(order()).toEqual(["loaded", "manual", "visible", "shared", "denied", "missing"])
    for (const id of ["denied", "missing"]) expectRowColors(id)
    expectRowColors("manual")
    expect(spans("loaded").some((span) => span.text.includes("Zulu") && span.fg.equals(white))).toBe(true)
    expect(spans("shared").some((span) => span.text.includes("Shared") && span.fg.equals(white))).toBe(true)
    for (const skill of skills) expect(view.renderer.root.findDescendantById(`skills-panel.${skill.id}.tokens`)).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    setMuted(RGBA.fromHex("#6f767e"))
    await view.flush()
    for (const id of ["denied", "missing"]) expectRowColors(id)
    expectRowColors("manual")
    setPermissions([{ action: "skill", resource: "denied", effect: "ask" }])
    await view.flush()
    expect(order()).toEqual(["loaded", "manual", "denied", "visible", "shared", "missing"])
    expect(spans("denied").some((span) => span.text.includes("A denied") && span.fg.equals(white))).toBe(true)
    expect(rowIsLoaded(view, "skills-panel.loaded")).toBe(true)
    setScope("loaded")
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.loaded") && view.renderer.root.findDescendantById("skills-panel.visible") === undefined)
    expect(order()).toEqual(["loaded", "manual"])
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("2")
    expectRowColors("manual")
    setScope("model")
    await waitUntil(view, () => rowIsLoaded(view, "skills-panel.loaded") && rowIsIdle(view, "skills-panel.visible"))
    expect(order()).toEqual(["loaded", "manual", "denied", "visible", "shared"])
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("5")
    for (const skill of skills) expect(view.renderer.root.findDescendantById(`skills-panel.${skill.id}.tokens`)).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain(" est.")
    expect(view.captureCharFrame()).not.toContain("~")
    expectRowColors("manual")
  }, { width: 100 })
})

test("grouped settings keep values aligned and keyboard selection visible in short terminals", async () => {
  await withSider(makeContext(), async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("model-visible"))
    for (const key of ["switch", "scope", "visibleSkills", "preview", "mention"]) {
      const row = view.renderer.root.findDescendantById(`skills-sider.${key}`)!
      const [label, value] = row.getChildren()
      expect(value.x).toBeGreaterThanOrEqual(label.x + label.width + 1)
      expect(row.height).toBe(1)
      expect(value.x + value.width).toBeLessThanOrEqual(39)
    }
    view.mockInput.pressKey("HOME")
    view.mockInput.pressArrow("down")
    view.mockInput.pressArrow("right")
    await view.waitForFrame((frame) => /Display scope\s+registered/.test(frame))
    const scopeRow = view.renderer.root.findDescendantById("skills-sider.scope")!
    const [scopeLabel, scopeValue] = scopeRow.getChildren()
    expect(scopeValue.x).toBeGreaterThanOrEqual(scopeLabel.x + scopeLabel.width + 1)
    expect(scopeValue.x + scopeValue.width).toBeLessThanOrEqual(39)
    expect(scopeRow.height).toBe(1)
    await view.mockMouse.click(scopeValue.x + scopeValue.width - 2, scopeRow.y)
    await view.waitForFrame((frame) => /Display scope\s+loaded-only/.test(frame))
    const [scopeLabelAgain, scopeValueAgain] = scopeRow.getChildren()
    expect(scopeValueAgain.x).toBeGreaterThanOrEqual(scopeLabelAgain.x + scopeLabelAgain.width + 1)
    expect(scopeValueAgain.x + scopeValueAgain.width).toBeLessThanOrEqual(39)
    expect(scopeRow.height).toBe(1)
    view.mockInput.pressKey("END")
    await view.waitForFrame((frame) => /Insert @mention\s+right-click/.test(frame))
    view.mockInput.pressArrow("down")
    await view.waitForFrame((frame) => frame.includes("Sidebar Display") && /Show sidebar\s+on/.test(frame))
    expect(view.captureCharFrame()).not.toContain("Search")
    expect(host.draft.skills).toEqual([])
    await host.escape()
    await view.waitForFrame((frame) => frame.includes("No skills loaded"))
    expect(host.submits()).toBe(0)
  }, { width: 40, height: 14 })
})

test.each(["listing", "off"] as const)("legacy %s token setting renders no sidebar token column or meta while rows stay clear of the absolute scrollbar", async (token) => {
  const visible = { id: "long-id-" + "x".repeat(50), name: "Shared", description: "A", path: "/builtin/test.md", content: "x".repeat(512) }
  const hidden = { id: "manual", name: "Shared", description: "Manual", autoinvoke: false, content: "y".repeat(5200) }
  const [skills, setSkills] = createSignal([visible])
  let render!: (input: { sessionID: string }) => any
  let scroll!: ScrollBoxRenderable
  const context = makeContext({ skills, settings: { token }, slot: (claim) => { render = claim.render; return () => {} } })
  const cleanup = plugin.setup!(context) as () => void
  const view = await testRender(() => <box width="100%" height="100%" paddingX={2}>
    <scrollbox ref={(value) => { scroll = value; value.verticalScrollBar.resetVisibilityControl() }}
      horizontalScrollbarOptions={{ visible: false }} verticalScrollbarOptions={{ position: "absolute", right: 0, top: 0, width: 1, height: "100%" }}>
      {createComponent(render, { sessionID: "session-1" })}
      <box height={skills().length > 1 ? 20 : 0} />
    </scrollbox>
  </box>, { width: 42, height: 12 })
  try {
    const tokenId = `skills-panel.${visible.id}.tokens`
    await view.waitForFrame((frame) => frame.includes("Shared") && frame.includes("core"))
    expect(view.renderer.root.findDescendantById(tokenId)).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain("~")
    expect(scroll.verticalScrollBar.visible).toBe(false)
    setSkills([visible, hidden])
    context.data.location.skill.invalidate(context.location)
    await context.data.location.skill.sync(context.location)
    await view.flush()
    expect(scroll.verticalScrollBar.visible).toBe(true)
    expect(view.captureCharFrame()).not.toContain("manual") // Hidden, not loaded: not displayed.
    for (const width of [42, 30, 26]) {
      view.resize(width, 12)
      await view.flush()
      const row = view.renderer.root.findDescendantById(`skills-panel.${visible.id}`)!
      expect(row.x + row.width).toBeLessThanOrEqual(scroll.verticalScrollBar.x)
      expect(row.height).toBe(1)
      const line = view.captureCharFrame().split("\n")[row.y]
      const text = line.slice(row.x, row.x + row.width).trim()
      expect(text).not.toContain("~")
      expect(text).toContain("Shared")
      expect(view.renderer.root.findDescendantById(tokenId)).toBeUndefined()
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      expect(view.captureCharFrame()).not.toContain(" est.")
    }
  } finally { cleanup(); view.renderer.destroy() }
})

test("legacy meta and token settings render nothing across scopes, loads and registered updates", async () => {
  let catalog = [
    { id: "one", name: "Shared", description: "One", path: "/builtin/one.md", content: "x".repeat(512) },
    { id: "manual", name: "Shared", description: "Manual", autoinvoke: false, path: "/builtin/manual.md", content: "y".repeat(5200) },
  ]
  const [messages, setMessages] = createSignal<any[]>([])
  const context = makeContext({ skills: () => catalog, messages, settings: { token: "listing", state: "on" } })
  await withSider(context, async (view, host) => {
    const noMetaOrTokens = () => {
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      for (const id of ["one", "manual"]) {
        expect(view.renderer.root.findDescendantById(`skills-panel.${id}.tokens`)).toBeUndefined()
      }
      expect(view.captureCharFrame()).not.toContain(" est.")
      expect(view.captureCharFrame()).not.toContain("~")
    }
    await view.waitForFrame((frame) => frame.includes("Shared") && frame.includes("core"))
    expect(view.renderer.root.findDescendantById("skills-panel.manual")).toBeUndefined() // hidden manual excluded by model scope
    noMetaOrTokens()
    await host.change("scope") // model -> registered
    await waitUntil(view, () => view.renderer.root.findDescendantById("skills-panel.manual") !== undefined)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("2")
    noMetaOrTokens()
    setMessages([{ type: "skill", skill: "manual" }])
    await host.change("scope") // registered -> loaded
    await waitUntil(view, () => view.renderer.root.findDescendantById("skills-panel.manual") !== undefined
      && view.renderer.root.findDescendantById("skills-panel.one") === undefined)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("1")
    noMetaOrTokens()
    catalog = [{ ...catalog[1], content: "z".repeat(800) }]
    context.data.location.skill.invalidate(context.location)
    await context.data.location.skill.sync(context.location)
    await view.flush()
    expect(view.renderer.root.findDescendantById("skills-panel.manual")).toBeDefined()
    noMetaOrTokens()
    catalog = []
    context.data.location.skill.invalidate(context.location)
    await context.data.location.skill.sync(context.location)
    await view.waitForFrame((frame) => frame.includes("manual")) // definition gone: ID-only row remains
    noMetaOrTokens()
    setMessages([...messages(), { id: "compact", type: "compaction", status: "completed" }])
    await view.waitForFrame((frame) => frame.includes("No skills loaded"))
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("0")
    noMetaOrTokens()
  })
})

test("registered scope lists hidden rows without token columns and loaded scope stays empty until a load", async () => {
  const visible = [
    { id: "one", name: "One", description: "First", path: "/builtin/one.md", content: "Body one" },
    { id: "two", name: "Two", description: "Second", path: "/builtin/two.md", content: "Body two" },
  ]
  const hidden = { id: "hidden", name: "Hidden", description: "Manual", autoinvoke: false, path: "/builtin/manual.md", content: "Manual body" }
  const context = makeContext({ skills: () => [...visible, hidden], settings: { token: "listing", scope: "registered" } })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• Hidden") && frame.includes("• One") && frame.includes("• Two"))
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    for (const skill of [...visible, hidden]) {
      expect(view.renderer.root.findDescendantById(`skills-panel.${skill.id}.tokens`)).toBeUndefined()
    }
    expect(view.captureCharFrame()).not.toContain(" est.")
    expect(view.captureCharFrame()).not.toContain("~")
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("3")
    await host.change("scope") // registered -> loaded-only; no actual loads
    await view.waitForFrame((frame) => frame.includes("No skills loaded"))
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("0")
    expect(host.draft.skills).toEqual([])
    expect(host.submits()).toBe(0)
    expect(host.prompt.plainText).toBe("keep @file ")
  })
})

test.each(["metadata", "instructions", "loaded-total", "off", "load-delta"])("legacy settings token mode %s migrates to list entry without resetting other settings and shows no removed options", async (legacy) => {
  const [legacyStore, setLegacyStore] = createStore<any>({ switch: "on", scope: "registered", token: legacy, state: "off", preview: "left-click", mention: "right-click" })
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One", path: "/builtin/one.md", content: "Body" }],
    // Deliberately no settingsVersion: exercises the one-time legacy v1 migration.
    storage: { store: () => [legacyStore, async (mutation: (draft: any) => void) => { setLegacyStore(produce(mutation)) }] },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    expect(view.captureCharFrame()).toMatch(/Display scope\s+registered/)
    expect(view.captureCharFrame()).not.toContain("Token estimation")
    expect(view.captureCharFrame()).not.toContain("Header counts")
    expect(view.renderer.root.findDescendantById("skills-sider.token")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-sider.state")).toBeUndefined()
    expect(host.submits()).toBe(0)
    expect(legacyStore.settingsVersion).toBe(CURRENT_SETTINGS_VERSION)
    expect(legacyStore.token).toBe("listing")
    expect(legacyStore.scope).toBe("registered")
    expect(legacyStore.state).toBe("off")
    expect(legacyStore.preview).toBe("left-click")
    expect(legacyStore.mention).toBe("right-click")
  })
})

test("sidebar rows never trigger path samples; the preview shares async samples without loading or sending", async () => {
  const pending = Promise.withResolvers<any>()
  const calls: any[] = []
  const skill = { id: "sample", name: "Sample", description: "", path: "/server/skills/sample/SKILL.md", content: "Registered body." }
  const location = { directory: "/server/project", workspaceID: "remote" }
  const context = makeContext({
    skills: () => [skill], session: () => ({ agent: "build", location }),
    fileList: (input) => { calls.push(input); return pending.promise },
  })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• Sample"))
    expect(calls).toEqual([])
    expect(view.renderer.root.findDescendantById("skills-panel.sample.tokens")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    await clickNode(view, "skills-panel.sample")
    await waitForMarkdown(view)
    expect(calls).toEqual([{ location, path: "/server/skills/sample" }])
    expect(view.captureCharFrame()).toContain("load cost - · total cost -")
    pending.resolve({ location, data: [
      { type: "file", path: "../skills/sample/SKILL.md" },
      { type: "file", path: "../skills/sample/scripts-not-read.ts" },
    ] })
    const sampled = { ...skill, fileSamples: ["/server/skills/sample/scripts-not-read.ts"] }
    const load = tokenLabel(estimateSkillTokens(sampled, "load-delta"))
    const total = tokenLabel(estimateSkillTokens(sampled, "loaded-total"))
    await view.waitForFrame((frame) => frame.includes(`load cost ${load} · total cost ${total}`))
    expect(view.captureCharFrame()).toContain("stats: chars 16")
    expect(view.captureCharFrame()).not.toContain("size:")
    await host.escape()
    await view.flush()
    expect(view.renderer.root.findDescendantById("skills-panel.sample.tokens")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.captureCharFrame()).toContain("• Sample")
    expect(view.captureCharFrame()).not.toContain(" est.")
    expect(calls).toEqual([{ location, path: "/server/skills/sample" }])
    expect(host.draft.skills).toEqual([])
    expect(host.submits()).toBe(0)
    expect(host.prompt.plainText).toBe("keep @file ")
  }, { width: 120 })
})

test("sidebar never fetches path samples for legacy token settings; preview samples stay location-isolated, clear on skill updates and discard late reads after cleanup", async () => {
  const requests = Array.from({ length: 4 }, () => Promise.withResolvers<any>())
  const events = new Map<string, (event: any) => void>()
  const calls: any[] = []
  const [workspaceID, setWorkspaceID] = createSignal("a")
  const skill = { id: "sample", name: "Sample", description: "", path: "/server/skills/sample/SKILL.md", content: "Body" }
  const location = () => ({ directory: "/server/project", workspaceID: workspaceID() })
  const context = makeContext({
    skills: () => [skill], session: () => ({ agent: "build", location: location() }),
    settings: { token: "listing" },
    fileList: (input) => { calls.push(input); return requests[calls.length - 1].promise },
  })
  // Wire raw listeners so the host-side mock does not itself invalidate on skill.updated.
  context.data.on = ((name: string, callback: (event: any) => void) => {
    events.set(name, callback)
    return () => { events.delete(name) }
  }) as typeof context.data.on
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• Sample"))
    expect(view.renderer.root.findDescendantById("skills-panel.sample.tokens")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain("~")
    expect(calls).toEqual([])
    await clickNode(view, "skills-panel.sample")
    await view.waitFor(() => calls.length === 1)
    expect(view.captureCharFrame()).toContain("load cost - · total cost -")
    await host.escape()
    await view.flush()
    setWorkspaceID("b")
    await view.flush()
    await clickNode(view, "skills-panel.sample")
    await view.waitFor(() => calls.length === 2)
    const bFile = "/server/skills/sample/b-long-reference-name.md"
    requests[1].resolve({ location: location(), data: [{ type: "file", path: bFile }] })
    const bSample = { ...skill, fileSamples: [bFile] }
    const loadLabel = tokenLabel(estimateSkillTokens(bSample, "load-delta"))
    const totalLabel = tokenLabel(estimateSkillTokens(bSample, "loaded-total"))
    await view.waitForFrame((frame) => frame.includes(`load cost ${loadLabel}`) && frame.includes(`total cost ${totalLabel}`))
    requests[0].resolve({ location: { directory: "/server/project", workspaceID: "a" }, data: [] })
    await view.flush()
    expect(view.captureCharFrame()).toContain(`load cost ${loadLabel}`)
    const invalidateSpy = spyOn(context.data.location.skill, "invalidate")
    const syncSpy = spyOn(context.data.location.skill, "sync")
    const invalidateBefore = invalidateSpy.mock.calls.length
    const syncBefore = syncSpy.mock.calls.length
    events.get("skill.updated")!({ location: location(), data: {} })
    await view.waitForFrame((frame) => frame.includes("load cost - · total cost -"))
    expect(invalidateSpy.mock.calls.length).toBe(invalidateBefore)
    expect(syncSpy.mock.calls.length).toBeGreaterThan(syncBefore)
    expect(calls.length).toBe(2)
    expect(view.renderer.root.findDescendantById("skills-panel.sample.tokens")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    await host.escape()
    await view.flush()
    await clickNode(view, "skills-panel.sample")
    await view.waitFor(() => calls.length === 3)
    // Cleanup aborts the still-pending recursive read: no request for the child follows.
    host.cleanup()
    requests[2].resolve({ location: location(), data: [{ type: "directory", path: "/server/skills/sample/not-read" }] })
    await Bun.sleep(0)
    expect(calls.length).toBe(3)
  }, { width: 120 })
})

test.each(["right-click", "middle-click"] as const)("native %s mention never renders the transient skill picker, even when its filter is delayed", async (mention) => {
  const [ready, setReady] = createSignal(false)
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }], settings: { mention } })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• One"))
    const recorder = new TestRecorder(view.renderer)
    recorder.rec()
    try {
      await clickNode(view, "skills-panel.one", mention === "middle-click" ? 1 : 2)
      await view.waitFor(() => host.draft.skills.length === 1)
      await view.flush()
      expect(recorder.recordedFrames.length).toBeGreaterThan(0)
      expect(recorder.recordedFrames.some(({ frame }) => frame.includes("Native skills") || frame.includes("Loading native skills"))).toBe(false)
      expect(host.prompt.plainText).toBe("@one keep @file ")
      expect(host.draft.files).toEqual([{ uri: "file:///keep.txt" }])
      expect(view.captureCharFrame()).toContain("• One")
      expect(host.submits()).toBe(0)
    } finally { recorder.stop() }
  }, { nativeReady: ready, onNativeOpen: () => { setTimeout(() => setReady(true), 35) } })
})

test("cancelled native mention releases the frame wait without inserting or sending", async () => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• One"))
    await clickNode(view, "skills-panel.one", 2)
    await view.waitFor(() => context.renderer.currentFocusedEditor === host.prompt)
    await view.flush()
    expect(host.dispatches).toEqual(["prompt.skills"])
    expect(view.renderer.listenerCount(CliRenderEvents.FOCUSED_EDITOR)).toBe(0)
    expect(host.draft.skills).toEqual([])
    expect(host.prompt.plainText).toBe("keep @file ")
    expect(host.submits()).toBe(0)
  }, { nativeReady: false, onNativeOpen: () => { setTimeout(() => context.ui.dialog.clear(), 35) } })
})

test("Skills Sidebar settings persist across sessions and restarts without saving collapse state", async () => {
  const directory = mkdtempSync(join(tmpdir(), "skills-settings-"))
  const [sessionID, setSessionID] = createSignal("session-1")
  const expected = { switch: "off", scope: "registered", visibleSkills: 11, token: "listing", state: "on", preview: "middle-click", mention: "off", settingsVersion: 2 }
  const terminal = () => makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    session: (id) => ({ agent: "build", location: { directory: id } }),
    storage: {
      store: (key: string, options: { initial: object }) => {
        const file = join(directory, `${key}.json`)
        const load = () => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : structuredClone(options.initial)
        const [state, setState] = createStore(load())
        return [state, async (update: (draft: object) => void) => {
          await Promise.resolve() // Host storage publishes reactive state after the durable commit.
          const draft = load()
          update(draft)
          writeFileSync(file, JSON.stringify(draft))
          setState(draft)
        }]
      },
    },
  })
  try {
    await withSider(terminal(), async (view, host) => {
      await view.waitForFrame((frame) => frame.includes("• One"))
      expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      await host.change("scope")
      await host.change("visibleSkills")
      await host.change("preview")
      await host.change("mention")
      await host.change("switch")
      await view.flush()
      expect(view.captureCharFrame()).not.toContain("SKILL ")
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill")).toBeUndefined()
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-mcp")).toBeDefined()
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.manage")).toBeDefined()
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
      setSessionID("session-2")
      await view.flush()
      host.open()
      await view.waitForFrame((frame) => /Show sidebar\s+off/.test(frame) && /Display scope\s+registered/.test(frame))
      expect(view.captureCharFrame()).toMatch(/Visible skills\s+11/)
      expect(view.captureCharFrame()).toMatch(/Skill overview\s+middle-click/)
      expect(view.captureCharFrame()).not.toMatch(/Token estimation|Header counts/)
      expect(host.draft.skills).toEqual([])
      expect(host.submits()).toBe(0)
      expect(JSON.parse(readFileSync(join(directory, "settings.json"), "utf8"))).toEqual(expected)
      // A fresh disk value, not yet reflected in this TUI, must survive an unrelated update.
      writeFileSync(join(directory, "settings.json"), JSON.stringify({ ...expected, scope: "loaded" }))
      await host.escape()
      await host.change("preview")
      expected.preview = "right-click"
      expected.scope = "loaded"
      expect(JSON.parse(readFileSync(join(directory, "settings.json"), "utf8"))).toEqual(expected)
    }, { sessionID })
    await withSider(terminal(), async (view, host) => {
      host.open()
      await view.waitForFrame((frame) => /Display scope\s+loaded-only/.test(frame))
      for (const pattern of [/Show sidebar\s+off/, /Visible skills\s+11/, /Skill overview\s+right-click/, /Insert @mention\s+off/]) {
        expect(view.captureCharFrame()).toMatch(pattern)
      }
      expect(view.captureCharFrame()).not.toMatch(/Token estimation|Header counts/)
      expect(view.renderer.root.findDescendantById("skills-sider.token")).toBeUndefined()
      expect(view.renderer.root.findDescendantById("skills-sider.state")).toBeUndefined()
      await host.escape()
      await host.change("switch")
      await view.waitForFrame((frame) => frame.includes("SKILL ") && frame.includes("MCP  0"))
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill")).toBeDefined()
      expect(view.renderer.root.findDescendantById("skills-panel.one")).toBeUndefined()
      await clickNode(view, "mcp-skill-bar.tab-skill")
      await view.waitForFrame((frame) => frame.includes("No skills loaded"))
      expect(view.captureCharFrame()).not.toContain("No MCP servers configured")
      // The persisted scope stays loaded-only and legacy token/state fields no longer surface in the sidebar.
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      expect(view.captureCharFrame()).not.toContain(" est.")
    }, { sessionID })
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test("failed durable settings writes are reported and keep the previous valid settings", async () => {
  const toasts: any[] = []
  const context = makeContext({
    toastShow: (toast) => toasts.push(toast),
    storage: { store: (_key: string, options: { initial: object }) => [
      createStore(options.initial)[0], async () => { throw new Error("disk full") },
    ] },
  })
  await withSider(context, async (view, host) => {
    await host.change("scope")
    await view.waitFor(() => toasts.length === 1)
    expect(toasts[0].message).toContain("disk full")
    host.open()
    await view.waitForFrame((frame) => /Display scope\s+model-visible/.test(frame))
    expect(view.captureCharFrame()).not.toContain("Button conflict")
  })
})

test("durable settings reject mouse conflicts against the latest values from another TUI", async () => {
  let saved: Record<string, unknown> = {}
  const toasts: any[] = []
  const context = makeContext({
    toastShow: (toast) => toasts.push(toast),
    storage: { store: (_key: string, options: { initial: object }) => {
      saved = structuredClone(options.initial) as Record<string, unknown>
      const [state, setState] = createStore({ ...saved })
      return [state, async (update: (draft: object) => void) => {
        const draft = { ...saved }
        update(draft)
        saved = draft
        setState(draft)
      }]
    } },
  })
  await withSider(context, async (view, host) => {
    // Another terminal saves a valid pair before this TUI receives its refresh.
    saved = { ...saved, preview: "off", mention: "middle-click" }
    await host.change("preview") // Cached left-click -> middle-click now conflicts on disk.
    await view.waitFor(() => toasts.length === 1)
    expect(toasts[0].message).toContain("Mouse button conflict")
    expect(saved).toMatchObject({ preview: "off", mention: "middle-click" })
  })
})

test("legacy durable displayMode is retained as scope when new settings are first changed", async () => {
  const [legacyStore, setLegacyStore] = createStore<any>({
    switch: "on", displayMode: "registered", preview: "left-click", mention: "right-click", token: "metadata", state: "on",
  })
  const context = makeContext({
    storage: { store: () => [legacyStore, async (update: (draft: any) => void) => { setLegacyStore(produce(update)) }] },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => /Display scope\s+registered/.test(frame) && /Skill overview\s+left-click/.test(frame))
    expect(view.captureCharFrame()).not.toMatch(/Token estimation|Header counts/)
    await host.escape()
    await host.change("preview")
    host.open()
    await view.waitForFrame((frame) => /Display scope\s+registered/.test(frame) && /Insert @mention\s+right-click/.test(frame) && /Skill overview\s+middle-click/.test(frame))
    expect(legacyStore.settingsVersion).toBe(CURRENT_SETTINGS_VERSION)
    expect(legacyStore.scope).toBe("registered")
    expect(legacyStore.token).toBe("listing")
    expect(legacyStore.preview).toBe("middle-click")
    expect(host.submits()).toBe(0)
  })
})

test("mention of a loaded ID removed from the registry warns without inventing an attachment", async () => {
  const toasts: any[] = []
  const context = makeContext({
    skills: () => [], messages: () => [{ type: "skill", skill: "removed" }],
    toastShow: (toast) => toasts.push(toast),
  })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => normalizeDots(frame).includes("• removed"))
    await clickNode(view, "skills-panel.removed", 2)
    expect(toasts[0]?.message).toBe("Skill is no longer registered")
    expect(host.draft.skills).toEqual([])
    expect(host.dispatches).not.toContain("prompt.skills")
    expect(host.submits()).toBe(0)
  })
})

test("sidebar mention does not inject into a shell prompt and unload cancels a pending native picker", async () => {
  const toasts: any[] = []
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }], toastShow: (toast) => toasts.push(toast) })
  await withSider(context, async (view, host) => {
    await clickNode(view, "skills-panel.one", 2)
    await view.waitFor(() => toasts.length > 0)
    expect(toasts[0].message).toBe("Prompt busy; try again")
    expect(host.draft.skills).toEqual([])
    expect(host.prompt.plainText).toBe("keep @file ")
    expect(host.dispatches).not.toContain("prompt.skills")
  }, { shell: true })
  let cancel = () => {}
  await withSider(makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] }), async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• One"))
    cancel = () => {
      expect(view.renderer.listenerCount(CliRenderEvents.FOCUSED_EDITOR)).toBeGreaterThan(0)
      host.cleanup()
    }
    await clickNode(view, "skills-panel.one", 2)
    await view.flush()
    expect(view.renderer.listenerCount(CliRenderEvents.FOCUSED_EDITOR)).toBe(0)
    expect(host.draft.skills).toEqual([])
    expect(host.submits()).toBe(0)
  }, { nativeReady: false, onNativeOpen: () => queueMicrotask(cancel) })
})

test("sidebar mention does not select an obsolete native index when the registry changes", async () => {
  const [ready, setReady] = createSignal(false)
  const toasts: any[] = []
  let skills = [{ id: "old", name: "Old", description: "Old" }]
  const context = makeContext({ skills: () => skills, toastShow: (toast) => toasts.push(toast) })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• Old"))
    await clickNode(view, "skills-panel.old", 2)
    await view.waitFor(() => toasts.length === 1)
    expect(toasts[0].message).toBe("Skills changed; pick the skill again")
    expect(host.dispatches).toEqual(["prompt.skills"])
    expect(host.draft.skills).toEqual([])
    expect(host.prompt.plainText).toBe("keep @file ")
    expect(host.submits()).toBe(0)
  }, { nativeReady: ready, onNativeOpen: () => {
    queueMicrotask(async () => {
      skills = [{ id: "new", name: "New", description: "New" }]
      context.data.location.skill.invalidate(context.location)
      await context.data.location.skill.sync(context.location)
      setReady(true)
    })
  } })
})

test("Skills Sidebar settings remain available on home without skills or an agent", async () => {
  const pending = Promise.withResolvers<void>()
  const context = makeContext({ skills: () => [], agents: () => [], skillSync: () => pending.promise })
  const [location, setLocation] = createSignal(context.location)
  Object.defineProperty(context, "location", { get: location })
  Object.assign(context.ui.router, { current: () => ({ type: "home" }) })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    expect(view.captureCharFrame()).not.toContain("Agent unavailable")
    expect(view.captureCharFrame()).not.toContain("Loading skills")
    setLocation({ directory: "project-two" })
    view.mockInput.pressArrow("down")
    view.mockInput.pressEnter()
    await view.waitForFrame((frame) => /Display scope\s+registered/.test(frame))
    await host.escape()
    host.open()
    await view.waitForFrame((frame) => /Display scope\s+registered/.test(frame))
    expect(context.renderer.currentFocusedEditor).toBeNull()
    expect(host.submits()).toBe(0)
  })
  pending.resolve()
})

test.each(["left-click", "middle-click", "right-click", "off"] as const)("sidebar preview obeys %s and never mentions, loads or sends", async (preview) => {
  const skill = { id: "review", name: "Review", description: "Review code", content: "Preview Markdown." }
  const before = JSON.stringify(skill)
  const context = makeContext({ skills: () => [skill], settings: { preview, mention: "off" } })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("• Review"))
    for (const button of [0, 1, 2] as const) {
      await pressNode(view, "skills-panel.review", button)
      expect(view.captureCharFrame()).not.toContain("Preview Markdown.")
      await releaseNode(view, "skills-panel.review", button)
      if ((button === 0 && preview === "left-click") || (button === 1 && preview === "middle-click") || (button === 2 && preview === "right-click")) {
        await waitForMarkdown(view)
        await view.waitForFrame((frame) => frame.includes("Preview Markdown."))
        expect(view.captureCharFrame()).toContain("path: -")
        expect(view.captureCharFrame()).toContain("stats:")
        await host.escape()
      } else expect(view.captureCharFrame()).toContain("• Review")
    }
    expect(host.draft.skills).toEqual([])
    expect(host.prompt.plainText).toBe("keep @file ")
    expect(host.dispatches).not.toContain("prompt.skills")
    expect(host.submits()).toBe(0)
    expect(JSON.stringify(skill)).toBe(before)
  })
})

test.each(["left-click", "middle-click", "right-click", "off"] as const)("sidebar mention obeys %s and uses native attachments without sending", async (mention) => {
  const skills = [
    { id: "z-manual", name: "Shared name", description: "Manual", autoinvoke: false, content: "Do not preview" },
    { id: "a-visible", name: "Shared name", description: "Visible", content: "Do not preview" },
  ]
  const before = JSON.stringify(skills)
  const context = makeContext({ skills: () => skills, settings: { preview: "off", mention } })
  await withSider(context, async (view, host) => {
    await host.change("scope")
    await view.waitForFrame((frame) => frame.includes("• Shared name"))
    host.prompt.cursorOffset = 5
    for (const button of [0, 1, 2] as const) {
      const count = host.draft.skills.length
      await pressNode(view, "skills-panel.z-manual", button)
      expect(host.draft.skills.length).toBe(count)
      await releaseNode(view, "skills-panel.z-manual", button)
      const expected = (button === 0 && mention === "left-click") || (button === 1 && mention === "middle-click") || (button === 2 && mention === "right-click")
      if (expected) await view.waitFor(() => host.draft.skills.length === 1)
      else expect(host.draft.skills.length).toBe(count)
    }
    if (mention !== "off") {
      expect(host.draft.skills).toEqual([{ id: "z-manual", mention: { start: 5, end: 14, text: "@z-manual" } }])
      expect(host.prompt.plainText).toBe("keep @z-manual @file ")
      const button = mention === "left-click" ? 0 : mention === "middle-click" ? 1 : 2
      await clickNode(view, "skills-panel.z-manual", button)
      await view.waitFor(() => host.dispatches.filter((id) => id === "dialog.select.submit").length === 2)
      expect(host.draft.skills.length).toBe(1)
      expect(host.prompt.plainText).toBe("keep @z-manual @file ")
      await clickNode(view, "skills-panel.a-visible", button)
      await view.waitFor(() => host.draft.skills.length === 2)
      expect(host.draft.skills[1].id).toBe("a-visible")
      expect(host.dispatches.slice(-4)).toEqual(["prompt.skills", "dialog.select.home", "dialog.select.next", "dialog.select.submit"])
    } else expect(host.prompt.plainText).toBe("keep @file ")
    expect(host.draft.files).toEqual([{ uri: "file:///keep.txt" }])
    await view.flush()
    const frame = view.captureCharFrame()
    expect(frame).toContain("SKILL  2")
    expect(frame).not.toContain("Do not preview")
    expect(host.submits()).toBe(0)
    expect(JSON.stringify(skills)).toBe(before)
  })
})


test("production defaults start collapsed on MCP; expanded SKILL shows only ten skills until expanded", async () => {
  const ids = ["skilla", "skillb", "skillc", "skilld", "skille", "skillf", "skillg", "skillh", "skilli", "skillj", "skillk", "skilll"]
  const skills = ids.map((id) => ({ id, name: id, description: id, content: "# " + id }))
  const production = makeContext({ useProductionDefaults: true, skills: () => skills })
  await withPanel(production, async (view) => {
    await view.waitForFrame((frame) => frame.includes("▶") && frame.includes("MCP  0") && frame.includes("SKILL  12"))
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▶")
    const frame = view.captureCharFrame()
    for (const id of ids) expect(frame).not.toContain(id)
    expect(frame).not.toContain("2 more")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((next) => next.includes("▼") && next.includes("No MCP servers configured"))
    expect(view.captureCharFrame()).not.toContain("skilla")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await view.waitForFrame((next) => next.includes("skilla") && next.includes("2 more"))
    const expandedFrame = view.captureCharFrame()
    for (const id of ids.slice(0, 10)) expect(expandedFrame).toContain(id)
    for (const id of ids.slice(10)) expect(expandedFrame).not.toContain(id)
    expect(expandedFrame).toContain("▸ 2 more")
  }, { width: 60, height: 18 })

  const expanded = makeContext({ skills: () => skills, prefs: { activeTab: "skill", collapsed: false } })
  await withPanel(expanded, async (view) => {
    await view.waitForFrame((frame) => frame.includes("skilla") && frame.includes("2 more"))
    let frame = view.captureCharFrame()
    for (const id of ids.slice(0, 10)) expect(frame).toContain(id)
    for (const id of ids.slice(10)) expect(frame).not.toContain(id)
    expect(frame).toContain("▸ 2 more")

    await clickNode(view, "skills-panel.more")
    await view.waitForFrame((next) => next.includes("skilll") && next.includes("Show less"))
    frame = view.captureCharFrame()
    for (const id of ids) expect(frame).toContain(id)
    expect(frame).toContain("▾ Show less")
    expect(frame.indexOf("skilla")).toBeLessThan(frame.indexOf("skilll"))

    await clickNode(view, "skills-panel.more", 2)
    await view.waitForFrame((next) => !next.includes("skilll") && next.includes("2 more"))
    frame = view.captureCharFrame()
    expect(frame).toContain("▸ 2 more")

    // Other buttons keep the old no-op behavior.
    await clickNode(view, "skills-panel.more", 1)
    expect(view.captureCharFrame()).toContain("▸ 2 more")
  }, { width: 60, height: 18 })
})

test("SKILL list defaults to 10 visible rows and follows visibleSkills changes live", async () => {
  const skills = Array.from({ length: 12 }, (_, index) => {
    const suffix = String(index).padStart(2, "0")
    return { id: `skill-${suffix}`, name: `Skill ${suffix}`, description: "Visible limit test", content: "" }
  })
  const rowIds = skills.map((skill) => `skills-panel.${skill.id}`)
  const [settingsState, setSettingsState] = createStore({
    ...defaultStoredSettings(),
    visibleSkills: 10,
  })
  const context = makeContext({
    skills: () => skills,
    prefs: { activeTab: "skill", collapsed: false },
    storage: {
      store: () => [settingsState, async (mutation: (draft: typeof settingsState) => void) => {
        setSettingsState(produce(mutation))
      }],
    },
  })
  await withPanel(context, async (view) => {
    const visibleCount = () => rowIds.filter((id) => view.renderer.root.findDescendantById(id) !== undefined).length
    const waitVisible = (count: number, moreText?: string) => waitUntil(view, () =>
      visibleCount() === count
      && (moreText === undefined
        ? view.renderer.root.findDescendantById("skills-panel.more") === undefined
        : view.renderer.root.findDescendantById("skills-panel.more") !== undefined && cell(view, "skills-panel.more") === moreText))

    await view.waitForFrame((frame) => frame.includes("Skill 00") && frame.includes("SKILL  12"))
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("12")
    await waitVisible(10, "▸ 2 more")
    expect(view.renderer.root.findDescendantById(rowIds[10])).toBeUndefined()
    expect(view.renderer.root.findDescendantById(rowIds[11])).toBeUndefined()

    await clickNode(view, "skills-panel.more")
    await waitVisible(12, "▾ Show less")
    await clickNode(view, "skills-panel.more")
    await waitVisible(10, "▸ 2 more")

    setSettingsState("visibleSkills", 5)
    await waitVisible(5, "▸ 7 more")
    expect(view.renderer.root.findDescendantById(rowIds[5])).toBeUndefined()

    // showAll=true keeps all rows visible until collapsed, and a limit at/above the list size removes the more row.
    await clickNode(view, "skills-panel.more")
    await waitVisible(12, "▾ Show less")
    setSettingsState("visibleSkills", 12)
    await waitVisible(12)
    setSettingsState("visibleSkills", 15)
    await waitVisible(12)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("12")

    // Non-positive and non-finite stored values fall back to the default 10.
    setSettingsState("visibleSkills", 0)
    await waitVisible(12, "▾ Show less")
    setSettingsState("visibleSkills", Number.NaN)
    await waitVisible(12, "▾ Show less")
    setSettingsState("visibleSkills", 10)
    await waitVisible(12, "▾ Show less")
    await clickNode(view, "skills-panel.more")
    await waitVisible(10, "▸ 2 more")
    setSettingsState("visibleSkills", 0)
    await waitVisible(10, "▸ 2 more")
    setSettingsState("visibleSkills", Number.NaN)
    await waitVisible(10, "▸ 2 more")
  }, { width: 60, height: 18 })
})

test("Visible skills setting sits in Sidebar Display and cycles all allowed values with arrow keys and Enter", async () => {
  const skills = Array.from({ length: 12 }, (_, index) => ({ id: `skill-${index}`, name: `Skill ${index}`, description: "x", content: "" }))
  const context = makeContext({ skills: () => skills })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("SKILL  12"))
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    const row = view.renderer.root.findDescendantById("skills-sider.visibleSkills")!
    const scopeRow = view.renderer.root.findDescendantById("skills-sider.scope")!
    const previewRow = view.renderer.root.findDescendantById("skills-sider.preview")!
    expect(row).toBeDefined()
    expect(scopeRow.y).toBeLessThan(row.y)
    expect(row.y).toBeLessThan(previewRow.y)
    expect(cell(view, "skills-sider.visibleSkills")).toContain("Visible skills")
    expect(cell(view, "skills-sider.visibleSkills")).toContain("10")

    view.mockInput.pressKey("HOME")
    view.mockInput.pressArrow("down")
    view.mockInput.pressArrow("down")
    const expectValue = async (value: string) => {
      await view.waitForFrame((frame) => new RegExp(`Visible skills\\s+${value}(\\s|$)`).test(frame))
    }
    view.mockInput.pressArrow("right")
    await expectValue("11")
    view.mockInput.pressArrow("left")
    await expectValue("10")
    view.mockInput.pressArrow("left")
    await expectValue("9")
    view.mockInput.pressArrow("right")
    await expectValue("10")
    view.mockInput.pressEnter()
    await expectValue("11")
    for (const value of ["12", "13", "14", "15", "5"]) {
      view.mockInput.pressArrow("right")
      await expectValue(value)
    }
    view.mockInput.pressArrow("left") // wrap backwards: 5 -> 15
    await expectValue("15")
    for (const value of ["14", "13", "12", "11", "10", "9", "8", "7", "6", "5"]) {
      view.mockInput.pressArrow("left")
      await expectValue(value)
    }
    await host.escape()
    await view.waitForFrame((frame) => frame.includes("7 more") && frame.includes("SKILL  12"))
    const visibleCount = () => skills.filter((skill) => view.renderer.root.findDescendantById(`skills-panel.${skill.id}`) !== undefined).length
    expect(visibleCount()).toBe(5)
    expect(view.captureCharFrame()).toContain("▸ 7 more")

    host.open()
    await view.waitForFrame((frame) => /Visible skills\s+5(\s|$)/.test(frame))
    view.mockInput.pressKey("HOME")
    view.mockInput.pressArrow("down")
    view.mockInput.pressArrow("down")
    for (const value of ["6", "7", "8", "9", "10"]) {
      view.mockInput.pressEnter()
      await expectValue(value)
    }
    await host.escape()
    await view.waitForFrame((frame) => frame.includes("2 more"))
    expect(visibleCount()).toBe(10)
  })
})

test("skills invoked in the active turn show a green braille spinner and pin first until the turn ends", async () => {
  const [rev, setRev] = createSignal(0)
  const messages: any[] = [
    { type: "user", text: "go" },
    { type: "assistant", content: [{ type: "tool", name: "skill", state: { status: "running", input: { id: "skillh" } } }] },
  ]
  const ids = ["skilla", "skillb", "skillc", "skilld", "skille", "skillf", "skillg", "skillh"]
  const skills = ids.map((id) => ({ id, name: id, description: id, content: "# " + id }))
  const context = makeContext({ skills: () => skills, messages: () => { rev(); return messages } })
  const green = RGBA.fromHex("#22c55e")
  context.theme.text.feedback.success.base = green
  await withPanel(context, async (view) => {
    const spansOf = () => {
      const node = view.renderer.root.findDescendantById("skills-panel.skillh")!
      return view.captureSpans().lines[node.y].spans
    }
    const dot = (list: any[]) => list.find((span) => isDotText(span.text))!.fg
    const nameColor = (list: any[]) => list.find((span) => span.text.includes("skillh"))!.fg
    await view.waitForFrame((frame) => frame.includes("skillh"))
    const firstRow = () => view.captureCharFrame().split(String.fromCharCode(10))[nodeOf(view, "skills-panel.skillh").y].trim()
    expect(SPINNER_FRAMES.some((frame) => firstRow().startsWith(`${frame} skillh`))).toBe(true)
    let spans = spansOf()
    expect(dot(spans).equals(green)).toBe(true)
    expect(nameColor(spans).equals(white)).toBe(true)

    messages[1] = {
      type: "assistant",
      content: [{ type: "tool", name: "skill", state: {
        status: "completed", input: { id: "skillh" },
        content: [{ type: "text", text: '<skill_content name="skillh">' }],
      } }],
    }
    setRev(1)
    await view.flush()
    await Bun.sleep(0)
    await view.flush()
    spans = spansOf()
    expect(dot(spans).equals(green)).toBe(true)
    expect(nameColor(spans).equals(white)).toBe(true)
    expect(SPINNER_FRAMES.some((frame) => firstRow().startsWith(`${frame} skillh`))).toBe(true)

    messages.push({ type: "idle" })
    setRev(2)
    await waitUntil(view, () => rowDotState(view, "skills-panel.skillh") === "used")
    spans = spansOf()
    expect(dot(spans).equals(RGBA.fromHex(USED_COLOR))).toBe(true)
    expect(nameColor(spans).equals(white)).toBe(true)
    expect(firstRow().startsWith(`• skillh`)).toBe(true)
  }, { width: 60, height: 16 })
})

test("MCP tab shows statuses, collapses via the merged header with only the settings store and opens no dialog", async () => {
  const stored = new Map<string, any>()
  const keys: string[] = []
  let dialogShows = 0
  const servers = [
    { name: "alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "needs_auth", error: "auth" } },
    { name: "delta", status: { status: "disabled" } },
    { name: "epsilon", status: { status: "pending" } },
  ]
  const context = makeContext({
    mcpServers: () => servers,
    prefs: { activeTab: "mcp", collapsed: false },
    dialogShow: () => { dialogShows++ },
    storage: {
      store: (key: string, options: { initial: object }) => {
        keys.push(key)
        if (!stored.has(key)) stored.set(key, structuredClone(options.initial))
        const [state, setState] = createStore(structuredClone(stored.get(key)))
        return [state, async (update: (draft: any) => void) => {
          const draft = structuredClone(stored.get(key))
          update(draft)
          stored.set(key, draft)
          setState(draft)
        }]
      },
    },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("MCP  5") && frame.includes("alpha") && frame.includes("Sign in"))
    const frame = view.captureCharFrame()
    expect(frame).toContain("MCP  5")
    expect(frame).toContain("SKILL  0")
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
    expect(frame).toContain("Connected")
    expect(frame).toContain("Error")
    expect(frame).toContain("Sign in")
    expect(frame).toContain("Disabled")
    expect(frame).toContain("Connecting")
    expect(keys).toEqual(["settings"])
    expect(stored.get("settings")).toBeDefined()

    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((next) => next.includes("▶"))
    expect(view.captureCharFrame()).not.toContain("alpha")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((next) => next.includes("▼") && next.includes("alpha"))
    const row = view.renderer.root.findDescendantById("mcp-panel.alpha")!
    await view.mockMouse.click(row.x + 1, row.y)
    await view.flush()
    expect(dialogShows).toBe(0)
  }, { width: 60, height: 20 })
})

test("clicking a failed or disabled MCP status link reconnects once while row clicks still dismiss its used marker", async () => {
  const [rev, setRev] = createSignal(0)
  const messages: any[] = [
    { type: "user", text: "go" },
    { type: "assistant", content: [{ type: "tool", name: "beta_ping", state: { status: "completed" } }] },
  ]
  const servers = [
    { name: "alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "needs_auth", error: "login" } },
    { name: "delta", status: { status: "disabled" } },
    { name: "epsilon", status: { status: "pending" } },
  ]
  const calls: any[] = []
  let release!: () => void
  const inFlight = new Promise<void>((resolve) => { release = resolve })
  const context = makeContext({
    mcpServers: () => { rev(); return [...servers] },
    messages: () => { rev(); return messages },
    prefs: { activeTab: "mcp", collapsed: false },
    mcpConnect: (input) => { calls.push(input); return inFlight },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "mcp-panel.beta") === "used" && view.captureCharFrame().includes("Error"))
    const status = (name: string) => view.renderer.root.findDescendantById(`mcp-panel.${name}.status`)!
    const clickStatus = async (name: string, button = 0) => {
      await view.mockMouse.click(status(name).x + 1, status(name).y, button)
      await view.flush()
    }
    // Connected, needs-auth and pending servers do not expose a reconnect link.
    for (const name of ["alpha", "gamma", "epsilon"]) await clickStatus(name)
    expect(calls).toEqual([])
    await clickStatus("beta", 2)
    expect(calls).toEqual([])

    await clickStatus("beta")
    expect(calls).toEqual([{ server: "beta", location: { directory: process.cwd() } }])
    // Clicking the status link does not dismiss the used marker, and stays guarded while pending.
    expect(rowDotState(view, "mcp-panel.beta")).toBe("used")
    await clickStatus("beta")
    expect(calls.length).toBe(1)

    release()
    await view.flush()
    const row = view.renderer.root.findDescendantById("mcp-panel.beta")!
    await view.mockMouse.click(row.x + 2, row.y, 0)
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.beta"))
    expect(calls.length).toBe(1)

    // Disconnected (disabled) servers reconnect from the same status link.
    await clickStatus("delta")
    expect(calls.length).toBe(2)
    expect(calls[1]).toEqual({ server: "delta", location: { directory: process.cwd() } })
  }, { width: 60, height: 20 })
})

test("the merged gear opens the manager dialog with large centered settings without folding or dispatching", async () => {
  const dispatches: string[] = []
  const dialogSetCalls: any[] = []
  let dialogShows = 0
  const servers = [
    { name: "alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "disabled" } },
  ]
  const context = makeContext({
    mcpServers: () => servers,
    prefs: { activeTab: "mcp", collapsed: false },
    keymap: { dispatch: (id: string) => { dispatches.push(id) } },
    dialogShow: () => { dialogShows++ },
    dialogSet: (options) => { dialogSetCalls.push(options) },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.includes("MCP  3"))
    const gear = () => view.renderer.root.findDescendantById("mcp-skill-bar.manage")!
    const clickGear = async (button = 0) => {
      await view.mockMouse.click(gear().x + 1, gear().y, button)
      await view.flush()
    }
    await clickGear()
    expect(dialogShows).toBe(1)
    expect(dialogSetCalls).toEqual([{ size: "large", centered: true }])
    expect((context as any).__dialogSetCalls).toEqual([{ size: "large", centered: true }])
    expect(dispatches).toEqual([])
    expect(view.captureCharFrame()).toContain("alpha")
    // Other buttons must not fire the icon action.
    await clickGear(2)
    expect(dialogShows).toBe(1)
    expect(dispatches).toEqual([])
    expect(view.captureCharFrame()).toContain("alpha")

    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(view.captureCharFrame()).not.toContain("alpha")
    expect(dialogShows).toBe(1)
    expect(dispatches).toEqual([])
  }, { width: 60, height: 16 })
})

test("a failed MCP reconnect click reports a toast and can be retried again", async () => {
  const servers = [{ name: "beta", status: { status: "failed", error: "boom" } }]
  const calls: any[] = []
  const toasts: any[] = []
  let failures = 1
  const context = makeContext({
    mcpServers: () => servers,
    prefs: { activeTab: "mcp", collapsed: false },
    toastShow: (options) => { toasts.push(options) },
    mcpConnect: async (input) => {
      calls.push(input)
      if (failures > 0) {
        failures--
        throw new Error("connect refused")
      }
    },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("Error"))
    const status = () => view.renderer.root.findDescendantById("mcp-panel.beta.status")!
    await view.mockMouse.click(status().x + 1, status().y, 0)
    await view.waitForFrame(() => toasts.length === 1)
    expect(toasts[0]).toMatchObject({ variant: "error", title: "MCP" })
    expect(toasts[0].message).toBe("Failed to reconnect MCP server beta: connect refused")
    expect(calls.length).toBe(1)

    await view.mockMouse.click(status().x + 1, status().y, 0)
    await view.waitForFrame(() => calls.length === 2)
    expect(toasts.length).toBe(1)
  }, { width: 60, height: 12 })
})

test("MCP used servers show a blue bullet, active calls take priority, and semantic name colors remain", async () => {
  const [rev, setRev] = createSignal(0)
  const messages: any[] = [
    { type: "assistant", content: [{ type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } }] },
  ]
  const servers = [{ name: "ide_index", status: { status: "connected" } }]
  const context = makeContext({ mcpServers: () => { rev(); return [...servers] }, messages: () => { rev(); return messages }, prefs: { activeTab: "mcp", collapsed: false } })
  const green = RGBA.fromHex("#22c55e")
  const error = RGBA.fromHex("#ff5555")
  const warning = RGBA.fromHex("#ffaa00")
  const usedBlue = RGBA.fromHex(USED_COLOR)
  context.theme.text.feedback.success.base = green
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "mcp-panel.ide_index") === "used" && view.captureCharFrame().includes("Connected"))
    const spansOf = () => {
      const node = view.renderer.root.findDescendantById("mcp-panel.ide_index")!
      return view.captureSpans().lines[node.y].spans
    }
    const dotSpan = () => spansOf().find((span) => isDotText(span.text))!
    const nameSpan = () => spansOf().find((span) => span.text.includes("ide_index"))!
    expect(dotSpan().text).toBe("•")
    expect(dotSpan().fg.equals(usedBlue)).toBe(true)
    expect(nameSpan().fg.equals(white)).toBe(true)

    // A running flattened tool name takes priority over the used blue bullet.
    messages.push({ type: "assistant", content: [{ type: "tool", name: "ide_index_ide_file_structure", state: { status: "running" } }] })
    setRev(1)
    await view.waitForFrame((frame) => SPINNER_FRAMES.some((char) => frame.includes(`${char} ide_index`)))
    expect(SPINNER_FRAMES.some((char) => dotSpan().text.includes(char))).toBe(true)
    expect(dotSpan().fg.equals(green)).toBe(true)
    expect(nameSpan().fg.equals(white)).toBe(true)

    messages[1] = { type: "assistant", content: [{ type: "tool", name: "ide_index_ide_file_structure", state: { status: "completed" } }] }
    setRev(2)
    await waitUntil(view, () => rowDotState(view, "mcp-panel.ide_index") === "used")
    expect(dotSpan().text).toBe("•")
    expect(dotSpan().fg.equals(usedBlue)).toBe(true)

    servers[0] = { name: "ide_index", status: { status: "failed", error: "down" } }
    setRev(3)
    await view.waitForFrame((frame) => frame.includes("Error"))
    expect(dotSpan().text).toBe("•")
    expect(dotSpan().fg.equals(usedBlue)).toBe(true)
    expect(nameSpan().fg.equals(error)).toBe(true)

    servers[0] = { name: "ide_index", status: { status: "needs_auth", error: "login" } }
    setRev(4)
    await view.waitForFrame((frame) => frame.includes("Sign in"))
    expect(dotSpan().text).toBe("•")
    expect(dotSpan().fg.equals(usedBlue)).toBe(true)
    expect(nameSpan().fg.equals(warning)).toBe(true)
  }, { width: 60, height: 16 })
})

test("used MCP blue bullets remain after the turn ends idle", async () => {
  const [rev, setRev] = createSignal(0)
  const messages: any[] = [
    {
      type: "assistant",
      content: [
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
        { type: "tool", name: "websearch_web_search_exa", state: { status: "running" } },
      ],
    },
  ]
  const servers = [
    { name: "pycharm", status: { status: "connected" } },
    { name: "websearch", status: { status: "connected" } },
  ]
  const context = makeContext({
    mcpServers: () => { rev(); return [...servers] },
    messages: () => { rev(); return messages },
    prefs: { activeTab: "mcp", collapsed: false },
  })
  const usedBlue = RGBA.fromHex(USED_COLOR)
  context.theme.text.feedback.success.base = RGBA.fromHex("#22c55e")
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used"
      && SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(`${char} websearch`)))
    const dotOf = (name: string) => {
      const node = view.renderer.root.findDescendantById(`mcp-panel.${name}`)!
      return view.captureSpans().lines[node.y].spans.find((span) => isDotText(span.text))!
    }
    expect(dotOf("pycharm").text).toBe("•")
    expect(dotOf("pycharm").fg.equals(usedBlue)).toBe(true)

    messages[0] = {
      type: "assistant",
      content: [
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
        { type: "tool", name: "websearch_web_search_exa", state: { status: "completed" } },
      ],
    }
    messages.push({ type: "idle" })
    setRev(1)
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used" && rowDotState(view, "mcp-panel.websearch") === "used")
    expect(view.captureCharFrame()).not.toMatch(new RegExp(`[${SPINNER_FRAMES.join("")}]`))
    expect(dotOf("pycharm").fg.equals(usedBlue)).toBe(true)
    expect(dotOf("websearch").fg.equals(usedBlue)).toBe(true)
  }, { width: 60, height: 16 })
})

test("MCP with zero, one or two servers follows the unified collapsed state", async () => {
  const [rev, setRev] = createSignal(0)
  const [servers, setServers] = createSignal([
    { name: "alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
  ])
  const context = makeContext({
    mcpServers: () => { rev(); return [...servers()] },
    prefs: { activeTab: "mcp", collapsed: false },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.includes("beta") && frame.includes("MCP  2"))
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(view.captureCharFrame()).not.toContain("alpha")

    // Adding a third server while collapsed keeps the unified panel closed.
    setServers([
      ...servers(),
      { name: "gamma", status: { status: "connected" } },
    ])
    setRev(1)
    await view.waitForFrame((frame) => frame.includes("MCP  3") && frame.includes("▶"))
    expect(view.captureCharFrame()).not.toContain("gamma")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("gamma") && frame.includes("alpha"))

    // Zero servers shares the same collapse affordance and empty state.
    setServers([])
    setRev(2)
    await view.waitForFrame((frame) => frame.includes("MCP  0") && frame.includes("No MCP servers configured"))
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▶"))
    expect(view.captureCharFrame()).not.toContain("No MCP servers configured")
  }, { width: 60, height: 16 })
})

test("MCP unused servers keep idle bulbs and failed/needs_auth semantic colors", async () => {
  const servers = [
    { name: "alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "needs_auth", error: "auth" } },
    { name: "delta", status: { status: "disabled" } },
  ]
  const context = makeContext({ mcpServers: () => servers, prefs: { activeTab: "mcp", collapsed: false } })
  const error = RGBA.fromHex("#ff5555")
  const warning = RGBA.fromHex("#ffaa00")
  const muted = RGBA.fromHex("#8b949e")
  context.theme.text.feedback.error.base = error
  context.theme.text.feedback.warning.base = warning
  context.theme.text.muted = muted
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("alpha") && frame.includes("delta"))
    const rowSpans = (name: string) => {
      const node = view.renderer.root.findDescendantById(`mcp-panel.${name}`)!
      return view.captureSpans().lines[node.y].spans
    }
    const dotOf = (name: string) => rowSpans(name).find((span) => isDotText(span.text))!
    const nameOf = (name: string) => rowSpans(name).find((span) => span.text.includes(name))!
    expect(dotOf("alpha").text.trim()).toBe("•")
    expect(dotOf("alpha").fg.equals(white)).toBe(true)
    expect(nameOf("alpha").fg.equals(white)).toBe(true)
    expect(dotOf("beta").text.trim()).toBe("•")
    expect(dotOf("beta").fg.equals(error)).toBe(true)
    expect(nameOf("beta").fg.equals(error)).toBe(true)
    expect(dotOf("gamma").text.trim()).toBe("•")
    expect(dotOf("gamma").fg.equals(warning)).toBe(true)
    expect(nameOf("gamma").fg.equals(warning)).toBe(true)
    expect(dotOf("delta").text.trim()).toBe("•")
    expect(dotOf("delta").fg.equals(muted)).toBe(true)
    expect(nameOf("delta").fg.equals(white)).toBe(true)
  }, { width: 60, height: 16 })
})

test("the single merged bar switches content between MCP and SKILL by activeTab", async () => {
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "Alpha", description: "Visible" }],
    mcpServers: () => [{ name: "srv", status: { status: "connected" } }],
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("Alpha"))
    expect(view.captureCharFrame()).toContain("MCP  1")
    expect(view.captureCharFrame()).toContain("SKILL  1")
    expect(view.captureCharFrame()).not.toContain("srv")
    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await view.waitForFrame((frame) => frame.includes("srv") && !frame.includes("Alpha"))
    expect(view.captureCharFrame()).toContain("MCP  1")
    expect(view.captureCharFrame()).toContain("SKILL  1")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await view.waitForFrame((frame) => frame.includes("Alpha") && !frame.includes("srv"))
  }, { width: 60, height: 16 })
})

test("activity spinner animates while active and clears its 100ms timer when idle or unmounted", async () => {
  const intervals: { id: any; cleared: boolean }[] = []
  const originalSetInterval = globalThis.setInterval
  const originalClearInterval = globalThis.clearInterval
  globalThis.setInterval = ((handler: any, timeout?: number, ...args: any[]) => {
    const id = originalSetInterval(handler, timeout, ...args)
    if (timeout === SPINNER_INTERVAL_MS) intervals.push({ id, cleared: false })
    return id
  }) as typeof setInterval
  globalThis.clearInterval = ((id: any) => {
    for (const item of intervals) if (item.id === id) item.cleared = true
    return originalClearInterval(id)
  }) as typeof clearInterval
  try {
    const [active, setActive] = createSignal(true)
    const view = await testRender(() => (
      <ActivityIndicator active={active} color={() => RGBA.fromHex("#22c55e")} />
    ), { width: 10, height: 1 })
    try {
      await view.waitForFrame((frame) => SPINNER_FRAMES.some((char) => frame.includes(char)))
      expect(intervals.length).toBe(1)
      expect(intervals[0].cleared).toBe(false)
      const firstFrame = SPINNER_FRAMES.find((char) => view.captureCharFrame().includes(char))!
      let advanced = false
      for (let attempt = 0; attempt < 50; attempt++) {
        await Bun.sleep(20)
        await view.flush()
        if (SPINNER_FRAMES.some((char) => char !== firstFrame && view.captureCharFrame().includes(char))) {
          advanced = true
          break
        }
      }
      expect(advanced).toBe(true)

      setActive(false)
      await view.waitForFrame((frame) => frame.includes("•"))
      expect(intervals[0].cleared).toBe(true)
      expect(intervals.length).toBe(1)

      setActive(true)
      await view.waitForFrame((frame) => SPINNER_FRAMES.some((char) => frame.includes(char)))
      expect(intervals.length).toBe(2)
      expect(intervals[1].cleared).toBe(false)
    } finally {
      view.renderer.destroy()
    }
    expect(intervals[1].cleared).toBe(true)
  } finally {
    globalThis.setInterval = originalSetInterval
    globalThis.clearInterval = originalClearInterval
  }
})

test("activity indicator prioritizes active animation, then used bullet, then idle color", async () => {
  const [active, setActive] = createSignal(false)
  const [used, setUsed] = createSignal(false)
  const usedBlue = RGBA.fromHex(USED_COLOR)
  const green = RGBA.fromHex("#22c55e")
  const color = () => active() ? green : white
  const view = await testRender(() => (
    <ActivityIndicator active={active} used={used} color={color} />
  ), { width: 10, height: 1 })
  try {
    await view.waitForFrame((frame) => frame.includes("•"))
    expect(view.captureSpans().lines[0].spans[0].fg.equals(white)).toBe(true)

    setUsed(true)
    await waitUntil(view, () => view.captureSpans().lines[0].spans[0].fg.equals(usedBlue))
    expect(view.captureCharFrame().trim()).toBe("•")

    setActive(true)
    await view.waitForFrame((frame) => SPINNER_FRAMES.some((char) => frame.includes(char)))
    expect(view.captureSpans().lines[0].spans[0].fg.equals(green)).toBe(true)

    setActive(false)
    await waitUntil(view, () => view.captureSpans().lines[0].spans[0].fg.equals(usedBlue))
    expect(view.captureCharFrame().trim()).toBe("•")
  } finally {
    view.renderer.destroy()
  }
})

test("clicking a used skill dismisses its blue marker while keeping loaded state and preview action", async () => {
  let dialogShows = 0
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "Alpha", description: "Alpha" }],
    messages: () => [
      {
        type: "assistant",
        content: [{ type: "tool", name: "skill", state: {
          status: "completed", input: { id: "alpha" },
          content: [{ type: "text", text: '<skill_content name="alpha">' }],
        } }],
      },
      { type: "idle" },
    ],
    settings: { preview: "left-click", mention: "off" },
    dialogShow: () => { dialogShows++ },
  })
  const usedBlue = RGBA.fromHex(USED_COLOR)
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    const rowOf = () => {
      const node = view.renderer.root.findDescendantById("skills-panel.alpha")!
      return { node, spans: view.captureSpans().lines[node.y].spans }
    }
    const dotOf = (spans: any[]) => dotSpanOf(spans)
    let row = rowOf()
    expect(dotCharOf(row.spans)).toBe("•")
    expect(dotOf(row.spans).fg.equals(usedBlue)).toBe(true)

    await view.mockMouse.click(row.node.x + 2, row.node.y, 0)
    await waitUntil(view, () => rowIsIdle(view, "skills-panel.alpha"))
    row = rowOf()
    expect(dotCharOf(row.spans)).toBe("•")
    expect(dotOf(row.spans).fg.equals(white)).toBe(true)
    expect(row.spans.find((span) => span.text.includes("Alpha"))!.fg.equals(white)).toBe(true)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("1")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(dialogShows).toBe(1)
  })
})

test("clicking a used skill still triggers mention and dismisses its blue marker", async () => {
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "Alpha", description: "Alpha" }],
    messages: () => [
      {
        type: "assistant",
        content: [{ type: "tool", name: "skill", state: {
          status: "completed", input: { id: "alpha" },
          content: [{ type: "text", text: '<skill_content name="alpha">' }],
        } }],
      },
      { type: "idle" },
    ],
    settings: { preview: "off", mention: "right-click" },
  })
  await withSider(context, async (view, host) => {
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    const row = view.renderer.root.findDescendantById("skills-panel.alpha")!
    await view.mockMouse.click(row.x + 2, row.y, 2)
    await view.waitFor(() => host.draft.skills.length === 1)
    await view.flush()
    expect(host.draft.skills[0].id).toBe("alpha")
    expect(host.prompt.plainText).toContain("@alpha")
    const rowNow = view.renderer.root.findDescendantById("skills-panel.alpha")!
    const spans = view.captureSpans().lines[rowNow.y].spans
    expect(dotCharOf(spans)).toBe("•")
    expect(dotSpanOf(spans).fg.equals(white)).toBe(true)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("1")
  })
})

test("dismissed skill animates on a pending reinvocation and shows its blue bullet again after completion", async () => {
  const [messages, setMessages] = createSignal<any[]>([
    { type: "user", text: "go" },
    {
      type: "assistant",
      content: [{ type: "tool", name: "skill", state: {
        status: "completed", input: { id: "alpha" },
        content: [{ type: "text", text: '<skill_content name="alpha">' }],
      } }],
    },
    { type: "idle" },
  ])
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "Alpha", description: "Alpha" }],
    messages,
    settings: { preview: "off", mention: "off" },
  })
  const green = RGBA.fromHex("#22c55e")
  context.theme.text.feedback.success.base = green
  const usedBlue = RGBA.fromHex(USED_COLOR)
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    const dotOf = () => {
      const node = view.renderer.root.findDescendantById("skills-panel.alpha")!
      return view.captureSpans().lines[node.y].spans
    }
    const clickRow = async () => {
      const node = view.renderer.root.findDescendantById("skills-panel.alpha")!
      await view.mockMouse.click(node.x + 2, node.y, 0)
      await view.flush()
    }
    await clickRow()
    await waitUntil(view, () => rowIsIdle(view, "skills-panel.alpha"))
    expect(dotCharOf(dotOf())).toBe("•")
    expect(dotSpanOf(dotOf()).fg.equals(white)).toBe(true)

    const pendingMessage = {
      type: "assistant",
      content: [{ type: "tool", name: "skill", state: { status: "pending", input: { id: "alpha" } } }],
    }
    setMessages([...messages(), pendingMessage])
    await view.waitForFrame((frame) => SPINNER_FRAMES.some((char) => frame.includes(`${char} Alpha`)))
    expect(SPINNER_FRAMES.some((char) => dotCharOf(dotOf()) === char)).toBe(true)
    expect(dotSpanOf(dotOf()).fg.equals(green)).toBe(true)

    setMessages([...messages().slice(0, -1), {
      type: "assistant",
      content: [{ type: "tool", name: "skill", state: {
        status: "completed", input: { id: "alpha" },
        content: [{ type: "text", text: '<skill_content name="alpha">' }],
      } }],
    }, { type: "idle" }])
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    expect(dotCharOf(dotOf())).toBe("•")
    expect(dotSpanOf(dotOf()).fg.equals(usedBlue)).toBe(true)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("1")
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
  })
})

test("clicking used MCP rows dismisses used markers, keeps semantic colors, and never folds header or opens dialog", async () => {
  let dialogShows = 0
  const messages = [
    {
      type: "assistant",
      content: [
        { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
        { type: "tool", name: "websearch_web_search_exa", state: { status: "completed" } },
      ],
    },
    { type: "idle" },
  ]
  const servers = [
    { name: "ide_index", status: { status: "connected" } },
    { name: "pycharm", status: { status: "failed", error: "down" } },
    { name: "websearch", status: { status: "needs_auth", error: "login" } },
    { name: "tts", status: { status: "connected" } },
  ]
  const context = makeContext({
    mcpServers: () => servers,
    messages: () => messages,
    prefs: { activeTab: "mcp", collapsed: false },
    dialogShow: () => { dialogShows++ },
  })
  const error = RGBA.fromHex("#ff5555")
  const warning = RGBA.fromHex("#ffaa00")
  const usedBlue = RGBA.fromHex(USED_COLOR)
  context.theme.text.feedback.error.base = error
  context.theme.text.feedback.warning.base = warning
  await withPanel(context, async (view) => {
    await waitUntil(view, () =>
      rowDotState(view, "mcp-panel.ide_index") === "used"
      && rowDotState(view, "mcp-panel.pycharm") === "used"
      && rowDotState(view, "mcp-panel.websearch") === "used")
    const rowOf = (name: string) => {
      const node = view.renderer.root.findDescendantById(`mcp-panel.${name}`)!
      return { node, spans: view.captureSpans().lines[node.y].spans }
    }
    const dotOf = (name: string) => rowOf(name).spans.find((span) => isDotText(span.text))!
    const dotChar = (name: string) => dotCharOf(rowOf(name).spans)
    const nameOf = (name: string) => rowOf(name).spans.find((span) => span.text.includes(name))!
    const clickRow = async (name: string) => {
      const { node } = rowOf(name)
      await view.mockMouse.click(node.x + 2, node.y, 0)
      await view.flush()
    }

    // Unused row click is a no-op.
    expect(dotChar("tts")).toBe("•")
    expect(dotOf("tts").fg.equals(white)).toBe(true)
    await clickRow("tts")
    expect(dotChar("tts")).toBe("•")
    expect(dotOf("tts").fg.equals(white)).toBe(true)

    // Connected used row returns to a white bullet with its label unchanged.
    expect(dotChar("ide_index")).toBe("•")
    expect(dotOf("ide_index").fg.equals(usedBlue)).toBe(true)
    await clickRow("ide_index")
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.ide_index"))
    expect(dotChar("ide_index")).toBe("•")
    expect(dotOf("ide_index").fg.equals(white)).toBe(true)
    expect(view.captureCharFrame()).toContain("Connected")

    // Failed used row returns to its semantic error color and text.
    await clickRow("pycharm")
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.pycharm"))
    expect(dotChar("pycharm")).toBe("•")
    expect(dotOf("pycharm").fg.equals(error)).toBe(true)
    expect(nameOf("pycharm").fg.equals(error)).toBe(true)
    expect(view.captureCharFrame()).toContain("Error")

    // Needs-auth used row returns to its semantic warning color and text.
    await clickRow("websearch")
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.websearch"))
    expect(dotChar("websearch")).toBe("•")
    expect(dotOf("websearch").fg.equals(warning)).toBe(true)
    expect(nameOf("websearch").fg.equals(warning)).toBe(true)
    expect(view.captureCharFrame()).toContain("Sign in")

    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
    expect(view.captureCharFrame()).not.toContain("▶")
    expect(nodeOf(view, "mcp-panel.websearch")).toBeDefined()
    expect(dialogShows).toBe(0)
  })
})

test("MCP blue bullet returns after a new running call and after a new settled call", async () => {
  const [messages, setMessages] = createSignal<any[]>([
    { type: "assistant", content: [{ type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } }] },
    { type: "idle" },
  ])
  const context = makeContext({
    mcpServers: () => [{ name: "pycharm", status: { status: "connected" } }],
    messages,
    prefs: { activeTab: "mcp", collapsed: false },
  })
  const green = RGBA.fromHex("#22c55e")
  const usedBlue = RGBA.fromHex(USED_COLOR)
  context.theme.text.feedback.success.base = green
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used")
    const rowOf = () => {
      const node = view.renderer.root.findDescendantById("mcp-panel.pycharm")!
      return { node, spans: view.captureSpans().lines[node.y].spans }
    }
    const dotSpansOf = () => rowOf().spans
    const clickRow = async () => {
      const { node } = rowOf()
      await view.mockMouse.click(node.x + 2, node.y, 0)
      await view.flush()
    }

    await clickRow()
    expect(dotCharOf(dotSpansOf())).toBe("•")
    expect(dotSpanOf(dotSpansOf()).fg.equals(white)).toBe(true)

    const running = { type: "assistant", content: [{ type: "tool", name: "pycharm_get_python_environment", state: { status: "running" } }] }
    setMessages([...messages(), running])
    await view.waitForFrame((frame) => SPINNER_FRAMES.some((char) => frame.includes(`${char} pycharm`)))
    expect(SPINNER_FRAMES.some((char) => dotCharOf(dotSpansOf()) === char)).toBe(true)
    expect(dotSpanOf(dotSpansOf()).fg.equals(green)).toBe(true)

    setMessages([...messages().slice(0, -1), {
      type: "assistant",
      content: [{ type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } }],
    }])
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used")
    expect(dotCharOf(dotSpansOf())).toBe("•")
    expect(dotSpanOf(dotSpansOf()).fg.equals(usedBlue)).toBe(true)

    // A new settled call without an observed running phase also clears dismissal.
    await clickRow()
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.pycharm"))
    expect(dotCharOf(dotSpansOf())).toBe("•")
    setMessages([...messages(), {
      type: "assistant",
      content: [{ type: "tool", name: "pycharm_list_run_configurations", state: { status: "completed" } }],
    }])
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used")
    expect(dotCharOf(dotSpansOf())).toBe("•")
    expect(dotSpanOf(dotSpansOf()).fg.equals(usedBlue)).toBe(true)
  })
})

test("dismissed skill and MCP markers stay isolated per session across the merged tabs", async () => {
  let render!: (input: { sessionID: string }) => any
  const [sessionID, setSessionID] = createSignal("session-a")
  const histories = () => [
    { type: "user", text: "go" },
    {
      type: "assistant",
      content: [
        { type: "tool", name: "skill", state: {
          status: "completed", input: { id: "alpha" },
          content: [{ type: "text", text: '<skill_content name="alpha">' }],
        } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
      ],
    },
    { type: "idle" },
  ]
  const cleanup = plugin.setup!(makeContext({
    skills: () => [{ id: "alpha", name: "Alpha", description: "Alpha" }],
    messages: histories,
    mcpServers: () => [{ name: "pycharm", status: { status: "connected" } }],
    settings: { preview: "off", mention: "off" },
    slot: (claim) => { render = claim.render; return () => {} },
  })) as () => void
  const view = await testRender(() => (
    <box width="100%" height={12}>{createComponent(render, { get sessionID() { return sessionID() } })}</box>
  ), { width: 60, height: 16 })
  try {
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    await clickNode(view, "skills-panel.alpha")
    expect(rowDotState(view, "skills-panel.alpha")).toBe("idle")
    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used")
    await clickNode(view, "mcp-panel.pycharm")
    expect(rowDotState(view, "mcp-panel.pycharm")).toBe("idle")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await waitUntil(view, () => rowIsIdle(view, "skills-panel.alpha"))
    expect(rowDotState(view, "skills-panel.alpha")).toBe("idle")

    setSessionID("session-b")
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    expect(rowDotState(view, "skills-panel.alpha")).toBe("used")
    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used")
    expect(rowDotState(view, "mcp-panel.pycharm")).toBe("used")

    setSessionID("session-a")
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.pycharm"))
    expect(rowDotState(view, "mcp-panel.pycharm")).toBe("idle")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await waitUntil(view, () => rowIsIdle(view, "skills-panel.alpha"))
    expect(rowDotState(view, "skills-panel.alpha")).toBe("idle")
  } finally {
    cleanup()
    view.renderer.destroy()
  }
})

test("compaction clears dismissed markers so reloaded skill and MCP markers return", async () => {
  const [messages, setMessages] = createSignal<any[]>([
    { type: "user", text: "go" },
    {
      type: "assistant",
      content: [
        { type: "tool", name: "skill", state: {
          status: "completed", input: { id: "alpha" },
          content: [{ type: "text", text: '<skill_content name="alpha">' }],
        } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
      ],
    },
    { type: "idle" },
  ])
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "Alpha", description: "Alpha" }],
    messages,
    mcpServers: () => [{ name: "pycharm", status: { status: "connected" } }],
    settings: { preview: "off", mention: "off" },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    await clickNode(view, "skills-panel.alpha")
    expect(rowDotState(view, "skills-panel.alpha")).toBe("idle")
    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used")
    await clickNode(view, "mcp-panel.pycharm")
    expect(rowDotState(view, "mcp-panel.pycharm")).toBe("idle")

    setMessages([...messages(), { id: "compact-done", type: "compaction", status: "completed" }, { type: "user", text: "again" }, {
      type: "assistant",
      content: [
        { type: "tool", name: "skill", state: {
          status: "completed", input: { id: "alpha" },
          content: [{ type: "text", text: '<skill_content name="alpha">' }],
        } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
      ],
    }, { type: "idle" }])
    await waitUntil(view, () => rowDotState(view, "mcp-panel.pycharm") === "used")
    expect(rowDotState(view, "mcp-panel.pycharm")).toBe("used")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await waitUntil(view, () => rowDotState(view, "skills-panel.alpha") === "used")
    expect(rowDotState(view, "skills-panel.alpha")).toBe("used")
  })
})

test("parent MCP sidebar aggregates subagent invoking and used calls and syncs the child once", async () => {
  const [rev, setRev] = createSignal(0)
  const histories: Record<string, any[]> = {
    "child-1": [
      {
        type: "assistant",
        content: [
          { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } },
          { type: "tool", name: "pycharm_get_python_environment", state: { status: "running" } },
        ],
      },
    ],
  }
  const parentMessages = [
    {
      type: "assistant",
      content: [{ type: "tool", name: "subagent", state: { status: "running", metadata: { sessionID: "child-1" } } }],
    },
  ]
  const servers = [
    { name: "ide_index", status: { status: "connected" } },
    { name: "pycharm", status: { status: "connected" } },
    { name: "tts", status: { status: "connected" } },
  ]
  const invalidated: string[] = []
  const synced: string[] = []
  const historyRequests: string[] = []
  const context = makeContext({
    mcpServers: () => { rev(); return [...servers] },
    messages: (sessionID) => {
      rev()
      return sessionID === "session-1" ? parentMessages : histories[sessionID] ?? []
    },
    prefs: { activeTab: "mcp", collapsed: false },
    messageInvalidate: (sessionID) => { invalidated.push(sessionID) },
    messageSync: async (sessionID) => { synced.push(sessionID) },
    messageList: async (input) => {
      historyRequests.push(input.sessionID)
      return { data: [...(histories[input.sessionID] ?? [])].reverse(), cursor: {} }
    },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () =>
      rowDotState(view, "mcp-panel.ide_index") === "used"
      && SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(`${char} pycharm`)))
    expect(view.captureCharFrame()).toContain("• tts")
    expect(rowIsIdle(view, "mcp-panel.tts")).toBe(true)
    expect(invalidated).toEqual(["child-1"])
    expect(synced).toEqual(["child-1"])
    expect(historyRequests.filter((id) => id === "child-1")).toEqual(["child-1"])

    histories["child-1"] = [
      {
        type: "assistant",
        content: [
          { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } },
          { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
        ],
      },
    ]
    setRev(1)
    await waitUntil(view, () => rowDotState(view, "mcp-panel.ide_index") === "used"
      && rowDotState(view, "mcp-panel.pycharm") === "used"
      && rowIsIdle(view, "mcp-panel.tts")
      && !SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(char)))
    const frame = view.captureCharFrame()
    expect(frame).toContain(`• ide_index`)
    expect(frame).toContain(`• pycharm`)
    expect(frame).toContain("• tts")
    expect(SPINNER_FRAMES.some((char) => frame.includes(char))).toBe(false)
    // Reactive updates must not restart the invalidate/sync loop.
    expect(invalidated).toEqual(["child-1"])
    expect(synced).toEqual(["child-1"])
    expect(historyRequests.filter((id) => id === "child-1")).toEqual(["child-1"])
  }, { width: 60, height: 16 })
})

test("parent skills sidebar aggregates loaded and invoking skills from subagent sessions", async () => {
  const [rev, setRev] = createSignal(0)
  const histories: Record<string, any[]> = {
    "session-1": [
      {
        type: "assistant",
        content: [{ type: "tool", name: "subagent", state: { status: "running", metadata: { sessionID: "child-1" } } }],
      },
    ],
    "child-1": [
      {
        type: "assistant",
        content: [{
          type: "tool",
          name: "skill",
          state: {
            status: "completed",
            input: { id: "hidden-child" },
            content: [{ type: "text", text: '<skill_content name="hidden-child">' }],
          },
        }],
      },
      { type: "user" },
      {
        type: "assistant",
        content: [{ type: "tool", name: "skill", state: { status: "running", input: { id: "running-child" } } }],
      },
    ],
  }
  const skills = [
    { id: "visible", name: "Visible", description: "Visible root skill" },
    { id: "hidden-child", name: "Hidden Child", description: "Hidden child skill", autoinvoke: false },
    { id: "running-child", name: "Running Child", description: "Running child skill" },
  ]
  const context = makeContext({
    skills: () => skills,
    messages: (sessionID) => { rev(); return histories[sessionID] ?? [] },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () =>
      rowDotState(view, "skills-panel.hidden-child") === "used"
      && SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(`${char} Running Child`)))
    expect(view.captureCharFrame()).toContain("• Visible")
    expect(rowIsIdle(view, "skills-panel.visible")).toBe(true)

    histories["child-1"] = [
      histories["child-1"][0],
      { type: "user" },
      {
        type: "assistant",
        content: [{
          type: "tool",
          name: "skill",
          state: {
            status: "completed",
            input: { id: "running-child" },
            content: [{ type: "text", text: '<skill_content name="running-child">' }],
          },
        }],
      },
      { type: "idle" },
    ]
    setRev(1)
    await waitUntil(view, () =>
      rowDotState(view, "skills-panel.hidden-child") === "used"
      && rowDotState(view, "skills-panel.running-child") === "used"
      && rowIsIdle(view, "skills-panel.visible")
      && !SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(char)))
  }, { width: 60, height: 16 })
})

test("a newly settled child MCP call clears the parent's dismissed marker while parent calls stay intact", async () => {
  const [rev, setRev] = createSignal(0)
  const histories: Record<string, any[]> = {
    "session-1": [
      {
        type: "assistant",
        content: [
          { type: "tool", name: "tts_speak", state: { status: "completed" } },
          { type: "tool", name: "websearch_web_search_exa", state: { status: "running" } },
          { type: "tool", name: "subagent", state: { status: "running", metadata: { sessionID: "child-1" } } },
        ],
      },
    ],
    "child-1": [
      {
        type: "assistant",
        content: [{ type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } }],
      },
    ],
  }
  const servers = [
    { name: "ide_index", status: { status: "connected" } },
    { name: "tts", status: { status: "connected" } },
    { name: "websearch", status: { status: "connected" } },
  ]
  const context = makeContext({
    mcpServers: () => { rev(); return [...servers] },
    messages: (sessionID) => { rev(); return histories[sessionID] ?? [] },
    prefs: { activeTab: "mcp", collapsed: false },
  })
  const green = RGBA.fromHex("#22c55e")
  context.theme.text.feedback.success.base = green
  await withPanel(context, async (view) => {
    await waitUntil(view, () =>
      rowDotState(view, "mcp-panel.ide_index") === "used"
      && rowDotState(view, "mcp-panel.tts") === "used"
      && SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(`${char} websearch`)))
    const row = view.renderer.root.findDescendantById("mcp-panel.ide_index")!
    await view.mockMouse.click(row.x + 2, row.y, 0)
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.ide_index"))
    expect(view.captureCharFrame()).toContain(`• tts`)
    expect(rowDotState(view, "mcp-panel.tts")).toBe("used")

    histories["child-1"] = [
      ...histories["child-1"],
      {
        type: "assistant",
        content: [{ type: "tool", name: "ide_index_ide_file_structure", state: { status: "completed" } }],
      },
    ]
    setRev(1)
    await waitUntil(view, () => rowDotState(view, "mcp-panel.ide_index") === "used")
    const frame = view.captureCharFrame()
    expect(frame).toContain(`• tts`)
    expect(rowDotState(view, "mcp-panel.tts")).toBe("used")
    expect(SPINNER_FRAMES.some((char) => frame.includes(`${char} websearch`))).toBe(true)
  }, { width: 60, height: 16 })
})

test("nested subagent calls aggregate through message text fallback and skip ancestors and siblings", async () => {
  const servers = [
    { name: "tts", status: { status: "connected" } },
    { name: "pycharm", status: { status: "connected" } },
    { name: "ide_index", status: { status: "connected" } },
    { name: "websearch", status: { status: "connected" } },
  ]
  const histories: Record<string, any[]> = {
    parent: [
      { type: "assistant", content: [{ type: "tool", name: "tts_speak", state: { status: "completed" } }] },
      {
        type: "assistant",
        content: [{ type: "tool", name: "subagent", state: { status: "running", metadata: { sessionID: "child" } } }],
      },
    ],
    child: [
      { type: "assistant", content: [{ type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } }] },
      {
        type: "assistant",
        content: [{
          type: "tool",
          name: "subagent",
          state: {
            status: "completed",
            metadata: {},
            content: [{ type: "text", text: "finished (sessionID: ses_grand)" }],
          },
        }],
      },
    ],
    ses_grand: [
      { type: "assistant", content: [{ type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } }] },
    ],
    sibling: [
      { type: "assistant", content: [{ type: "tool", name: "websearch_web_search_exa", state: { status: "completed" } }] },
    ],
  }
  const parentIDs: Record<string, string | undefined> = {
    parent: undefined,
    child: "parent",
    ses_grand: "child",
    sibling: "parent",
  }
  const family = ["parent", "child", "ses_grand", "sibling"]
  const invalidated: string[] = []
  const synced: string[] = []
  const context = makeContext({
    mcpServers: () => [...servers],
    messages: (sessionID) => histories[sessionID] ?? [],
    prefs: { activeTab: "mcp", collapsed: false },
    session: (sessionID) => ({
      agent: "build",
      location: context.location,
      parentID: parentIDs[sessionID],
    }),
    root: () => "parent",
    family: () => family,
    messageInvalidate: (sessionID) => { invalidated.push(sessionID) },
    messageSync: async (sessionID) => { synced.push(sessionID) },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () =>
      rowDotState(view, "mcp-panel.tts") === "used"
      && rowDotState(view, "mcp-panel.pycharm") === "used"
      && rowDotState(view, "mcp-panel.ide_index") === "used"
      && rowDotState(view, "mcp-panel.websearch") === "used")
    expect([...new Set(invalidated)].sort()).toEqual(["child", "ses_grand", "sibling"])
    expect([...new Set(synced)].sort()).toEqual(["child", "ses_grand", "sibling"])
  }, { width: 60, height: 16, sessionID: "parent" })

  const childContext = makeContext({
    mcpServers: () => [...servers],
    messages: (sessionID) => histories[sessionID] ?? [],
    prefs: { activeTab: "mcp", collapsed: false },
    session: (sessionID) => ({
      agent: "build",
      location: childContext.location,
      parentID: parentIDs[sessionID],
    }),
    root: () => "parent",
    family: () => family,
  })
  await withPanel(childContext, async (view) => {
    await waitUntil(view, () =>
      rowDotState(view, "mcp-panel.pycharm") === "used"
      && rowDotState(view, "mcp-panel.ide_index") === "used"
      && rowIsIdle(view, "mcp-panel.tts")
      && rowIsIdle(view, "mcp-panel.websearch"))
    const frame = view.captureCharFrame()
    expect(rowDotState(view, "mcp-panel.tts")).toBe("idle")
    expect(rowDotState(view, "mcp-panel.websearch")).toBe("idle")
  }, { width: 60, height: 16, sessionID: "child" })

  const grandContext = makeContext({
    mcpServers: () => [...servers],
    messages: (sessionID) => histories[sessionID] ?? [],
    prefs: { activeTab: "mcp", collapsed: false },
    session: (sessionID) => ({
      agent: "build",
      location: grandContext.location,
      parentID: parentIDs[sessionID],
    }),
    root: () => "parent",
    family: () => family,
  })
  await withPanel(grandContext, async (view) => {
    await waitUntil(view, () =>
      rowDotState(view, "mcp-panel.ide_index") === "used"
      && rowIsIdle(view, "mcp-panel.tts")
      && rowIsIdle(view, "mcp-panel.pycharm")
      && rowIsIdle(view, "mcp-panel.websearch"))
    expect(rowDotState(view, "mcp-panel.pycharm")).toBe("idle")
  }, { width: 60, height: 16, sessionID: "ses_grand" })
})

test("deleting a child session removes its contribution from the parent aggregation", async () => {
  const events = new Map<string, (event: any) => void>()
  const histories: Record<string, any[]> = {
    "session-1": [
      {
        type: "assistant",
        content: [
          { type: "tool", name: "tts_speak", state: { status: "completed" } },
          { type: "tool", name: "subagent", state: { status: "running", metadata: { sessionID: "child-1" } } },
        ],
      },
    ],
    "child-1": [
      { type: "assistant", content: [{ type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } }] },
    ],
  }
  const servers = [
    { name: "tts", status: { status: "connected" } },
    { name: "ide_index", status: { status: "connected" } },
  ]
  const synced: string[] = []
  const context = makeContext({
    mcpServers: () => [...servers],
    messages: (sessionID) => histories[sessionID] ?? [],
    prefs: { activeTab: "mcp", collapsed: false },
    messageSync: async (sessionID) => { synced.push(sessionID) },
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowDotState(view, "mcp-panel.ide_index") === "used" && rowDotState(view, "mcp-panel.tts") === "used")
    events.get("session.deleted")!({ data: { sessionID: "child-1" } })
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.ide_index") && rowDotState(view, "mcp-panel.tts") === "used")
    expect(rowDotState(view, "mcp-panel.ide_index")).toBe("idle")
    // Stale child history must not be re-synced or re-aggregated after deletion.
    expect(synced).toEqual(["child-1"])
  }, { width: 60, height: 16 })
})

test("session.created with parentID discovers and syncs a child even before a parent subagent part exists", async () => {
  const events = new Map<string, (event: any) => void>()
  const histories: Record<string, any[]> = {
    "session-1": [],
    "child-new": [
      { type: "assistant", content: [{ type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } }] },
    ],
  }
  const servers = [{ name: "ide_index", status: { status: "connected" } }]
  const invalidated: string[] = []
  const synced: string[] = []
  const context = makeContext({
    mcpServers: () => servers,
    messages: (sessionID) => histories[sessionID] ?? [],
    prefs: { activeTab: "mcp", collapsed: false },
    messageInvalidate: (sessionID) => { invalidated.push(sessionID) },
    messageSync: async (sessionID) => { synced.push(sessionID) },
    on: (name, callback) => { events.set(name, callback); return () => events.delete(name) },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () => rowIsIdle(view, "mcp-panel.ide_index"))
    events.get("session.created")!({ data: { sessionID: "child-new", parentID: "session-1" } })
    await waitUntil(view, () => rowDotState(view, "mcp-panel.ide_index") === "used")
    expect(invalidated).toEqual(["child-new"])
    expect(synced).toEqual(["child-new"])
  }, { width: 60, height: 12 })
})

test("parent MCP sidebar aggregates subagent Code Mode execute toolCalls into invoking and used states", async () => {
  const [rev, setRev] = createSignal(0)
  const histories: Record<string, any[]> = {
    "session-1": [
      {
        type: "assistant",
        content: [{ type: "tool", name: "subagent", state: { status: "running", metadata: { sessionID: "child-1" } } }],
      },
    ],
    "child-1": [
      {
        type: "assistant",
        content: [{
          type: "tool",
          name: "execute",
          state: {
            status: "running",
            metadata: {
              toolCalls: [
                { tool: "design_review.sketch_review", status: "running", input: { draft: 1 } },
                { tool: "search.query", status: "running", input: {} },
              ],
            },
          },
        }],
      },
    ],
  }
  const servers = [
    { name: "design_review", status: { status: "connected" } },
    { name: "tts", status: { status: "connected" } },
  ]
  const context = makeContext({
    mcpServers: () => { rev(); return [...servers] },
    messages: (sessionID) => { rev(); return histories[sessionID] ?? [] },
    prefs: { activeTab: "mcp", collapsed: false },
  })
  await withPanel(context, async (view) => {
    await waitUntil(view, () =>
      SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(`${char} design_review`))
      && rowIsIdle(view, "mcp-panel.tts"))
    expect(SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(`${char} search`))).toBe(false)

    histories["child-1"] = [
      {
        type: "assistant",
        content: [{
          type: "tool",
          name: "execute",
          state: {
            status: "completed",
            metadata: {
              toolCalls: [
                { tool: "design_review.sketch_review", status: "completed", input: { draft: 1 } },
                { tool: "search.query", status: "completed", input: {} },
              ],
            },
          },
        }],
      },
    ]
    setRev(1)
    await waitUntil(view, () => rowDotState(view, "mcp-panel.design_review") === "used"
      && rowIsIdle(view, "mcp-panel.tts")
      && !SPINNER_FRAMES.some((char) => view.captureCharFrame().includes(char)))
    const frame = view.captureCharFrame()
    expect(frame).toContain(`• design_review`)
    expect(frame).toContain("• tts")
    expect(SPINNER_FRAMES.some((char) => frame.includes(char))).toBe(false)
  }, { width: 60, height: 16 })
})

// --- T6b new feature / safety regressions -----------------------------------

test("production defaults start collapsed on MCP with a single-line header and persist expand/tab in terminal memory", async () => {
  const sharedInit = {
    collapsed: true, activeTab: "mcp", switch: "on", scope: "model",
    preview: "left-click", mention: "right-click", token: "listing", state: "on",
  }
  const [memory, setMemory] = createStore(sharedInit)
  const makeProduction = () => makeContext({
    useProductionDefaults: true,
    skills: () => [{ id: "one", name: "One", description: "One" }],
    storage: {
      memory: () => [memory, (mutation: (draft: typeof sharedInit) => void) => setMemory(produce(mutation))],
    },
  })
  await withPanel(makeProduction(), async (view) => {
    await view.waitForFrame((frame) => frame.includes("▶") && frame.includes("MCP  0") && frame.includes("SKILL  1"))
    expect(memory.collapsed).toBe(true)
    expect(memory.activeTab).toBe("mcp")
    const header = nodeOf(view, "mcp-skill-bar.header")
    expect(header.height).toBe(1)
    const lines = view.captureCharFrame().split("\n")
    expect(lines[0]).toContain("MCP  0")
    expect(lines[0]).toContain("SKILL  1")
    expect(lines[1].trim()).toBe("")
    expect(view.captureCharFrame()).not.toContain("No MCP servers configured")
    expect(view.captureCharFrame()).not.toContain("One")
    await clickNode(view, "mcp-skill-bar.toggle")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("No MCP servers configured"))
    expect(memory.collapsed).toBe(false)
    expect(memory.activeTab).toBe("mcp")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await view.waitForFrame((frame) => frame.includes("One") && frame.includes("MCP  0"))
    expect(memory.collapsed).toBe(false)
    expect(memory.activeTab).toBe("skill")
  }, { width: 60, height: 16 })

  await withPanel(makeProduction(), async (view) => {
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("• One") && frame.includes("SKILL  1"))
    expect(memory.collapsed).toBe(false)
    expect(memory.activeTab).toBe("skill")
    expect(view.captureCharFrame()).not.toContain("No MCP servers configured")
  }, { width: 60, height: 16 })
})

test("computeHeaderLayout selects deterministic tiers and natural widths", () => {
  // Two-digit counts (10, 12), left padding only + spacer + divider/refresh (+5): wide 34, medium 33, compact 29, minimal 19, fallback 15.
  const wide2 = computeHeaderLayout({ width: 34, switchOn: true, mcpCount: 10, skillCount: 12 })
  expect(wide2.tier).toBe("wide")
  expect(wide2.naturalWidth).toBe(34)
  expect(wide2.padX).toBe(1)
  expect(wide2.showIcon).toBe(true)
  expect(wide2.showCount).toBe(true)
  expect(wide2.sepWidth).toBe(2)
  expect(wide2.mcpLabel).toBe("MCP")
  expect(wide2.skillLabel).toBe("SKILL")
  expect(wide2.mcpCount).toBe("10")
  expect(wide2.skillCount).toBe("12")
  expect(wide2.gearWidth).toBe(2)
  expect(wide2.dividerWidth).toBe(1)
  expect(wide2.refreshWidth).toBe(2)

  const medium2 = computeHeaderLayout({ width: 33, switchOn: true, mcpCount: 10, skillCount: 12 })
  expect(medium2.tier).toBe("medium")
  expect(medium2.naturalWidth).toBe(33)
  expect(medium2.showIcon).toBe(true)
  expect(medium2.showCount).toBe(true)
  expect(medium2.sepWidth).toBe(1)

  const compact2 = computeHeaderLayout({ width: 29, switchOn: true, mcpCount: 10, skillCount: 12 })
  expect(compact2.tier).toBe("compact")
  expect(compact2.naturalWidth).toBe(29)
  expect(compact2.showIcon).toBe(false)
  expect(compact2.showCount).toBe(true)
  expect(compact2.sepWidth).toBe(1)

  const minimal = computeHeaderLayout({ width: 19, switchOn: true, mcpCount: 10, skillCount: 12 })
  expect(minimal.tier).toBe("minimal")
  expect(minimal.naturalWidth).toBe(19)
  expect(minimal.showIcon).toBe(false)
  expect(minimal.showCount).toBe(false)

  const fallback = computeHeaderLayout({ width: 18, switchOn: true, mcpCount: 10, skillCount: 12 })
  expect(fallback.tier).toBe("minimal")
  expect(fallback.padX).toBe(0)
  expect(fallback.sepWidth).toBe(0)
  expect(fallback.showIcon).toBe(false)
  expect(fallback.showCount).toBe(false)
  expect(fallback.minSpacerWidth).toBe(0)
  expect(fallback.naturalWidth).toBe(15)

  // Three-digit counts: wide 36, medium 35, compact 31.
  const wide3 = computeHeaderLayout({ width: 36, switchOn: true, mcpCount: 123, skillCount: 123 })
  expect(wide3.tier).toBe("wide")
  expect(wide3.naturalWidth).toBe(36)
  expect(wide3.mcpCount).toBe("123")
  expect(wide3.skillCount).toBe("123")
  const medium3 = computeHeaderLayout({ width: 35, switchOn: true, mcpCount: 123, skillCount: 123 })
  expect(medium3.tier).toBe("medium")
  expect(medium3.naturalWidth).toBe(35)
  const compact3 = computeHeaderLayout({ width: 31, switchOn: true, mcpCount: 123, skillCount: 123 })
  expect(compact3.tier).toBe("compact")
  expect(compact3.naturalWidth).toBe(31)

  // 29 columns picks compact for two-digit counts (29 <= 29); 28 falls to minimal (19).
  expect(computeHeaderLayout({ width: 29, switchOn: true, mcpCount: 99, skillCount: 99 }).tier).toBe("compact")
  expect(computeHeaderLayout({ width: 28, switchOn: true, mcpCount: 99, skillCount: 99 }).tier).toBe("minimal")

  // switch=off drops the SKILL badge and separator: wide natural = 2 + 11 + 1 + 1 + 2 + 2 = 19.
  const noSkill = computeHeaderLayout({ width: 19, switchOn: false, mcpCount: 10, skillCount: 12 })
  expect(noSkill.showSkillTab).toBe(false)
  expect(noSkill.sepWidth).toBe(0)
  expect(noSkill.naturalWidth).toBe(19)
  expect(noSkill.tier).toBe("wide")
  const noSkillCompact = computeHeaderLayout({ width: 17, switchOn: false, mcpCount: 10, skillCount: 12 })
  expect(noSkillCompact.tier).toBe("compact")
  expect(noSkillCompact.naturalWidth).toBe(17)
  expect(noSkillCompact.sepWidth).toBe(0)
})

test("merged header geometry matches computeHeaderLayout at 35/34/30/20/19 columns and keeps the gear fixed when status changes", async () => {
  const connectedServers = () => Array.from({ length: 10 }, (_, index) => ({
    name: `server-${index}`, status: { status: "connected" },
  }))
  for (const width of [35, 34, 30, 20, 19]) {
    const [servers, setServers] = createSignal(connectedServers())
    const context = makeContext({
      mcpServers: () => servers(),
      skills: () => Array.from({ length: 12 }, (_, index) => ({ id: `skill-${index}`, name: `Skill ${index}`, description: "x" })),
      prefs: { activeTab: "skill", collapsed: false },
    })
    await withPanel(context, async (view) => {
      await view.waitForFrame((frame) => frame.includes("Skill 0") && frame.includes("MCP") && frame.includes("SKILL"))
      const header = nodeOf(view, "mcp-skill-bar.header")
      const layout = computeHeaderLayout({ width: header.width, switchOn: true, mcpCount: 10, skillCount: 12 })
      if (layout.showCount) await view.waitForFrame((frame) => frame.includes("MCP  10") && frame.includes("SKILL  12"))
      expect(layout.tier).toBe(width === 35 ? "wide" : width === 34 ? "medium" : width === 30 ? "compact" : "minimal")
      expect(layout.naturalWidth).toBe(width === 35 ? 34 : width === 34 ? 33 : width === 30 ? 29 : width === 20 ? 19 : 15)
      expect(header.height).toBe(1)
      const line0 = () => view.captureCharFrame().split("\n")[header.y]

      const assertBadge = (id: "mcp-skill-bar.tab-mcp" | "mcp-skill-bar.tab-skill", label: string, count: string, icon: string) => {
        const tab = nodeOf(view, id) as any
        // A hidden <Show> leaves a 1-column layout-slot placeholder; keep only real content children (in order).
        const children = (tab.getChildren() as any[]).filter((child) => !String(child.id ?? "").startsWith("slot-layout-slot"))
        expect(tab.width).toBe(badgeWidthOf(layout, label, count))
        expect(tab.height).toBe(1)
        expect(tab.y).toBe(header.y)
        let index = 0
        let labelX = tab.x + layout.padX
        if (layout.showIcon) {
          const iconNode = children[index++]
          expect(iconNode.width).toBe(1)
          expect(iconNode.x).toBe(labelX)
          expect(sliceColumns(line0(), iconNode.x, 1)).toBe(icon)
          const gap = children[index++]
          expect(gap.width).toBe(1)
          expect(gap.x).toBe(iconNode.x + 1)
          labelX += 2
        }
        const labelNode = children[index++]
        expect(labelNode.width).toBe(label.length)
        expect(labelNode.x).toBe(labelX)
        expect(labelNode.y).toBe(header.y)
        expect(sliceColumns(line0(), labelNode.x, label.length)).toBe(label)
        if (layout.showCount) {
          const gap = children[index++]
          expect(gap.width).toBe(1)
          expect(gap.x).toBe(labelNode.x + label.length)
          const pill = nodeOf(view, `${id}.count`) as any
          expect(pill.width).toBe(count.length + 2)
          expect(pill.x).toBe(labelNode.x + label.length + 1)
          expect(pill.y).toBe(header.y)
          expect(pill.height).toBe(1)
          const countText = pill.getChildren()[0] as any
          expect(countText.width).toBe(count.length)
          expect(countText.x).toBe(pill.x + 1)
          expect(sliceColumns(line0(), pill.x, pill.width).trim()).toBe(count)
          index++
        } else {
          expect(view.renderer.root.findDescendantById(`${id}.count`)).toBeUndefined()
        }
        expect(index).toBe(children.length)
      }
      assertBadge("mcp-skill-bar.tab-mcp", "MCP", "10", "\u{29C9}")
      assertBadge("mcp-skill-bar.tab-skill", "SKILL", "12", "\u{2756}")

      const tabMcp = nodeOf(view, "mcp-skill-bar.tab-mcp")
      const tabSkill = nodeOf(view, "mcp-skill-bar.tab-skill")
      expect(tabSkill.x).toBe(tabMcp.x + tabMcp.width + layout.sepWidth)
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-mcp.strip")).toBeUndefined()
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill.strip")).toBeUndefined()
      expect(line0()).not.toContain("(")
      for (const id of ["mcp-skill-bar.toggle", "mcp-skill-bar.tab-mcp", "mcp-skill-bar.tab-skill", "mcp-skill-bar.manage"]) {
        expect(nodeOf(view, id).y).toBe(header.y)
        expect(nodeOf(view, id).height).toBe(1)
      }
      const manage = nodeOf(view, "mcp-skill-bar.manage")
      expect(manage.x + manage.width).toBe(header.x + header.width)
      const gearX = manage.x
      // The header has no status-dot node and never draws an MCP bullet.
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.status-dot")).toBeUndefined()
      expect(line0()).not.toContain("•")
      expect(line0()).not.toContain("Connected")
      setServers([
        ...connectedServers().slice(1),
        { name: "server-bad", status: { status: "failed", error: "boom" } },
      ])
      await clickNode(view, "mcp-skill-bar.tab-mcp")
      await view.waitForFrame((frame) => frame.includes("server-bad") && frame.includes("Error"))
      expect(nodeOf(view, "mcp-skill-bar.manage").x).toBe(gearX)
      expect(view.renderer.root.findDescendantById("mcp-skill-bar.status-dot")).toBeUndefined()
      expect(line0()).not.toContain("•")
      expect(view.captureSpans().lines[header.y].spans.some((span) => span.text.includes("•"))).toBe(false)
    }, { width, height: 16 })
  }
})

test("header omits the status dot and MCP error servers pin on top until they recover", async () => {
  const [rev, setRev] = createSignal(0)
  const servers = [
    { name: "alpha", status: { status: "connected" } },
    { name: "ide_debugger", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "connected" } },
    { name: "auth", status: { status: "needs_auth", error: "login" } },
  ]
  const context = makeContext({
    mcpServers: () => { rev(); return [...servers] },
    prefs: { activeTab: "mcp", collapsed: false },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("ide_debugger") && frame.includes("auth") && frame.includes("Error"))
    const rowY = (name: string) => nodeOf(view, `mcp-panel.${name}`).y
    const order = () => [...servers].map((server) => server.name).sort((a, b) => rowY(a) - rowY(b))
    const headerLine = () => view.captureSpans().lines[nodeOf(view, "mcp-skill-bar.header").y].spans
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.status-dot")).toBeUndefined()
    expect(headerLine().some((span) => span.text.includes("•"))).toBe(false)
    // Errors (failed + needs_auth) pin first in their original relative order, then the rest in original order.
    expect(order()).toEqual(["ide_debugger", "auth", "alpha", "gamma"])
    expect(rowY("ide_debugger")).toBeLessThan(rowY("alpha"))
    expect(rowY("auth")).toBeLessThan(rowY("alpha"))

    // Once the errors clear, each server returns to its original position.
    servers[1] = { ...servers[1], status: { status: "connected" } }
    servers[3] = { ...servers[3], status: { status: "connected" } }
    setRev(1)
    await waitUntil(view, () => !view.captureCharFrame().includes("Error") && !view.captureCharFrame().includes("Sign in"))
    expect(order()).toEqual(["alpha", "ide_debugger", "gamma", "auth"])
    for (const name of ["alpha", "ide_debugger", "gamma", "auth"]) {
      expect(cell(view, `mcp-panel.${name}.status`)).toBe("Connected")
    }
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.status-dot")).toBeUndefined()
    expect(headerLine().some((span) => span.text.includes("•"))).toBe(false)
  }, { width: 60, height: 14 })
})

test("MCP purple and SKILL green badge colors, hover mixing, bold selection and gear hover follow theme tokens", async () => {
  const raised = RGBA.fromHex("#21262d")
  const textBase = RGBA.fromHex("#e6edf3")
  const textMuted = RGBA.fromHex("#8b949e")
  const bgBase = RGBA.fromHex("#0d1117")
  const green = RGBA.fromHex("#22c55e")
  const accent = {
    100: RGBA.fromHex("#eadcf7"), 200: RGBA.fromHex("#c792ea"), 300: RGBA.fromHex("#b07be0"),
    400: RGBA.fromHex("#9d7cd8"), 500: RGBA.fromHex("#7e5cc4"), 600: RGBA.fromHex("#6548a8"),
    700: RGBA.fromHex("#4d3784"), 800: RGBA.fromHex("#35265e"), 900: RGBA.fromHex("#1f1738"),
  }
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
  })
  context.theme.hue.accent = accent
  context.theme.background.base = bgBase
  context.theme.background.raised = { base: raised, high: RGBA.fromHex("#30363d"), max: RGBA.fromHex("#3d444d") }
  context.theme.text.feedback.success.base = green
  Object.assign(context.theme.text, { base: textBase, muted: textMuted })
  const mcpSelectedBg = accent[200]
  const mcpUnselectedBg = mixRgba(bgBase, accent[400], 0.30)
  const mcpHoverSelectedBg = mixRgba(mcpSelectedBg, accent[300], 0.25)
  const mcpHoverUnselectedBg = mixRgba(mcpUnselectedBg, accent[400], 0.20)
  const mcpSelectedFg = pickContrastColor(mcpSelectedBg, [bgBase, textBase, accent[900]])
  const mcpSelectedCountBg = mixRgba(mcpSelectedBg, accent[600], 0.32)
  const mcpSelectedCountFg = pickContrastColor(mcpSelectedCountBg, [bgBase, textBase, accent[900], accent[100]])
  const mcpUnselectedRawFg = pickContrastColor(mcpUnselectedBg, [accent[200], accent[800], accent[900]])
  const mcpUnselectedFg = (hovered: boolean) => mixRgba(mcpUnselectedRawFg, mcpUnselectedBg, hovered ? 0.15 : 0.35)
  const mcpUnselectedCountBg = (hovered: boolean) => mixRgba(hovered ? mcpHoverUnselectedBg : mcpUnselectedBg, accent[600], 0.35)
  const mcpUnselectedCountFg = (hovered: boolean) => mcpUnselectedFg(hovered)
  const skillSelectedBg = green
  const skillUnselectedBg = mixRgba(bgBase, green, 0.26)
  const skillHoverSelectedBg = mixRgba(skillSelectedBg, textBase, 0.15)
  const skillHoverUnselectedBg = mixRgba(skillUnselectedBg, green, 0.20)
  const skillSelectedFg = pickContrastColor(skillSelectedBg, [bgBase, textBase])
  const skillSelectedCountBg = mixRgba(skillSelectedBg, bgBase, 0.32)
  const skillSelectedCountFg = pickContrastColor(skillSelectedCountBg, [bgBase, textBase])
  const skillUnselectedRawFg = pickContrastColor(skillUnselectedBg, [green, mixRgba(green, textBase, 0.55)])
  const skillUnselectedFg = (hovered: boolean) => mixRgba(skillUnselectedRawFg, skillUnselectedBg, hovered ? 0.15 : 0.35)
  const skillUnselectedCountBg = (hovered: boolean) => mixRgba(hovered ? skillHoverUnselectedBg : skillUnselectedBg, green, 0.35)
  const skillUnselectedCountFg = (hovered: boolean) => skillUnselectedFg(hovered)
  type BadgeState = "selected" | "unselected" | "selected-hover" | "unselected-hover"
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("SKILL  1") && frame.includes("• One"))
    const header = nodeOf(view, "mcp-skill-bar.header")
    const headerSpans = () => view.captureSpans().lines[header.y].spans
    const spanOf = (text: string) => headerSpans().find((span) => span.text.includes(text))!
    const labelSpan = (label: string) => headerSpans().find((span) => span.text.trim() === label)!
    const expectMcp = (state: BadgeState) => {
      const selected = state.startsWith("selected")
      const hovered = state.endsWith("hover")
      const bg = selected ? (hovered ? mcpHoverSelectedBg : mcpSelectedBg) : (hovered ? mcpHoverUnselectedBg : mcpUnselectedBg)
      const fg = selected ? mcpSelectedFg : mcpUnselectedFg(hovered)
      const countBg = selected ? mcpSelectedCountBg : mcpUnselectedCountBg(hovered)
      const countFg = selected ? mcpSelectedCountFg : mcpUnselectedCountFg(hovered)
      const tab = nodeOf(view, "mcp-skill-bar.tab-mcp")
      const count = nodeOf(view, "mcp-skill-bar.tab-mcp.count")
      expect(tab.backgroundColor.equals(bg)).toBe(true)
      expect(count.backgroundColor.equals(countBg)).toBe(true)
      expect(labelSpan("MCP").fg.equals(fg)).toBe(true)
      expect(spanOf("\u{29C9}").fg.equals(fg)).toBe(true)
      expect((spanOf("\u{29C9}").attributes & TextAttributes.BOLD) !== 0).toBe(true)
      expect(spanOf("0").fg.equals(countFg)).toBe(true)
      const bold = (labelSpan("MCP").attributes & TextAttributes.BOLD) !== 0
      expect(bold).toBe(selected)
    }
    const expectSkill = (state: BadgeState) => {
      const selected = state.startsWith("selected")
      const hovered = state.endsWith("hover")
      const bg = selected ? (hovered ? skillHoverSelectedBg : skillSelectedBg) : (hovered ? skillHoverUnselectedBg : skillUnselectedBg)
      const fg = selected ? skillSelectedFg : skillUnselectedFg(hovered)
      const countBg = selected ? skillSelectedCountBg : skillUnselectedCountBg(hovered)
      const countFg = selected ? skillSelectedCountFg : skillUnselectedCountFg(hovered)
      const tab = nodeOf(view, "mcp-skill-bar.tab-skill")
      const count = nodeOf(view, "mcp-skill-bar.tab-skill.count")
      expect(tab.backgroundColor.equals(bg)).toBe(true)
      expect(count.backgroundColor.equals(countBg)).toBe(true)
      expect(labelSpan("SKILL").fg.equals(fg)).toBe(true)
      expect(spanOf("\u{2756}").fg.equals(fg)).toBe(true)
      expect((spanOf("\u{2756}").attributes & TextAttributes.BOLD) !== 0).toBe(true)
      expect(spanOf("1").fg.equals(countFg)).toBe(true)
      const bold = (labelSpan("SKILL").attributes & TextAttributes.BOLD) !== 0
      expect(bold).toBe(selected)
    }

    // Default activeTab is skill: SKILL is selected bright green, MCP is dim purple.
    expectMcp("unselected")
    expectSkill("selected")
    expect(spanOf("\u{29C9}")).toBeDefined()
    expect(spanOf("\u{2756}")).toBeDefined()
    // Selected badges are visibly brighter and higher-contrast than unselected badges on the dark theme.
    expect(relativeLuminance(mcpSelectedBg)).toBeGreaterThan(relativeLuminance(mcpUnselectedBg))
    expect(relativeLuminance(skillSelectedBg)).toBeGreaterThan(relativeLuminance(skillUnselectedBg))
    expect(contrastRatio(mcpSelectedFg, mcpSelectedBg)).toBeGreaterThan(contrastRatio(mcpUnselectedFg(false), mcpUnselectedBg))
    expect(contrastRatio(skillSelectedFg, skillSelectedBg)).toBeGreaterThan(contrastRatio(skillUnselectedFg(false), skillUnselectedBg))

    // Clicking MCP moves the bright highlight to MCP and dims SKILL.
    await clickNode(view, "mcp-skill-bar.tab-mcp")
    await view.waitForFrame((frame) => frame.includes("No MCP servers configured"))
    expectMcp("selected")
    expectSkill("unselected")
    await clickNode(view, "mcp-skill-bar.tab-skill")
    await view.waitForFrame((frame) => frame.includes("• One"))

    // Hovering the selected SKILL badge lightens it slightly; it stays bold.
    const tabSkill = nodeOf(view, "mcp-skill-bar.tab-skill")
    const tabMcp = nodeOf(view, "mcp-skill-bar.tab-mcp")
    const manage = nodeOf(view, "mcp-skill-bar.manage") as any
    await view.mockMouse.moveTo(tabSkill.x + 2, tabSkill.y)
    await view.flush()
    expectSkill("selected-hover")
    await view.mockMouse.moveTo(tabSkill.x + tabSkill.width - 1, tabSkill.y)
    await view.flush()
    expectSkill("selected-hover")
    expectMcp("unselected")

    // Hovering unselected MCP lightens its tint and foreground; SKILL returns to its resting highlight.
    await view.mockMouse.moveTo(tabMcp.x + 2, tabMcp.y)
    await view.flush()
    expectMcp("unselected-hover")
    expectSkill("selected")
    await view.mockMouse.moveTo(tabMcp.x, tabMcp.y)
    await view.flush()
    expectMcp("unselected-hover")
    await view.mockMouse.moveTo(manage.x - 2, manage.y)
    await view.flush()
    expectMcp("unselected")
    expectSkill("selected")

    // Gear hover uses raised background and base foreground; leaving clears all hover.
    await view.mockMouse.moveTo(manage.x + 1, manage.y)
    await view.flush()
    expect(manage.backgroundColor.equals(raised)).toBe(true)
    expect(spanOf("⚙").fg.equals(textBase)).toBe(true)
    await view.mockMouse.moveTo(manage.x - 2, manage.y)
    await view.flush()
    expect(manage.backgroundColor?.equals(raised) ?? false).toBe(false)
    expect(spanOf("⚙").fg.equals(textMuted)).toBe(true)
    expectMcp("unselected")
    expectSkill("selected")
  }, { width: 60, height: 16 })
})

test("invoking MCP and SKILL badges blink their icons between highlighted and non-highlighted colors", async () => {
  const [messages, setMessages] = createSignal<any[]>([])
  const context = makeContext({
    skills: () => [{ id: "alpha", name: "Alpha", description: "Alpha" }],
    mcpServers: () => [{ name: "srv", status: { status: "connected" } }],
    messages,
    prefs: { activeTab: "mcp", collapsed: false },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("srv") && frame.includes("SKILL  1"))
    const header = nodeOf(view, "mcp-skill-bar.header")
    const iconFg = (icon: string) => {
      const span = view.captureSpans().lines[header.y].spans.find((item) => item.text.includes(icon))
      if (!span) throw new Error(`Missing icon: ${icon}`)
      return span.fg
    }
    const mcpIconFg = () => iconFg("\u{29C9}")
    const skillIconFg = () => iconFg("\u{2756}")
    // Compute the two icon colors from the same palette rules: selected (highlight) vs unselected (normal).
    const theme = context.theme
    const mcpSelectedFg = pickContrastColor(theme.hue.accent[200], [theme.background.base, theme.text.base, theme.hue.accent[900]])
    const mcpUnselectedBg = mixRgba(theme.background.base, theme.hue.accent[400], 0.30)
    const mcpUnselectedFg = mixRgba(
      pickContrastColor(mcpUnselectedBg, [theme.hue.accent[200], theme.hue.accent[800], theme.hue.accent[900]]),
      mcpUnselectedBg,
      0.35,
    )
    const green = theme.text.feedback.success.base
    const skillSelectedFg = pickContrastColor(green, [theme.background.base, theme.text.base])
    const skillUnselectedBg = mixRgba(theme.background.base, green, 0.26)
    const skillUnselectedFg = mixRgba(
      pickContrastColor(skillUnselectedBg, [green, mixRgba(green, theme.text.base, 0.55)]),
      skillUnselectedBg,
      0.35,
    )
    const baseMcp = mcpIconFg()
    const baseSkill = skillIconFg()
    const distanceTo = (rgba: RGBA, target: RGBA) =>
      Math.max(Math.abs(rgba.r - target.r), Math.abs(rgba.g - target.g), Math.abs(rgba.b - target.b))
    expect(mcpSelectedFg.equals(mcpUnselectedFg)).toBe(false)
    expect(skillSelectedFg.equals(skillUnselectedFg)).toBe(false)

    // Running MCP call: the MCP icon breathes smoothly between non-highlighted and highlighted colors; SKILL stays at its normal color.
    setMessages([
      { type: "user", text: "go" },
      { type: "assistant", content: [{ type: "tool", name: "srv_ping", state: { status: "running" } }] },
    ])
    await waitUntil(view, () => distanceTo(mcpIconFg(), mcpSelectedFg) < 0.08, 2500)
    const breathMcp = mcpIconFg()
    expect(distanceTo(breathMcp, mcpUnselectedFg)).toBeGreaterThan(0.1)
    expect(skillIconFg().equals(baseSkill)).toBe(true)
    // Returns toward the non-highlighted color on the second half of the 1400ms cycle.
    await waitUntil(view, () => distanceTo(mcpIconFg(), mcpUnselectedFg) < 0.08, 2500)

    // Running SKILL invocation: the SKILL icon breathes smoothly between non-highlighted and highlighted colors.
    setMessages([
      { type: "user", text: "go" },
      { type: "assistant", content: [{ type: "tool", name: "skill", state: { status: "running", input: { id: "alpha" } } }] },
    ])
    await waitUntil(view, () => distanceTo(skillIconFg(), skillSelectedFg) < 0.08, 2500)
    const breathSkill = skillIconFg()
    expect(distanceTo(breathSkill, skillUnselectedFg)).toBeGreaterThan(0.1)
    expect(distanceTo(breathSkill, skillSelectedFg)).toBeLessThan(distanceTo(baseSkill, skillSelectedFg))
    await waitUntil(view, () => distanceTo(skillIconFg(), skillUnselectedFg) < 0.08, 2500)
  }, { width: 60, height: 16 })
})

test.each(["mcp", "skill"] as const)("activeTab %s renders the selected badge bright/bold and the other badge dimmed/non-bold", async (activeTab) => {
  const bgBase = RGBA.fromHex("#0d1117")
  const textBase = RGBA.fromHex("#e6edf3")
  const green = RGBA.fromHex("#22c55e")
  const accent = {
    100: RGBA.fromHex("#eadcf7"), 200: RGBA.fromHex("#c792ea"), 300: RGBA.fromHex("#b07be0"),
    400: RGBA.fromHex("#9d7cd8"), 500: RGBA.fromHex("#7e5cc4"), 600: RGBA.fromHex("#6548a8"),
    700: RGBA.fromHex("#4d3784"), 800: RGBA.fromHex("#35265e"), 900: RGBA.fromHex("#1f1738"),
  }
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [{ name: "srv-a", status: { status: "connected" } }, { name: "srv-b", status: { status: "connected" } }],
    prefs: { activeTab, collapsed: false },
  })
  context.theme.hue.accent = accent
  context.theme.background.base = bgBase
  context.theme.text.feedback.success.base = green
  Object.assign(context.theme.text, { base: textBase })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("MCP  2") && frame.includes("SKILL  1"))
    const header = nodeOf(view, "mcp-skill-bar.header")
    const headerSpans = () => view.captureSpans().lines[header.y].spans
    const spanOf = (text: string) => headerSpans().find((span) => span.text.includes(text))!
    const labelSpan = (label: string) => headerSpans().find((span) => span.text.trim() === label)!
    const expectMcp = (selected: boolean) => {
      const tab = nodeOf(view, "mcp-skill-bar.tab-mcp")
      expect((labelSpan("MCP").attributes & TextAttributes.BOLD) !== 0).toBe(selected)
      if (selected) {
        const selectedBg = accent[200]
        const countBg = mixRgba(selectedBg, accent[600], 0.32)
        expect(tab.backgroundColor.equals(selectedBg)).toBe(true)
        expect(labelSpan("MCP").fg.equals(pickContrastColor(selectedBg, [bgBase, textBase, accent[900]]))).toBe(true)
        expect(spanOf("2").fg.equals(pickContrastColor(countBg, [bgBase, textBase, accent[900], accent[100]]))).toBe(true)
      } else {
        const unselectedBg = mixRgba(bgBase, accent[400], 0.30)
        const rawFg = pickContrastColor(unselectedBg, [accent[200], accent[800], accent[900]])
        const fg = mixRgba(rawFg, unselectedBg, 0.35)
        expect(tab.backgroundColor.equals(unselectedBg)).toBe(true)
        expect(labelSpan("MCP").fg.equals(fg)).toBe(true)
        expect(spanOf("2").fg.equals(fg)).toBe(true)
      }
    }
    const expectSkill = (selected: boolean) => {
      const tab = nodeOf(view, "mcp-skill-bar.tab-skill")
      expect((labelSpan("SKILL").attributes & TextAttributes.BOLD) !== 0).toBe(selected)
      if (selected) {
        const selectedBg = green
        const countBg = mixRgba(selectedBg, bgBase, 0.32)
        expect(tab.backgroundColor.equals(selectedBg)).toBe(true)
        expect(labelSpan("SKILL").fg.equals(pickContrastColor(selectedBg, [bgBase, textBase]))).toBe(true)
        expect(spanOf("1").fg.equals(pickContrastColor(countBg, [bgBase, textBase]))).toBe(true)
      } else {
        const unselectedBg = mixRgba(bgBase, green, 0.26)
        const rawFg = pickContrastColor(unselectedBg, [green, mixRgba(green, textBase, 0.55)])
        const fg = mixRgba(rawFg, unselectedBg, 0.35)
        expect(tab.backgroundColor.equals(unselectedBg)).toBe(true)
        expect(labelSpan("SKILL").fg.equals(fg)).toBe(true)
        expect(spanOf("1").fg.equals(fg)).toBe(true)
      }
    }
    expectMcp(activeTab === "mcp")
    expectSkill(activeTab === "skill")
    const selectedBg = activeTab === "mcp" ? accent[200] : green
    const unselectedBg = activeTab === "mcp" ? mixRgba(bgBase, accent[400], 0.30) : mixRgba(bgBase, green, 0.26)
    expect(relativeLuminance(selectedBg)).toBeGreaterThan(relativeLuminance(unselectedBg))
  }, { width: 50, height: 12 })
})

test("switch=off hides SKILL and disables tab.skill in the raw global layer while the dialog still reaches SKILL management", async () => {
  const sharedInit = {
    collapsed: false, activeTab: "skill", switch: "on", scope: "model",
    preview: "left-click", mention: "right-click", token: "listing", state: "on",
  }
  const [memory, setMemory] = createStore(sharedInit)
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    settings: { switch: "off" },
    storage: {
      memory: () => [memory, (mutation: (draft: typeof sharedInit) => void) => setMemory(produce(mutation))],
    },
  })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("MCP  0") && frame.includes("No MCP servers configured"))
    expect(memory.activeTab).toBe("mcp")
    expect(view.captureCharFrame()).not.toContain("SKILL ")
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-skill")).toBeUndefined()
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-mcp")).toBeDefined()
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.manage")).toBeDefined()
    const global = host.rawLayers().find((layer) => layer.mode === "global")!
    expect(global).toBeDefined()
    const tabSkill = global.commands?.find((command) => command.id === "opencode-skills-mcp-tui.tab.skill")
    expect(tabSkill).toBeDefined()
    expect(tabSkill!.enabled?.()).toBe(false)
    // The filtered runtime command list omits the disabled command.
    expect(context.keymap.commands().find((command) => command.id === "opencode-skills-mcp-tui.tab.skill")).toBeUndefined()

    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    expect(nodeOf(view, "manager-dialog.nav.skill")).toBeDefined()
    view.mockInput.pressKey("TAB")
    await view.flush()
    view.mockInput.pressKey("TAB")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    expect(nodeOf(view, "manager-skill.one")).toBeDefined()
    expect(nodeOf(view, "manager-skill.add")).toBeDefined()
  })
})

test("zero MCP servers keep MCP 0, the empty state, gear access and the native manager entry", async () => {
  const context = makeContext({
    mcpServers: () => [],
    prefs: { activeTab: "mcp", collapsed: false },
  })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("MCP  0") && frame.includes("No MCP servers configured"))
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.manage")).toBeDefined()
    await clickNode(view, "mcp-skill-bar.manage")
    await view.waitForFrame((frame) => frame.includes("0 active · 0 errors · 0/0 servers"))
    expect(nodeOf(view, "manager-mcp.native")).toBeDefined()
    expect(cell(view, "manager-mcp.native")).toBe("Open native MCP management")
    view.mockInput.pressEnter()
    await view.waitFor(() => host.dispatches.includes("mcp.list"))
    await view.flush()
    expect(view.renderer.root.findDescendantById("manager-dialog.nav")).toBeUndefined()
    expect(host.dispatches.at(-1)).toBe("mcp.list")
  })
})

test("native MCP entry runs clearSelection, dialog.clear then dispatch(mcp.list) strictly in order without nested dialogs", async () => {
  const order: string[] = []
  const forbidden: string[] = []
  const layers: (() => KeymapLayer)[] = []
  let dialogRender: (() => any) | undefined
  const context = makeContext({
    prefs: { activeTab: "mcp", collapsed: false },
    clearSelection: () => { order.push("clearSelection") },
    onDialogShow: (render) => { dialogRender = render },
    onDialogClear: () => { order.push("dialog.clear") },
    keymap: {
      layer: (factory) => { layers.push(factory) },
      dispatch: (id) => { order.push(`dispatch:${id}`) },
      commands: () => [],
    },
  })
  const dialog = context.ui.dialog as any
  for (const name of ["confirm", "prompt", "select", "alert"]) {
    dialog[name] = () => { forbidden.push(name); order.push(`dialog.${name}`) }
  }
  const cleanup = plugin.setup!(context) as () => void
  let view: Awaited<ReturnType<typeof testRender>> | undefined
  try {
    const global = layers.map((factory) => factory()).find((layer) => layer.mode === "global")!
    expect(global).toBeDefined()
    const manage = global.commands!.find((command) => command.id === "opencode-skills-mcp-tui.manage")!
    manage.run!()
    expect(dialogRender).toBeDefined()
    view = await testRender(() => <box width="100%" height="24">{dialogRender!()}</box>, { width: 80, height: 26 })
    await view.waitForFrame((frame) => frame.includes("Open native MCP management"))
    const modal = layers.map((factory) => factory()).find((layer) => layer.mode === "modal" && layer.priority === 10)!
    expect(modal).toBeDefined()
    const returnCommand = modal.commands!.find((command) => typeof command.bind === "string" && command.bind.split(",").includes("return"))!
    expect(returnCommand).toBeDefined()
    order.length = 0
    returnCommand.run!()
    expect(order).toEqual(["clearSelection", "dialog.clear", "dispatch:mcp.list"])
    expect(forbidden).toEqual([])
  } finally {
    cleanup()
    view?.renderer.destroy()
  }
})

test("modal keymap layer is registered once with a stable id-less command array and settings keys work while idle", async () => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    expect(view.captureCharFrame()).not.toContain("MCP & Skills")
    expect(nodeOf(view, "manager-dialog.nav")).toBeDefined()
    expect(host.rawLayers().filter((layer) => layer.mode === "modal")).toHaveLength(1)
    const modal = modalLayerOf(host)!
    const commands = modal.commands!
    expect(commands).toHaveLength(10)
    for (const command of commands) {
      expect("id" in command).toBe(false)
      expect(typeof command.bind).toBe("string")
      expect(typeof command.run).toBe("function")
    }
    expect(commands.map((command) => command.enabled?.())).toEqual(Array(10).fill(true))
    for (const bind of ["escape", "tab", "shift+tab", "up", "down", "home", "end", "left", "right", "return"]) {
      expect(commands.some((command) => typeof command.bind === "string" && command.bind.split(",").includes(bind))).toBe(true)
    }

    // Settings left/right cycle the selected value without switching pages.
    view.mockInput.pressArrow("right")
    await view.waitForFrame((frame) => /Show sidebar\s+off/.test(frame))
    expect(nodeOf(view, "skills-sider.options")).toBeDefined()
    expect(nodeOf(view, "manager-dialog.nav.settings")).toBeDefined()
    expect(view.captureCharFrame()).toContain("Sidebar Display")
    expect(host.rawLayers().find((layer) => layer.mode === "modal")!.commands).toBe(commands)
    view.mockInput.pressArrow("left")
    await view.waitForFrame((frame) => /Show sidebar\s+on/.test(frame))

    // tab switches pages and keeps the same command array reference.
    view.mockInput.pressKey("TAB")
    await view.waitForFrame((frame) => frame.includes("Open native MCP management"))
    expect(modalLayerOf(host)!.commands).toBe(commands)
    view.mockInput.pressKey("TAB")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    expect(modalLayerOf(host)!.commands).toBe(commands)

    // busy disables every command, then restores them when the import failure settles.
    await clickNode(view, "manager-skill.add")
    await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
    await view.flush()
    view.mockInput.typeText("/tmp/t6b-no-such-skill-source")
    await view.flush()
    modalCommandOf(host, "return").run!()
    expect(modalLayerOf(host)!.commands!.map((command) => command.enabled?.())).toEqual(Array(10).fill(false))
    await waitUntil(view, () => modalCommandOf(host, "return").enabled?.() === true, 3000)
    expect(nodeOf(view, "manager-skill.add-input")).toBeDefined()
  })
})

test("add form protects path input from scope keys and left/right toggles scope only in the scope field", async () => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    await openSkillManagerPage(view, host)
    await clickNode(view, "manager-skill.add")
    await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
    await view.flush()
    const target = "/tmp/t6b-add_1.2/~home"
    view.mockInput.typeText(target)
    await view.flush()
    expect(view.captureCharFrame()).toContain(target)
    expect(nodeOf(view, "manager-skill.add-input")).toBeDefined()

    modalCommandOf(host, "tab").run!()
    await view.waitForFrame((frame) => frame.includes("Scope: Project (.opencode/skills)"))
    expect(view.captureCharFrame()).toContain("Source directory (absolute path or ~/)")
    expect(view.renderer.root.findDescendantById("manager-skill.add-input")).toBeUndefined()
    view.mockInput.typeText("abc")
    await view.flush()
    expect(view.renderer.root.findDescendantById("manager-skill.add-input")).toBeUndefined()

    modalCommandOf(host, "right").run!()
    await view.waitForFrame((frame) => frame.includes("Scope: User (~/.config/opencode/skills)"))
    modalCommandOf(host, "left").run!()
    await view.waitForFrame((frame) => frame.includes("Scope: Project (.opencode/skills)"))

    // tab only cycles add fields; it does not switch dialog pages.
    modalCommandOf(host, "tab").run!()
    await view.flush()
    expect(view.captureCharFrame()).toContain("Source directory (absolute path or ~/)")
    expect(view.renderer.root.findDescendantById("manager-skill.add-submit")).toBeDefined()
    modalCommandOf(host, "shift+tab").run!()
    await view.flush()
    modalCommandOf(host, "shift+tab").run!()
    await view.waitForFrame((frame) => frame.includes("Scope: Project (.opencode/skills)"))
    await view.flush()
    expect(nodeOf(view, "manager-skill.add-input")).toBeDefined()
    const frame = view.captureCharFrame()
    expect(frame).toContain(target)
    expect(frame).not.toContain(target + "abc")
    expect(frame).toContain("Source directory (absolute path or ~/)")
  })
})

test("add path field disables modal left/right and lets the input edit at the cursor position", async () => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    await openSkillManagerPage(view, host)
    await clickNode(view, "manager-skill.add")
    await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
    await view.flush()
    expect(modalCommandOf(host, "left").enabled?.() === false).toBe(true)
    expect(modalCommandOf(host, "right").enabled?.() === false).toBe(true)
    expect(modalCommandOf(host, "tab").enabled?.() === true).toBe(true)

    view.mockInput.typeText("abc/def")
    await view.waitForFrame((frame) => frame.includes("abc/def"))
    view.mockInput.pressArrow("left")
    await view.flush()
    view.mockInput.typeText("X")
    await view.waitForFrame((frame) => frame.includes("abc/deXf"))
    expect(view.captureCharFrame()).toContain("abc/deXf")
    expect(view.captureCharFrame()).not.toContain("abc/def")

    // Leaving and returning to the path field preserves the edited value.
    modalCommandOf(host, "tab").run!()
    await view.waitForFrame((frame) => frame.includes("Scope: Project (.opencode/skills)"))
    expect(view.renderer.root.findDescendantById("manager-skill.add-input")).toBeUndefined()
    expect(modalCommandOf(host, "left").enabled?.() === true).toBe(true)
    modalCommandOf(host, "shift+tab").run!()
    await view.waitForFrame((frame) => frame.includes("abc/deXf"))
    expect(nodeOf(view, "manager-skill.add-input")).toBeDefined()
    expect(modalCommandOf(host, "left").enabled?.() === false).toBe(true)
    expect(modalCommandOf(host, "right").enabled?.() === false).toBe(true)
  })
})

test("manager SKILL list keeps denied registered skills while detail reports model-visible: no", async () => {
  const deny = [{ action: "skill", resource: "foo", effect: "deny" }]
  const context = makeContext({
    skills: () => [{ id: "foo", name: "foo", description: "Foo", content: "Foo body" }],
    agents: () => [{ id: "build", permissions: deny }],
    prefs: { activeTab: "skill", collapsed: false },
  })
  await withSider(context, async (view, host) => {
    // Sidebar model-visible scope still hides the denied skill.
    await view.waitForFrame((frame) => frame.includes("No model-visible skills"))
    expect(view.captureCharFrame()).not.toContain("• foo")
    await openSkillManagerPage(view, host)
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    expect(nodeOf(view, "manager-skill.foo")).toBeDefined()
    expect(cell(view, "manager-skill.foo")).toContain("foo")
    await clickNode(view, "manager-skill.foo")
    await view.waitForFrame((frame) => frame.includes("name: foo") && frame.includes("model-visible: no"))
    expect(view.captureCharFrame()).toContain("model-visible: no")
    await clickNode(view, "manager-skill.detail.back")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    expect(nodeOf(view, "manager-skill.foo")).toBeDefined()
  })
})

test("sub-view state machine: nav resets add, missing detail returns with warning, and confirm-trash defaults to Cancel", async () => {
  const directory = mkdtempSync(join(tmpdir(), "skills-state-machine-"))
  const workspace = realpathSync.native(directory)
  const skillDir = join(workspace, ".opencode", "skills", "foo")
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: foo\ndescription: Foo\n---\nbody\n")
  let available: any[] = [
    { id: "foo", name: "foo", description: "Foo", path: join(skillDir, "SKILL.md"), content: "" },
    { id: "one", name: "One", description: "One", content: "" },
  ]
  const context = makeContext({
    skills: () => available,
    session: () => ({ agent: "build", location: { directory: workspace } }),
  })
  Object.assign(context, { location: { directory: workspace } })
  try {
    await withSider(context, async (view, host) => {
      await openSkillManagerPage(view, host)
      await view.waitForFrame((frame) => frame.includes("foo") && frame.includes("One"))

      // Nav from the add form resets the sub-view back to the SKILL list.
      await clickNode(view, "manager-skill.add")
      await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
      await clickNode(view, "manager-dialog.nav.mcp")
      await view.waitForFrame((frame) => frame.includes("0 active · 0 errors · 0/0 servers"))
      await clickNode(view, "manager-dialog.nav.skill")
      await view.waitForFrame((frame) => frame.includes("skills · proj ") && frame.includes("+ Import skill from local directory…"))
      expect(view.captureCharFrame()).not.toContain("Source directory")

      // A detail target that disappears automatically returns to the list with a warning notice.
      await clickNode(view, "manager-skill.one")
      await view.waitForFrame((frame) => frame.includes("name: One") && frame.includes("Back"))
      available = [available[0]]
      context.data.location.skill.invalidate(context.location)
      await context.data.location.skill.sync(context.location)
      await view.waitForFrame((frame) => frame.includes("Skill is no longer registered; list refreshed"))
      const footer = nodeOf(view, "manager-dialog.footer")
      expect(cell(view, "manager-dialog.footer")).toBe("Skill is no longer registered; list refreshed")
      expect(view.captureSpans().lines[footer.y].spans.find((span) => span.text.includes("Skill is no longer"))!.fg.equals(RGBA.fromHex("#ffaa00"))).toBe(true)
      expect(nodeOf(view, "manager-skill.add")).toBeDefined()

      // Confirm-trash defaults to Cancel: return backs out without touching the skill directory.
      await clickNode(view, "manager-skill.foo")
      await view.waitForFrame((frame) => frame.includes("name: foo") && frame.includes("Move to trash"))
      await clickNode(view, "manager-skill.detail.trash")
      await view.waitForFrame((frame) => frame.includes("Move to trash: foo") && frame.includes("Cancel"))
      modalCommandOf(host, "return").run!()
      await view.waitForFrame((frame) => frame.includes("skills · proj "))
      expect(existsSync(join(skillDir, "SKILL.md"))).toBe(true)
      expect(existsSync(join(workspace, ".opencode", ".skill-trash"))).toBe(false)
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("busy import ignores escape and tab until the action settles while keeping the add sub-view", async () => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    await openSkillManagerPage(view, host)
    await clickNode(view, "manager-skill.add")
    await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
    await view.flush()
    view.mockInput.typeText("/tmp/t6b-busy-no-source-here")
    await view.flush()
    modalCommandOf(host, "return").run!()
    // All of this runs before the async import settles.
    modalCommandOf(host, "escape").run!()
    modalCommandOf(host, "tab").run!()
    expect(modalLayerOf(host)!.commands!.every((command) => command.enabled?.() === false)).toBe(true)
    await view.flush()
    expect(view.captureCharFrame()).toContain("Source directory (absolute path or ~/)")
    await waitUntil(view, () => modalCommandOf(host, "return").enabled?.() === true, 3000)
    await view.flush()
    expect(view.captureCharFrame()).toContain("Source directory (absolute path or ~/)")
    expect(nodeOf(view, "manager-skill.add-input")).toBeDefined()
  })
})

function makeAliasedWorkspace(prefix: string) {
  const realRoot = realpathSync.native(mkdtempSync(join(tmpdir(), prefix)))
  // Same absolute parent directory: works on Windows too (no `/tmp`), and the alias is
  // resolved by canonicalPathSync via realpathSync.native.
  const aliasRoot = join(dirname(realRoot), `${prefix}alias-${Math.random().toString(36).slice(2, 10)}`)
  if (process.platform === "win32") {
    // Absolute-target junction needs no symlink privilege on Windows.
    try { symlinkSync(realRoot, aliasRoot, "junction") } catch { symlinkSync(realRoot, aliasRoot, "dir") }
  } else {
    symlinkSync(realRoot, aliasRoot, "dir")
  }
  const realWorkspace = join(realRoot, "ws")
  const aliasWorkspace = join(aliasRoot, "ws")
  return { realRoot, aliasRoot, realWorkspace, aliasWorkspace }
}

function cleanupAliasedWorkspace(paths: { realRoot: string; aliasRoot: string }) {
  try { rmSync(paths.aliasRoot, { force: true }) } catch {
    try { rmdirSync(paths.aliasRoot) } catch {}
  }
  rmSync(paths.realRoot, { recursive: true, force: true })
}

test("manager import under an aliased workspace reports success without a false warning", async () => {
  const paths = makeAliasedWorkspace("skills-admin-a-")
  const { realRoot, aliasWorkspace, realWorkspace } = paths
  const sourceDir = join(aliasWorkspace, "..", "src", "foo")
  mkdirSync(join(realRoot, "src", "foo"), { recursive: true })
  writeFileSync(join(realRoot, "src", "foo", "SKILL.md"), "---\nname: foo\ndescription: Imported\n---\nbody\n")
  writeFileSync(join(realRoot, "src", "foo", "note.txt"), "hello")
  mkdirSync(join(realWorkspace, ".opencode", "skills"), { recursive: true })
  let registry: any[] = []
  let syncCalls = 0
  const toasts: any[] = []
  const successColor = RGBA.fromHex("#22c55e")
  const warningColor = RGBA.fromHex("#ffaa00")
  const context = makeContext({
    skills: () => registry,
    skillSync: async () => { syncCalls++ },
    session: () => ({ agent: "build", location: { directory: aliasWorkspace } }),
    toastShow: (options) => { toasts.push(options) },
  })
  Object.assign(context, { location: { directory: aliasWorkspace } })
  context.theme.text.feedback.success.base = successColor
  context.theme.text.feedback.warning.base = warningColor
  try {
    await withSider(context, async (view, host) => {
      await openSkillManagerPage(view, host)
      await view.waitForFrame((frame) => frame.includes("+ Import skill from local directory…"))
      await clickNode(view, "manager-skill.add")
      await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
      await view.flush()
      view.mockInput.typeText(sourceDir)
      await view.flush()
      expect(view.captureCharFrame()).toMatch(/src[\\/]foo/)
      registry = [{
        id: "foo", name: "foo", description: "Imported",
        path: join(aliasWorkspace, ".opencode", "skills", "foo", "SKILL.md"), content: "",
      }]
      await clickNode(view, "manager-skill.add-submit")
      await waitUntil(view, () => toasts.some((toast) => toast.title === "Skills"), 3000)
      await view.waitForFrame((frame) => frame.includes('Imported skill "foo"'))
      expect(toasts.at(-1)).toMatchObject({ variant: "success", title: "Skills" })
      expect(toasts.some((toast) => toast.variant === "warning")).toBe(false)
      expect(cell(view, "manager-dialog.footer")).toMatch(/^Imported skill "foo" into/)
      const footer = nodeOf(view, "manager-dialog.footer")
      expect(view.captureSpans().lines[footer.y].spans.find((span) => span.text.includes("Imported skill"))!.fg.equals(successColor)).toBe(true)
      expect(existsSync(join(realWorkspace, ".opencode", "skills", "foo", "SKILL.md"))).toBe(true)
      expect(readFileSync(join(realWorkspace, ".opencode", "skills", "foo", "note.txt"), "utf8")).toBe("hello")
      const staging = join(realWorkspace, ".opencode", ".skill-staging")
      expect(!existsSync(staging) || readdirSync(staging).length === 0).toBe(true)
      const syncAfter = syncCalls
      await Bun.sleep(700)
      await view.flush()
      expect(syncCalls).toBe(syncAfter)
      expect(toasts.some((toast) => toast.variant === "warning")).toBe(false)
    })
  } finally {
    cleanupAliasedWorkspace(paths)
  }
})

test("trash under an aliased workspace warns after the 600ms recheck while the registry keeps the alias entry", async () => {
  const paths = makeAliasedWorkspace("skills-admin-b-")
  const { realWorkspace, aliasWorkspace } = paths
  const skillDir = join(realWorkspace, ".opencode", "skills", "foo")
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: foo\ndescription: Imported\n---\nbody\n")
  const registry = [{
    id: "foo", name: "foo", description: "Imported",
    path: join(aliasWorkspace, ".opencode", "skills", "foo", "SKILL.md"), content: "",
  }]
  let syncCalls = 0
  const toasts: any[] = []
  const successColor = RGBA.fromHex("#22c55e")
  const warningColor = RGBA.fromHex("#ffaa00")
  const context = makeContext({
    skills: () => registry,
    skillSync: async () => { syncCalls++ },
    session: () => ({ agent: "build", location: { directory: aliasWorkspace } }),
    toastShow: (options) => { toasts.push(options) },
  })
  Object.assign(context, { location: { directory: aliasWorkspace } })
  context.theme.text.feedback.success.base = successColor
  context.theme.text.feedback.warning.base = warningColor
  try {
    await withSider(context, async (view, host) => {
      await openSkillManagerPage(view, host)
      await view.waitForFrame((frame) => frame.includes("foo") && frame.includes("+ Import skill"))
      await clickNode(view, "manager-skill.foo")
      await view.waitForFrame((frame) => frame.includes("name: foo") && frame.includes("Move to trash"))
      await clickNode(view, "manager-skill.detail.trash")
      await view.waitForFrame((frame) => frame.includes("Move to trash: foo") && frame.includes("Cancel"))
      const syncBefore = syncCalls
      await clickNode(view, "manager-skill.trash.confirm")
      await waitUntil(view, () => toasts.some((toast) => toast.variant === "warning"), 3000)
      await view.waitForFrame((frame) => frame.includes("Files updated (foo)"))
      const warning = toasts.find((toast) => toast.variant === "warning")!
      expect(warning).toMatchObject({ title: "Skills", variant: "warning", duration: 7000 })
      expect(warning.message).toMatch(/^Files updated \(foo\), but OpenCode's skill registry has not refreshed yet/)
      expect(syncCalls - syncBefore).toBeGreaterThanOrEqual(2)
      expect(existsSync(join(skillDir, "SKILL.md"))).toBe(false)
      const trashRoot = join(realWorkspace, ".opencode", ".skill-trash")
      expect(existsSync(trashRoot)).toBe(true)
      const trashName = readdirSync(trashRoot).find((name) => name.endsWith("-foo"))
      expect(trashName).toBeDefined()
      expect(existsSync(join(trashRoot, trashName!, "SKILL.md"))).toBe(true)
      expect(cell(view, "manager-dialog.footer")).toMatch(/^Files updated \(foo\)/)
      const footer = nodeOf(view, "manager-dialog.footer")
      expect(view.captureSpans().lines[footer.y].spans.find((span) => span.text.includes("Files updated"))!.fg.equals(warningColor)).toBe(true)
      expect(nodeOf(view, "manager-skill.add")).toBeDefined()
    })
  } finally {
    cleanupAliasedWorkspace(paths)
  }
})

test("trash succeeds without a second 600ms recheck once the registry drops the removed alias entry", async () => {
  const paths = makeAliasedWorkspace("skills-admin-c-")
  const { realWorkspace, aliasWorkspace } = paths
  const skillDir = join(realWorkspace, ".opencode", "skills", "foo")
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(join(skillDir, "SKILL.md"), "---\nname: foo\ndescription: Imported\n---\nbody\n")
  let registry: any[] = [{
    id: "foo", name: "foo", description: "Imported",
    path: join(aliasWorkspace, ".opencode", "skills", "foo", "SKILL.md"), content: "",
  }]
  let syncCalls = 0
  const toasts: any[] = []
  const successColor = RGBA.fromHex("#22c55e")
  const warningColor = RGBA.fromHex("#ffaa00")
  const context = makeContext({
    skills: () => registry,
    skillSync: async () => { syncCalls++ },
    session: () => ({ agent: "build", location: { directory: aliasWorkspace } }),
    toastShow: (options) => { toasts.push(options) },
  })
  Object.assign(context, { location: { directory: aliasWorkspace } })
  context.theme.text.feedback.success.base = successColor
  context.theme.text.feedback.warning.base = warningColor
  try {
    await withSider(context, async (view, host) => {
      await openSkillManagerPage(view, host)
      await view.waitForFrame((frame) => frame.includes("foo") && frame.includes("+ Import skill"))
      await clickNode(view, "manager-skill.foo")
      await view.waitForFrame((frame) => frame.includes("name: foo") && frame.includes("Move to trash"))
      await clickNode(view, "manager-skill.detail.trash")
      await view.waitForFrame((frame) => frame.includes("Move to trash: foo") && frame.includes("Cancel"))
      const syncBefore = syncCalls
      registry = []
      await clickNode(view, "manager-skill.trash.confirm")
      await waitUntil(view, () => toasts.some((toast) => toast.variant === "success"), 2000)
      await view.waitForFrame((frame) => frame.includes('Moved skill "foo" to trash'))
      const success = toasts.find((toast) => toast.variant === "success")!
      expect(success).toMatchObject({ title: "Skills", variant: "success", duration: 5000 })
      expect(syncCalls - syncBefore).toBe(1)
      expect(toasts.some((toast) => toast.variant === "warning")).toBe(false)
      const footer = nodeOf(view, "manager-dialog.footer")
      expect(view.captureSpans().lines[footer.y].spans.find((span) => span.text.includes('Moved skill'))!.fg.equals(successColor)).toBe(true)
      expect(existsSync(skillDir)).toBe(false)
      await Bun.sleep(750)
      await view.flush()
      expect(toasts.some((toast) => toast.variant === "warning")).toBe(false)
      expect(syncCalls - syncBefore).toBe(1)
    })
  } finally {
    cleanupAliasedWorkspace(paths)
  }
})

test("user scope import succeeds when any affected location registry reflects the new skill", async () => {
  const workspace = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-admin-user-import-")))
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-admin-home-")))
  const other = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-admin-default-")))
  const sourceParent = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-admin-src-")))
  const sourceDir = join(sourceParent, "foo")
  mkdirSync(sourceDir, { recursive: true })
  writeFileSync(join(sourceDir, "SKILL.md"), "---\nname: foo\ndescription: Foo\n---\nbody\n")
  const skillMdPath = join(home, ".config", "opencode", "skills", "foo", "SKILL.md")
  const syncLocations: string[] = []
  const toasts: any[] = []
  const homeSpy = spyOn(os, "homedir").mockReturnValue(home)
  const context = makeContext({
    skills: (location) => {
      if (location.directory === workspace && existsSync(skillMdPath)) {
        return [{ id: "foo", name: "foo", description: "Foo", path: skillMdPath, content: "" }]
      }
      return []
    },
    skillSync: (location) => { syncLocations.push(location.directory) },
    session: () => ({ agent: "build", location: { directory: workspace } }),
    toastShow: (options) => { toasts.push(options) },
  })
  Object.assign(context, { location: { directory: workspace } })
  context.data.location.default = () => ({ directory: other })
  try {
    await withSider(context, async (view, host) => {
      await openSkillManagerPage(view, host)
      await clickNode(view, "manager-skill.add")
      await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
      await view.flush()
      view.mockInput.typeText(sourceDir)
      await view.flush()
      modalCommandOf(host, "tab").run!()
      await view.waitForFrame((frame) => frame.includes("Scope: Project (.opencode/skills)"))
      modalCommandOf(host, "right").run!()
      await view.waitForFrame((frame) => frame.includes("Scope: User (~/.config/opencode/skills)"))
      const syncBefore = syncLocations.length
      await clickNode(view, "manager-skill.add-submit")
      await waitUntil(view, () => toasts.some((toast) => toast.title === "Skills"), 400)
      expect(toasts.some((toast) => toast.variant === "warning")).toBe(false)
      expect(toasts.at(-1)).toMatchObject({ variant: "success", title: "Skills" })
      await view.waitForFrame((frame) => frame.includes('Imported skill "foo"'))
      expect(syncLocations.length - syncBefore).toBe(2)
      expect(syncLocations.slice(syncBefore).toSorted()).toEqual([workspace, other].toSorted())
      expect(existsSync(skillMdPath)).toBe(true)
      expect(existsSync(join(workspace, ".opencode"))).toBe(false)
      await Bun.sleep(750)
      await view.flush()
      expect(toasts.some((toast) => toast.variant === "warning")).toBe(false)
      expect(syncLocations.length - syncBefore).toBe(2)
    }, { width: 120, height: 28 })
  } finally {
    homeSpy.mockRestore()
    for (const dir of [workspace, home, other, sourceParent]) rmSync(dir, { recursive: true, force: true })
  }
})

test("user scope trash still requires every affected location to drop the skill", async () => {
  const workspace = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-admin-user-trash-")))
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-admin-home-")))
  const other = realpathSync.native(mkdtempSync(join(tmpdir(), "skills-admin-default-")))
  const skillDir = join(home, ".config", "opencode", "skills", "foo")
  mkdirSync(skillDir, { recursive: true })
  const skillMdPath = join(skillDir, "SKILL.md")
  writeFileSync(skillMdPath, "---\nname: foo\ndescription: Foo\n---\nbody\n")
  const staleEntry = { id: "foo", name: "foo", description: "Foo", path: skillMdPath, content: "" }
  const syncLocations: string[] = []
  const toasts: any[] = []
  const homeSpy = spyOn(os, "homedir").mockReturnValue(home)
  const context = makeContext({
    skills: (location) => {
      if (location.directory === workspace) return existsSync(skillMdPath) ? [staleEntry] : []
      if (location.directory === other) return [staleEntry] // stale registry never drops the removed entry
      return []
    },
    skillSync: (location) => { syncLocations.push(location.directory) },
    session: () => ({ agent: "build", location: { directory: workspace } }),
    toastShow: (options) => { toasts.push(options) },
  })
  Object.assign(context, { location: { directory: workspace } })
  context.data.location.default = () => ({ directory: other })
  try {
    await withSider(context, async (view, host) => {
      await openSkillManagerPage(view, host)
      await view.waitForFrame((frame) => frame.includes("foo") && frame.includes("+ Import skill"))
      await clickNode(view, "manager-skill.foo")
      await view.waitForFrame((frame) => frame.includes("name: foo") && frame.includes("Move to trash"))
      await clickNode(view, "manager-skill.detail.trash")
      await view.waitForFrame((frame) => frame.includes("Move to trash: foo") && frame.includes("Cancel"))
      const syncBefore = syncLocations.length
      await clickNode(view, "manager-skill.trash.confirm")
      await waitUntil(view, () => toasts.some((toast) => toast.variant === "warning"), 3000)
      const warning = toasts.find((toast) => toast.variant === "warning")!
      expect(warning.message).toMatch(/^Files updated \(foo\), but OpenCode's skill registry has not refreshed yet/)
      expect(syncLocations.length - syncBefore).toBe(4)
      expect(existsSync(skillDir)).toBe(false)
      expect(existsSync(join(workspace, ".opencode"))).toBe(false)
    }, { width: 120, height: 28 })
  } finally {
    homeSpy.mockRestore()
    for (const dir of [workspace, home, other]) rmSync(dir, { recursive: true, force: true })
  }
})

test("manager skill rows never invent ghosts for loaded IDs missing from the registry", async () => {
  const context = makeContext({
    skills: () => [],
    messages: () => [{ type: "skill", skill: "ghost", name: "ghost" }],
  })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => normalizeDots(frame).includes("• ghost"))
    await openSkillManagerPage(view, host)
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    expect(view.renderer.root.findDescendantById("manager-skill.ghost")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain("ghost")
    expect(nodeOf(view, "manager-skill.add")).toBeDefined()
  })
})

test("palette tab commands expand a production-default collapsed sidebar and switch content", async () => {
  const context = makeContext({
    useProductionDefaults: true,
    skills: () => [{ id: "one", name: "One", description: "One" }],
  })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("▶") && frame.includes("MCP  0"))
    expect(view.captureCharFrame()).not.toContain("One")
    context.keymap.dispatch("opencode-skills-mcp-tui.tab.skill")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("• One"))
    expect(view.captureCharFrame()).toContain("SKILL  1")
    expect(view.captureCharFrame()).not.toContain("No MCP servers configured")
    context.keymap.dispatch("opencode-skills-mcp-tui.tab.mcp")
    await view.waitForFrame((frame) => frame.includes("▼") && frame.includes("No MCP servers configured"))
    expect(view.captureCharFrame()).not.toContain("• One")
  })
})

test("late legacy hydration migrates once and writes settingsVersion 2 with the listing token", async () => {
  const writes: any[] = []
  let capturedInitial: any
  let hydrate!: () => void
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    storage: {
      store: (_key: string, options: { initial: object }) => {
        capturedInitial = options.initial
        const [state, setState] = createStore(structuredClone(options.initial) as any)
        hydrate = () => setState(produce((draft: any) => {
          delete draft.settingsVersion
          Object.assign(draft, { switch: "on", scope: "registered", token: "off", state: "on", preview: "left-click", mention: "right-click" })
        }))
        return [state, async (mutation: (draft: any) => void) => {
          const draft = JSON.parse(JSON.stringify(state)) as any
          mutation(draft)
          writes.push(structuredClone(draft))
          setState(draft)
        }]
      },
    },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("One"))
    expect(capturedInitial.settingsVersion).toBe(CURRENT_SETTINGS_VERSION)
    expect(capturedInitial.token).toBe("listing")
    expect(writes).toEqual([])
    hydrate()
    await waitUntil(view, () => writes.length > 0, 2000)
    expect(writes).toHaveLength(1)
    expect(writes[0]).toMatchObject({ settingsVersion: CURRENT_SETTINGS_VERSION, token: "listing", scope: "registered" })
    await view.waitForFrame((frame) => frame.includes("SKILL  1"))
    expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
    expect(view.captureCharFrame()).not.toContain("~")
  }, { width: 60, height: 16 })
})

test("explicit v2 off token choice persists across restarts while the removed option stays out of the settings page", async () => {
  const directory = mkdtempSync(join(tmpdir(), "skills-token-v2-off-"))
  writeFileSync(join(directory, "settings.json"), JSON.stringify({ ...defaultStoredSettings(), token: "off" }))
  const terminal = () => makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    storage: {
      store: (key: string, options: { initial: object }) => {
        const file = join(directory, `${key}.json`)
        const load = () => existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : structuredClone(options.initial)
        const [state, setState] = createStore(load())
        return [state, async (update: (draft: object) => void) => {
          await Promise.resolve()
          const draft = load()
          update(draft)
          writeFileSync(file, JSON.stringify(draft))
          setState(draft)
        }]
      },
    },
  })
  try {
    let saved: any
    await withSider(terminal(), async (view, host) => {
      await view.waitForFrame((frame) => frame.includes("One"))
      expect(view.renderer.root.findDescendantById("skills-panel.one.tokens")).toBeUndefined()
      await host.change("scope")
      saved = JSON.parse(readFileSync(join(directory, "settings.json"), "utf8"))
      expect(saved).toMatchObject({ token: "off", scope: "registered", settingsVersion: CURRENT_SETTINGS_VERSION })
    })
    await withSider(terminal(), async (view, host) => {
      await view.waitForFrame((frame) => frame.includes("One"))
      expect(view.renderer.root.findDescendantById("skills-panel.one.tokens")).toBeUndefined()
      expect(view.renderer.root.findDescendantById("skills-panel.meta")).toBeUndefined()
      host.open()
      await view.waitForFrame((frame) => frame.includes("Show sidebar"))
      expect(view.captureCharFrame()).not.toContain("Token estimation")
      expect(view.captureCharFrame()).not.toContain("Header counts")
      expect(view.renderer.root.findDescendantById("skills-sider.token")).toBeUndefined()
      expect(view.renderer.root.findDescendantById("skills-sider.state")).toBeUndefined()
      expect(JSON.parse(readFileSync(join(directory, "settings.json"), "utf8"))).toEqual(saved)
    })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test("fresh default settings instances stay isolated across plugin setups", async () => {
  const initialRefs: any[] = []
  const stores: any[] = []
  const make = () => makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    storage: {
      store: (_key: string, options: { initial: object }) => {
        initialRefs.push(options.initial)
        const [state, setState] = createStore(structuredClone(options.initial) as any)
        stores.push({ state, setState })
        return [state, async (mutation: (draft: any) => void) => { setState(produce(mutation)) }]
      },
    },
  })
  const cleanupA = plugin.setup!(make()) as () => void
  const cleanupB = plugin.setup!(make()) as () => void
  try {
    expect(initialRefs[0]).not.toBe(initialRefs[1])
    expect(initialRefs[0]).toEqual(initialRefs[1])
    expect(initialRefs[0]).toMatchObject({ settingsVersion: CURRENT_SETTINGS_VERSION, token: "listing" })
    stores[0].setState("token", "off")
    expect(stores[1].state.token).toBe("listing")
    expect(initialRefs[1].token).toBe("listing")
    const first = defaultStoredSettings()
    const second = defaultStoredSettings()
    expect(first).not.toBe(second)
    first.token = "off"
    expect(second.token).toBe("listing")
    expect(defaultStoredSettings().token).toBe("listing")
  } finally {
    cleanupA()
    cleanupB()
  }
})

test("cleanup disposes migration and linkage effects so later store changes write nothing", async () => {
  const [settingsState, setSettingsState] = createStore(defaultStoredSettings() as any)
  const [memoryState, setMemoryState] = createStore({
    collapsed: false, activeTab: "skill", switch: "on", scope: "model",
    preview: "left-click", mention: "right-click", token: "listing", state: "on",
  })
  let settingsWrites = 0
  let memoryWrites = 0
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    storage: {
      store: () => [settingsState, async (mutation: (draft: any) => void) => {
        settingsWrites++
        setSettingsState(produce(mutation))
      }],
      memory: () => [memoryState, (mutation: (draft: any) => void) => {
        memoryWrites++
        setMemoryState(produce(mutation))
      }],
    },
  })
  let cleaned = false
  const cleanup = plugin.setup!(context) as () => void
  const runCleanup = () => { if (!cleaned) { cleaned = true; cleanup() } }
  try {
    await Bun.sleep(0)
    expect(settingsWrites).toBe(0)
    expect(memoryWrites).toBe(0)
    runCleanup()
    settingsWrites = 0
    memoryWrites = 0
    setSettingsState(produce((draft: any) => {
      delete draft.settingsVersion
      draft.token = "off"
      draft.switch = "off"
    }))
    setMemoryState(produce((draft: any) => { draft.activeTab = "skill" }))
    await Bun.sleep(25)
    expect(settingsWrites).toBe(0)
    expect(memoryWrites).toBe(0)
  } finally {
    runCleanup()
  }
})

test("header renders divider and refresh before gear; hover and click refresh invoke MCP/skill refresh", async () => {
  const mcpInvalidates: any[] = []
  const mcpSyncs: any[] = []
  const muted = RGBA.fromHex("#8b949e")
  const textBase = RGBA.fromHex("#e6edf3")
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [{ name: "srv", status: { status: "connected" } }],
    prefs: { activeTab: "mcp", collapsed: false },
    mcpServerInvalidate: (location) => mcpInvalidates.push(location),
    mcpServerSync: async (location) => { mcpSyncs.push(location) },
  })
  Object.assign(context.theme.text, { muted, base: textBase })
  const invSpy = spyOn(context.data.location.skill, "invalidate")
  const syncSpy = spyOn(context.data.location.skill, "sync")
  const agentSyncSpy = spyOn(context.data.location.agent, "sync")
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("MCP  1") && frame.includes("srv"))
    const header = nodeOf(view, "mcp-skill-bar.header")
    const layout = computeHeaderLayout({ width: header.width, switchOn: true, mcpCount: 1, skillCount: 1 })
    expect(layout.dividerWidth).toBe(1)
    expect(layout.refreshWidth).toBe(2)
    const divider = nodeOf(view, "mcp-skill-bar.divider")
    const refresh = nodeOf(view, "mcp-skill-bar.refresh")
    const manage = nodeOf(view, "mcp-skill-bar.manage")
    expect(divider.width).toBe(1)
    expect(refresh.width).toBe(2)
    expect(cell(view, "mcp-skill-bar.divider")).toBe("│")
    expect(cell(view, "mcp-skill-bar.refresh")).toBe("↻")
    expect(divider.x + divider.width).toBe(refresh.x)
    expect(refresh.x + refresh.width).toBe(manage.x)
    expect(manage.x + manage.width).toBe(header.x + header.width)

    const refreshFg = () => (refresh.getChildren()[0] as any).fg
    await view.mockMouse.moveTo(refresh.x + 1, refresh.y)
    await view.flush()
    expect(refresh.backgroundColor.equals(context.theme.background.raised.base)).toBe(true)
    expect(refreshFg().equals(textBase)).toBe(true)
    await view.mockMouse.moveTo(divider.x, divider.y)
    await view.flush()
    expect(refresh.backgroundColor?.equals(context.theme.background.raised.base) ?? false).toBe(false)
    expect(refreshFg().equals(muted)).toBe(true)

    invSpy.mockClear()
    syncSpy.mockClear()
    agentSyncSpy.mockClear()
    mcpInvalidates.length = 0
    mcpSyncs.length = 0
    await clickNode(view, "mcp-skill-bar.refresh")
    await waitUntil(view, () =>
      invSpy.mock.calls.length === 1 && mcpInvalidates.length === 1 && mcpSyncs.length === 1
      && syncSpy.mock.calls.length >= 1 && agentSyncSpy.mock.calls.length >= 1)
    expect(invSpy.mock.calls[0][0]).toEqual(context.location)
    expect(mcpInvalidates[0]).toEqual(context.location)
    expect(mcpSyncs[0]).toEqual(context.location)
    expect(syncSpy.mock.calls.some(([location]) => JSON.stringify(location) === JSON.stringify(context.location))).toBe(true)
    expect(agentSyncSpy.mock.calls.some(([location]) => JSON.stringify(location) === JSON.stringify(context.location))).toBe(true)
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
    expect(view.captureCharFrame()).toContain("srv")
    // Divider has no click behavior.
    await clickNode(view, "mcp-skill-bar.divider")
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
    expect(view.captureCharFrame()).toContain("srv")
  }, { width: 60, height: 16 })
})

test("refresh ignores reentry while running, styles the button muted and reports failures with an error toast", async () => {
  const pending = Promise.withResolvers<void>()
  const invalidates: any[] = []
  const toasts: any[] = []
  let shouldFail = false
  const muted = RGBA.fromHex("#8b949e")
  const textBase = RGBA.fromHex("#e6edf3")
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [{ name: "srv", status: { status: "connected" } }],
    prefs: { activeTab: "mcp", collapsed: false },
    mcpServerInvalidate: (location) => invalidates.push(location),
    mcpServerSync: async () => {
      await pending.promise
      if (shouldFail) throw new Error("mcp boom")
    },
    toastShow: (toast) => toasts.push(toast),
  })
  Object.assign(context.theme.text, { muted, base: textBase })
  const skillInv = spyOn(context.data.location.skill, "invalidate")
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("MCP  1") && frame.includes("srv"))
    await Bun.sleep(0)
    skillInv.mockClear()
    invalidates.length = 0
    toasts.length = 0
    const refresh = nodeOf(view, "mcp-skill-bar.refresh")
    const refreshFg = () => (refresh.getChildren()[0] as any).fg

    await clickNode(view, "mcp-skill-bar.refresh")
    await waitUntil(view, () => invalidates.length === 1 && skillInv.mock.calls.length === 1)
    // Clicks while refreshing are ignored by the TUI guard.
    await clickNode(view, "mcp-skill-bar.refresh")
    await clickNode(view, "mcp-skill-bar.refresh")
    expect(invalidates.length).toBe(1)
    expect(skillInv.mock.calls.length).toBe(1)
    expect(toasts.length).toBe(0)
    await view.mockMouse.moveTo(refresh.x + 1, refresh.y)
    await view.flush()
    expect(refreshFg().equals(muted)).toBe(true)

    pending.resolve()
    await waitUntil(view, () => refreshFg().equals(textBase))
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
    expect(view.captureCharFrame()).toContain("srv")

    shouldFail = true
    await clickNode(view, "mcp-skill-bar.refresh")
    await waitUntil(view, () => toasts.length === 1)
    expect(toasts[0]).toMatchObject({ variant: "error", title: "MCP & Skills" })
    expect(toasts[0].message).toContain("Failed to refresh MCP and skills: mcp boom")
    await waitUntil(view, () => refreshFg().equals(textBase))
    expect(cell(view, "mcp-skill-bar.toggle")).toBe("▼")
  }, { width: 60, height: 16 })
})

test("refresh button cycles the braille spinner while refreshing for the minimum duration and then restores ↻", async () => {
  const pending = Promise.withResolvers<void>()
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [{ name: "srv", status: { status: "connected" } }],
    prefs: { activeTab: "mcp", collapsed: false },
    mcpServerSync: async () => { await pending.promise },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("MCP  1") && frame.includes("srv"))
    const isSpinnerFrame = (text: string) => (SPINNER_FRAMES as readonly string[]).includes(text)
    expect(cell(view, "mcp-skill-bar.refresh")).toBe("↻")
    const started = Date.now()
    await clickNode(view, "mcp-skill-bar.refresh")
    await waitUntil(view, () => isSpinnerFrame(cell(view, "mcp-skill-bar.refresh")))

    pending.resolve()
    const seen = new Set<string>([cell(view, "mcp-skill-bar.refresh")])
    for (let index = 0; index < 2; index++) {
      await Bun.sleep(SPINNER_INTERVAL_MS)
      await view.flush()
      const glyph = cell(view, "mcp-skill-bar.refresh")
      expect(isSpinnerFrame(glyph)).toBe(true)
      seen.add(glyph)
    }
    expect(seen.size).toBeGreaterThanOrEqual(2)
    // Minimum visible spin keeps the spinner on screen even after sync settled.
    expect(Date.now() - started).toBeLessThan(400)

    await waitUntil(view, () => cell(view, "mcp-skill-bar.refresh") === "↻", 3000)
    expect(Date.now() - started).toBeGreaterThanOrEqual(380)
    expect(cell(view, "mcp-skill-bar.refresh")).toBe("↻")
  }, { width: 60, height: 16 })
})

test("refresh reconnects failed MCP servers, re-syncs state and restores their original row position", async () => {
  const [rev, setRev] = createSignal(0)
  const servers: any[] = [
    { name: "alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "connected" } },
  ]
  const calls: any[] = []
  const invalidates: any[] = []
  const syncs: any[] = []
  const toasts: any[] = []
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => { rev(); return [...servers] },
    prefs: { activeTab: "mcp", collapsed: false },
    mcpServerInvalidate: (location) => invalidates.push(location),
    mcpServerSync: async (location) => { syncs.push(location) },
    mcpConnect: async (input) => {
      calls.push(input)
      const index = servers.findIndex((server) => server.name === input.server)
      if (index >= 0) servers[index] = { ...servers[index], status: { status: "connected" } }
      setRev((value) => value + 1)
    },
    toastShow: (toast) => toasts.push(toast),
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("beta") && frame.includes("Error") && frame.includes("MCP  3"))
    const rowY = (name: string) => nodeOf(view, `mcp-panel.${name}`).y
    expect(rowY("beta")).toBeLessThan(rowY("alpha"))
    invalidates.length = 0
    syncs.length = 0
    toasts.length = 0
    await clickNode(view, "mcp-skill-bar.refresh")
    await waitUntil(view, () =>
      calls.length === 1 && syncs.length === 2 && invalidates.length === 2
      && rowY("alpha") < rowY("beta") && rowY("beta") < rowY("gamma"))
    expect(calls).toEqual([{ server: "beta", location: { directory: process.cwd() } }])
    expect(invalidates).toEqual([context.location, context.location])
    expect(syncs).toEqual([context.location, context.location])
    expect(toasts).toEqual([])
    expect(view.captureCharFrame()).not.toContain("Error")
    for (const name of ["alpha", "beta", "gamma"]) {
      expect(cell(view, `mcp-panel.${name}.status`)).toBe("Connected")
    }
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.status-dot")).toBeUndefined()
    const header = nodeOf(view, "mcp-skill-bar.header")
    expect(view.captureSpans().lines[header.y].spans.some((span) => span.text.includes("•"))).toBe(false)
  }, { width: 60, height: 14 })
})

test("refresh reconnects only failed MCP servers and leaves needs_auth, disabled and connected servers untouched", async () => {
  const servers = [
    { name: "alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "needs_auth", error: "login" } },
    { name: "delta", status: { status: "disabled" } },
    { name: "epsilon", status: { status: "connected" } },
  ]
  const calls: any[] = []
  const invalidates: any[] = []
  const syncs: any[] = []
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [...servers],
    prefs: { activeTab: "mcp", collapsed: false },
    mcpServerInvalidate: (location) => invalidates.push(location),
    mcpServerSync: async (location) => { syncs.push(location) },
    mcpConnect: async (input) => { calls.push(input) },
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("beta") && frame.includes("gamma") && frame.includes("MCP  5"))
    invalidates.length = 0
    syncs.length = 0
    await clickNode(view, "mcp-skill-bar.refresh")
    await waitUntil(view, () => calls.length === 1 && syncs.length === 2 && invalidates.length === 2)
    expect(calls).toEqual([{ server: "beta", location: { directory: process.cwd() } }])
    expect(invalidates).toEqual([context.location, context.location])
    expect(syncs).toEqual([context.location, context.location])
    expect(cell(view, "mcp-panel.beta.status")).toBe("Error")
    expect(cell(view, "mcp-panel.gamma.status")).toBe("Sign in")
    expect(cell(view, "mcp-panel.delta.status")).toBe("Disabled")
    // Remaining errors stay pinned in original relative order; healthy/disabled keep original order.
    const rowY = (name: string) => nodeOf(view, `mcp-panel.${name}`).y
    expect(rowY("beta")).toBeLessThan(rowY("gamma"))
    expect(rowY("gamma")).toBeLessThan(rowY("alpha"))
    expect(rowY("alpha")).toBeLessThan(rowY("delta"))
    expect(rowY("delta")).toBeLessThan(rowY("epsilon"))
  }, { width: 60, height: 16 })
})

test("refresh reports a reconnect failure toast and keeps Error when the server remains failed", async () => {
  const servers: any[] = [
    { name: "beta", status: { status: "failed", error: "boom" } },
    { name: "alpha", status: { status: "connected" } },
  ]
  const calls: any[] = []
  const invalidates: any[] = []
  const syncs: any[] = []
  const toasts: any[] = []
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [...servers],
    prefs: { activeTab: "mcp", collapsed: false },
    mcpServerInvalidate: (location) => invalidates.push(location),
    mcpServerSync: async (location) => { syncs.push(location) },
    mcpConnect: async (input) => {
      calls.push(input)
      throw new Error("connect refused")
    },
    toastShow: (toast) => toasts.push(toast),
  })
  await withPanel(context, async (view) => {
    await view.waitForFrame((frame) => frame.includes("beta") && frame.includes("Error"))
    invalidates.length = 0
    syncs.length = 0
    await clickNode(view, "mcp-skill-bar.refresh")
    await waitUntil(view, () => toasts.length === 1)
    expect(calls).toEqual([{ server: "beta", location: { directory: process.cwd() } }])
    expect(invalidates).toEqual([context.location, context.location])
    expect(syncs).toEqual([context.location, context.location])
    expect(toasts[0]).toMatchObject({ variant: "error", title: "MCP & Skills" })
    expect(toasts[0].message).toContain("Failed to reconnect MCP server beta: connect refused")
    expect(toasts[0].message).toContain("Failed to refresh MCP and skills:")
    expect(cell(view, "mcp-panel.beta.status")).toBe("Error")
    expect(nodeOf(view, "mcp-panel.beta").y).toBeLessThan(nodeOf(view, "mcp-panel.alpha").y)
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.status-dot")).toBeUndefined()
  }, { width: 60, height: 12 })
})

test("manager dialog has four pages and tab cycles MCP, SKILL, Filter and Settings with Show sidebar on and off", async () => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    for (const page of ["mcp", "skill", "filter", "settings"]) {
      expect(nodeOf(view, `manager-dialog.nav.${page}`)).toBeDefined()
    }
    expect(view.captureCharFrame()).toContain("Filter")
    view.mockInput.pressKey("TAB")
    await view.waitForFrame((frame) => frame.includes("0 active · 0 errors · 0/0 servers"))
    view.mockInput.pressKey("TAB")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    view.mockInput.pressKey("TAB")
    await view.waitForFrame((frame) => frame.includes("MCP status") && frame.includes("Clear filters"))
    view.mockInput.pressKey("TAB")
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    modalCommandOf(host, "shift+tab").run!()
    await view.waitForFrame((frame) => frame.includes("MCP status") && frame.includes("MCP name"))
  })

  const offContext = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    settings: { switch: "off" },
  })
  await withSider(offContext, async (view, host) => {
    await view.waitForFrame((frame) => frame.includes("MCP  0") && frame.includes("No MCP servers configured"))
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    expect(nodeOf(view, "manager-dialog.nav.filter")).toBeDefined()
    await clickNode(view, "manager-dialog.nav.filter")
    await view.waitForFrame((frame) => frame.includes("MCP status") && frame.includes("SKILL name"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    await clickNode(view, "manager-dialog.nav.mcp")
    await view.waitForFrame((frame) => frame.includes("0 active · 0 errors · 0/0 servers"))
    await clickNode(view, "manager-dialog.nav.settings")
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Visible skills"))
  })
})

test("Filter page cycles enums, edits text with enter/escape, commits on other row, clears and remembers filters", async () => {
  const context = makeContext({
    skills: () => [{ id: "one", name: "One", description: "One" }],
    mcpServers: () => [
      { name: "Alpha", status: { status: "connected" } },
      { name: "beta", status: { status: "failed", error: "boom" } },
    ],
  })
  await withSider(context, async (view, host) => {
    await openFilterManagerPage(view, host)
    const frame = () => view.captureCharFrame()
    expect(frame()).toMatch(/MCP status\s+All/)
    expect(frame()).toMatch(/MCP name\s+\(all\)/)
    expect(frame()).toMatch(/SKILL source\s+All/)
    expect(frame()).toMatch(/SKILL name\s+\(all\)/)
    expect(frame()).toContain("tab next page · ↑/↓ select · ←/→ / enter change · esc close")

    view.mockInput.pressKey("HOME")
    for (const status of ["Connected", "Pending", "Failed", "Disabled", "Needs auth", "All"]) {
      view.mockInput.pressArrow("right")
      await view.waitForFrame((current) => new RegExp(`MCP status\\s+${status}`).test(current))
    }
    view.mockInput.pressEnter()
    await view.waitForFrame((current) => /MCP status\s+Connected/.test(current))
    view.mockInput.pressArrow("left")
    await view.waitForFrame((current) => /MCP status\s+All/.test(current))

    view.mockInput.pressArrow("down")
    view.mockInput.pressArrow("down")
    await view.flush()
    view.mockInput.pressArrow("right")
    await view.waitForFrame((current) => /SKILL source\s+proj/.test(current))
    view.mockInput.pressEnter()
    await view.waitForFrame((current) => /SKILL source\s+user/.test(current))
    view.mockInput.pressArrow("left")
    await view.waitForFrame((current) => /SKILL source\s+proj/.test(current))

    view.mockInput.pressArrow("up")
    await view.flush()
    view.mockInput.pressEnter()
    await view.waitForFrame((current) => current.includes("type to filter · enter done · esc cancel"))
    expect(nodeOf(view, "manager-filter.input")).toBeDefined()
    for (const bind of ["tab", "shift+tab", "up", "down", "home", "end", "left", "right"]) {
      expect(modalCommandOf(host, bind).enabled?.()).toBe(false)
    }
    expect(modalCommandOf(host, "escape").enabled?.()).toBe(true)
    expect(modalCommandOf(host, "return").enabled?.()).toBe(true)
    view.mockInput.typeText("zz")
    await view.waitForFrame((current) => current.includes("zz"))
    view.mockInput.pressArrow("left")
    view.mockInput.pressArrow("right")
    await view.flush()
    expect(frame()).toContain("type to filter · enter done · esc cancel")
    expect(frame()).not.toContain("Show sidebar")

    await host.escape()
    await view.waitForFrame((current) => /MCP name\s+\(all\)/.test(current) && current.includes("tab next page"))
    // Enter opens editing; Enter commits the text and exits editing.
    view.mockInput.pressEnter()
    await view.waitForFrame((current) => current.includes("type to filter · enter done · esc cancel"))
    view.mockInput.typeText("Alpha")
    await view.waitForFrame((current) => /MCP name\s+Alpha/.test(current))
    view.mockInput.pressEnter()
    await view.waitForFrame((current) => /MCP name\s+Alpha/.test(current) && current.includes("tab next page"))
    expect(view.renderer.root.findDescendantById("manager-filter.input")).toBeUndefined()

    // Clicking another row commits the current text first, then performs the row action.
    view.mockInput.pressEnter()
    await view.waitForFrame((current) => current.includes("type to filter · enter done · esc cancel"))
    view.mockInput.typeText("2")
    await view.waitForFrame((current) => /MCP name\s+Alpha2/.test(current))
    await clickNode(view, "manager-filter.skillSource")
    await view.waitForFrame((current) => /MCP name\s+Alpha2/.test(current) && /SKILL source\s+user/.test(current))
    expect(view.renderer.root.findDescendantById("manager-filter.input")).toBeUndefined()

    // Close and reopen: terminal memory keeps the filters.
    await host.escape()
    await waitUntil(view, () => view.renderer.root.findDescendantById("manager-dialog.nav") === undefined)
    host.open()
    await view.waitForFrame((current) => current.includes("Show sidebar") && current.includes("Display scope"))
    await clickNode(view, "manager-dialog.nav.filter")
    await view.waitForFrame((current) => /MCP name\s+Alpha2/.test(current) && /SKILL source\s+user/.test(current))

    await clickNode(view, "manager-filter.clear")
    await view.waitForFrame((current) => /MCP name\s+\(all\)/.test(current) && /SKILL source\s+All/.test(current) && current.includes("Filters cleared"))
    expect(cell(view, "manager-dialog.footer")).toBe("Filters cleared")
  })
})

test("filters apply immediately to MCP and SKILL manager lists without changing the sidebar", async () => {
  const skills = [
    { id: "proj-one", name: "Project Alpha", description: "Project", path: join(process.cwd(), ".opencode", "skills", "proj-one", "SKILL.md"), content: "" },
    { id: "user-one", name: "User Beta", description: "User", path: join(os.homedir(), ".config", "opencode", "skills", "user-one", "SKILL.md"), content: "" },
  ]
  const servers = [
    { name: "Alpha", status: { status: "connected" } },
    { name: "beta", status: { status: "failed", error: "boom" } },
  ]
  const context = makeContext({ skills: () => skills, mcpServers: () => servers, prefs: { activeTab: "mcp", collapsed: false } })
  await withSider(context, async (view, host) => {
    await view.waitForFrame((current) => current.includes("MCP  2") && current.includes("beta"))
    await openFilterManagerPage(view, host)
    // MCP status All -> Connected -> Pending -> Failed
    for (const status of ["Connected", "Pending", "Failed"]) {
      view.mockInput.pressArrow("right")
      await view.waitForFrame((current) => new RegExp(`MCP status\\s+${status}`).test(current))
    }
    // SKILL source row (0 -> 2) All -> proj
    view.mockInput.pressArrow("down")
    view.mockInput.pressArrow("down")
    await view.flush()
    view.mockInput.pressArrow("right")
    await view.waitForFrame((current) => /SKILL source\s+proj/.test(current))
    await clickNode(view, "manager-dialog.nav.mcp")
    await view.waitForFrame((current) => current.includes("1 active · 1 errors · 1/2 servers"))
    expect(nodeOf(view, "manager-mcp.beta")).toBeDefined()
    expect(view.renderer.root.findDescendantById("manager-mcp.Alpha")).toBeUndefined()
    expect(nodeOf(view, "manager-mcp.native")).toBeDefined()
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((current) => current.includes("skills · proj "))
    expect(nodeOf(view, "manager-skill.proj-one")).toBeDefined()
    expect(view.renderer.root.findDescendantById("manager-skill.user-one")).toBeUndefined()
    // Sidebar list/header counts are unaffected by manager filters.
    await host.escape()
    await waitUntil(view, () => view.renderer.root.findDescendantById("manager-dialog.nav") === undefined)
    expect(cell(view, "mcp-skill-bar.tab-skill.count")).toBe("2")
    expect(view.renderer.root.findDescendantById("mcp-skill-bar.tab-mcp")).toBeDefined()
  })
})

const filterMcpServers = [
  { name: "Alpha", status: { status: "connected" } },
  { name: "beta", status: { status: "failed", error: "boom" } },
  { name: "Gamma", status: { status: "disabled" } },
  { name: "delta", status: { status: "pending" } },
  { name: "Epsilon", status: { status: "needs_auth", error: "login" } },
]

test.each([
  ["all", ["Alpha", "beta", "Gamma", "delta", "Epsilon"]],
  ["connected", ["Alpha"]],
  ["pending", ["delta"]],
  ["failed", ["beta"]],
  ["disabled", ["Gamma"]],
  ["needs_auth", ["Epsilon"]],
] as const)("manager MCP list filters by status %s with filtered/total meta and native row", async (mcpStatus, expected) => {
  const context = makeContext({
    mcpServers: () => filterMcpServers,
    prefs: {
      filters: { ...DEFAULT_MANAGER_FILTERS, mcpStatus },
    },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.mcp")
    await view.waitForFrame((frame) => frame.includes(`1 active · 2 errors · ${expected.length}/5 servers`))
    for (const server of filterMcpServers) {
      const node = view.renderer.root.findDescendantById(`manager-mcp.${server.name}`)
      expect(node !== undefined).toBe(expected.includes(server.name))
    }
    expect(nodeOf(view, "manager-mcp.native")).toBeDefined()
  })
})

test.each([
  ["ALP", ["Alpha"]],
  ["bet", ["beta"]],
  ["zzz", []],
] as const)("manager MCP list filters by case-insensitive name substring %s and keeps the native row", async (mcpName, expected) => {
  const context = makeContext({
    mcpServers: () => filterMcpServers,
    prefs: { filters: { ...DEFAULT_MANAGER_FILTERS, mcpName } },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.mcp")
    await view.waitForFrame((frame) => frame.includes(`1 active · 2 errors · ${expected.length}/5 servers`))
    for (const server of filterMcpServers) {
      expect(view.renderer.root.findDescendantById(`manager-mcp.${server.name}`) !== undefined).toBe(expected.includes(server.name))
    }
    expect(nodeOf(view, "manager-mcp.native")).toBeDefined()
    if (expected.length === 0) {
      await view.waitForFrame((frame) => frame.includes("No MCP servers match current filters"))
      // End/Enter on an empty filtered list activates the native row without going out of bounds.
      view.mockInput.pressKey("END")
      view.mockInput.pressEnter()
      await waitUntil(view, () => host.dispatches.includes("mcp.list"))
    }
  })
})

const filterSkills = [
  { id: "proj-one", name: "Project Alpha", description: "Project", path: join(process.cwd(), ".opencode", "skills", "proj-one", "SKILL.md"), content: "" },
  { id: "user-one", name: "User Beta", description: "User", path: join(os.homedir(), ".config", "opencode", "skills", "user-one", "SKILL.md"), content: "" },
  { id: "plug-one", name: "Plugin Gamma", description: "Plugin", path: "/tmp/node_modules/some-plugin/skills/plug-one/SKILL.md", content: "" },
  { id: "core-one", name: "Core Delta", description: "Core", path: "/builtin/core-one.md", content: "" },
  { id: "ext-one", name: "External Epsilon", description: "External", path: "/srv/external/ext-one/SKILL.md", content: "" },
]

test.each([
  ["all", ["proj-one", "user-one", "plug-one", "core-one", "ext-one"]],
  ["proj", ["proj-one"]],
  ["user", ["user-one"]],
  ["plug", ["plug-one"]],
  ["core", ["core-one"]],
  ["ext", ["ext-one"]],
] as const)("manager SKILL list filters by source %s and keeps the import row", async (skillSource, expected) => {
  const context = makeContext({
    skills: () => filterSkills,
    prefs: { filters: { ...DEFAULT_MANAGER_FILTERS, skillSource } },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    for (const skill of filterSkills) {
      expect(view.renderer.root.findDescendantById(`manager-skill.${skill.id}`) !== undefined).toBe(expected.includes(skill.id))
    }
    expect(nodeOf(view, "manager-skill.add")).toBeDefined()
  })
})

test.each([
  ["project alpha", ["proj-one"]],
  ["USER-ONE", ["user-one"]],
  ["ext", ["ext-one"]],
  ["zzz", []],
] as const)("manager SKILL list filters by case-insensitive name/id substring %s, keeps add row and clamps index", async (skillName, expected) => {
  const context = makeContext({
    skills: () => filterSkills,
    prefs: { filters: { ...DEFAULT_MANAGER_FILTERS, skillName } },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    for (const skill of filterSkills) {
      expect(view.renderer.root.findDescendantById(`manager-skill.${skill.id}`) !== undefined).toBe(expected.includes(skill.id))
    }
    expect(nodeOf(view, "manager-skill.add")).toBeDefined()
    if (expected.length === 0) {
      await view.waitForFrame((frame) => frame.includes("No skills match current filters"))
      view.mockInput.pressKey("END")
      view.mockInput.pressEnter()
      await view.waitForFrame((frame) => frame.includes("Source directory (absolute path or ~/)"))
      await host.escape()
      await view.waitForFrame((frame) => frame.includes("skills · proj "))
    }
  })
})

test("filtered SKILL list still opens detail and confirm-trash from the full skill set", async () => {
  const context = makeContext({
    skills: () => filterSkills,
    prefs: { filters: { ...DEFAULT_MANAGER_FILTERS, skillSource: "proj" } },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    expect(nodeOf(view, "manager-skill.proj-one")).toBeDefined()
    expect(view.renderer.root.findDescendantById("manager-skill.user-one")).toBeUndefined()
    await clickNode(view, "manager-skill.proj-one")
    await view.waitForFrame((frame) => frame.includes("name: Project Alpha") && frame.includes("Move to trash"))
    await clickNode(view, "manager-skill.detail.trash")
    await view.waitForFrame((frame) => frame.includes("Move to trash: Project Alpha") && frame.includes("Cancel"))
    await clickNode(view, "manager-skill.trash.cancel")
    await view.waitForFrame((frame) => frame.includes("skills · proj "))
    expect(nodeOf(view, "manager-skill.proj-one")).toBeDefined()
    expect(nodeOf(view, "manager-skill.add")).toBeDefined()
  })
})

test("Settings page shows the plugin version row while other manager pages hide it and settings navigation stays 5 rows", async () => {
  const context = makeContext({ skills: () => [{ id: "one", name: "One", description: "One" }] })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    const version = nodeOf(view, "manager-dialog.version")
    expect(cell(view, "manager-dialog.version")).toBe("v1.1.3")
    expect(version.height).toBe(1)
    expect(version.y).toBeLessThan(nodeOf(view, "manager-dialog.footer").y)
    const versionSpan = view.captureSpans().lines[version.y].spans.find((span) => span.text.includes("v1.1.3"))!
    expect(versionSpan.fg.equals(context.theme.text.muted)).toBe(true)
    for (const key of ["switch", "scope", "visibleSkills", "preview", "mention"]) {
      expect(nodeOf(view, `skills-sider.${key}`)).toBeDefined()
    }
    // Settings rows still cycle across exactly the 5 options; version is not a selectable row.
    view.mockInput.pressKey("HOME")
    for (let index = 0; index < 5; index++) view.mockInput.pressArrow("down")
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    expect(nodeOf(view, "skills-sider.switch").backgroundColor.equals(context.theme.surface("dialog").background.action.primary.focused)).toBe(true)
    expect(cell(view, "manager-dialog.version")).toBe("v1.1.3")

    for (const page of ["mcp", "skill", "filter"] as const) {
      await clickNode(view, `manager-dialog.nav.${page}`)
      await view.flush()
      expect(view.renderer.root.findDescendantById("manager-dialog.version")).toBeUndefined()
    }
    await clickNode(view, "manager-dialog.nav.settings")
    await view.waitForFrame((frame) => frame.includes("Show sidebar") && frame.includes("Display scope"))
    expect(cell(view, "manager-dialog.version")).toBe("v1.1.3")
  })
})

test("SKILL page meta counts all registered skills by source and shows visible/total when filtered", async () => {
  const context = makeContext({
    skills: () => filterSkills,
    prefs: { filters: { ...DEFAULT_MANAGER_FILTERS, skillSource: "proj" } },
  })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("1/5 skills · proj 1 · user 1 · plug 1 · core 1 · ext 1"))
    expect(cell(view, "manager-skill.meta")).toBe("1/5 skills · proj 1 · user 1 · plug 1 · core 1 · ext 1")

    await clickNode(view, "manager-dialog.nav.filter")
    await view.waitForFrame((frame) => frame.includes("MCP status") && frame.includes("SKILL name"))
    await clickNode(view, "manager-filter.clear")
    await view.waitForFrame((frame) => frame.includes("Filters cleared"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("5 skills · proj 1 · user 1 · plug 1 · core 1 · ext 1"))
    expect(cell(view, "manager-skill.meta")).toBe("5 skills · proj 1 · user 1 · plug 1 · core 1 · ext 1")
  })
})

test("SKILL page meta shows zero source categories and works for an empty list", async () => {
  const skills = [
    { id: "p1", name: "P1", description: "", path: join(process.cwd(), ".opencode", "skills", "p1", "SKILL.md"), content: "" },
    { id: "p2", name: "P2", description: "", path: join(process.cwd(), ".opencode", "skills", "p2", "SKILL.md"), content: "" },
    { id: "e1", name: "E1", description: "", path: "/srv/external/e1/SKILL.md", content: "" },
  ]
  const context = makeContext({ skills: () => skills })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("3 skills · proj 2 · user 0 · plug 0 · core 0 · ext 1"))
    expect(cell(view, "manager-skill.meta")).toBe("3 skills · proj 2 · user 0 · plug 0 · core 0 · ext 1")
  })

  const emptyContext = makeContext({ skills: () => [] })
  await withSider(emptyContext, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("0 skills · proj 0 · user 0 · plug 0 · core 0 · ext 0"))
    expect(cell(view, "manager-skill.meta")).toBe("0 skills · proj 0 · user 0 · plug 0 · core 0 · ext 0")
    expect(nodeOf(view, "manager-skill.add")).toBeDefined()
  })
})

test("SKILL page meta stays a single truncated line at narrow widths", async () => {
  const context = makeContext({ skills: () => filterSkills })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("5 skills · proj 1"))
    const meta = nodeOf(view, "manager-skill.meta")
    expect(meta.height).toBe(1)
    expect(meta.width).toBeGreaterThan(0)
    const metaLine = view.captureCharFrame().split("\n")[meta.y]
    expect(metaLine.trimEnd().length).toBeLessThanOrEqual(meta.x + meta.width)
    expect(nodeOf(view, "manager-skill.add").y).toBeGreaterThan(meta.y)
  }, { width: 44, height: 16 })
})

test("manager SKILL list token column estimates SKILL.md content bytes/4 while detail keeps the listing estimate", async () => {
  const skills = [
    { id: "empty", name: "Empty", description: "Empty", content: "" },
    { id: "tiny", name: "Tiny", description: "Tiny", content: "abcd" },
    { id: "big", name: "Big", description: "Big", content: "x".repeat(4800) },
    { id: "hidden", name: "Hidden Body", content: "y".repeat(5200) },
  ]
  expect(estimateTokens(skills[0].content)).toBe(0)
  expect(estimateTokens(skills[1].content)).toBe(1)
  expect(estimateTokens(skills[2].content)).toBe(1200)
  expect(estimateTokens(skills[3].content)).toBe(1300)
  expect(estimateSkillTokens(skills[3], "listing")).toBe(0)
  const context = makeContext({ skills: () => skills })
  await withSider(context, async (view, host) => {
    host.open()
    await view.waitForFrame((frame) => frame.includes("Show sidebar"))
    await clickNode(view, "manager-dialog.nav.skill")
    await view.waitForFrame((frame) => frame.includes("4 skills · proj 0 · user 0 · plug 0 · core 0 · ext 4"))

    expect(cell(view, "manager-skill.empty")).toContain("~0")
    expect(cell(view, "manager-skill.tiny")).toContain("~1")
    expect(cell(view, "manager-skill.big")).toContain("~1.2k")
    expect(cell(view, "manager-skill.hidden")).toContain("~1.3k")
    const listingBig = `~${formatTokenCount(estimateSkillTokens(skills[2], "listing")!)}`
    expect(listingBig).not.toBe("~1.2k")
    expect(cell(view, "manager-skill.big")).not.toContain(listingBig)
    expect(cell(view, "manager-skill.hidden")).not.toContain("~0")

    // Hidden/no-description skill: list uses content size (>0), detail still reports listing estimate ~0.
    await clickNode(view, "manager-skill.hidden")
    await view.waitForFrame((frame) => frame.includes("name: Hidden Body"))
    expect(view.captureCharFrame()).toContain("tokens: ~0 (list entry estimate)")
    await clickNode(view, "manager-skill.detail.back")
    await view.waitForFrame((frame) => frame.includes("4 skills · proj 0 · user 0 · plug 0 · core 0 · ext 4"))

    // Detail page keeps the original listing estimate wording even when content estimate differs.
    await clickNode(view, "manager-skill.big")
    await view.waitForFrame((frame) => frame.includes("name: Big"))
    expect(view.captureCharFrame()).toContain(`tokens: ${listingBig} (list entry estimate)`)
    expect(view.captureCharFrame()).not.toContain("tokens: ~1.2k")
  })
})
