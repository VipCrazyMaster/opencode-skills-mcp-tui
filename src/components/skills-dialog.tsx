/** @jsxImportSource @opentui/solid */

import { CliRenderEvents } from "@opentui/core"
import type { MouseEvent, ScrollBoxRenderable } from "@opentui/core"
import type { LocationRef, McpServer } from "@opencode/client"
import type { Plugin } from "@opencode/plugin/tui"
import { useTerminalDimensions } from "@opentui/solid"
import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import { dirname } from "node:path"
import type { SkillDisplayMode, SkillTokenMode } from "../skill-data"
import { estimateSkillTokens, estimateTokens, formatTokenCount } from "../skill-data"
import type { AdminActionResult } from "../skill-admin"
import { DEFAULT_MANAGER_FILTERS } from "../sidebar-types"
import type { DialogPage, ManagerFilters, McpStatusFilter, SkillAdminRow, SkillSourceFilter } from "../sidebar-types"
import { VISIBLE_SKILL_VALUES } from "../settings-migrate"
import { countSkillSources, sourceFullLabel, sourceShortLabel } from "../skill-source"
import { isMcpErrorStatus } from "../mcp-data"
import { PLUGIN_VERSION_LABEL } from "../version"

export type { SkillAdminRow } from "../sidebar-types"

export type SkillClickAction = "left-click" | "middle-click" | "right-click" | "off"
export type SkillsSiderSettings = {
  switch: "off" | "on"
  scope: SkillDisplayMode
  visibleSkills: number
  preview: SkillClickAction
  mention: SkillClickAction
  token: SkillTokenMode
  state: "on" | "off"
}

export interface SkillsDialogProps {
  ctx: Plugin.Context
  initialPage: DialogPage
  settings: Accessor<SkillsSiderSettings>
  onChange: (update: Partial<SkillsSiderSettings>) => void
  servers: Accessor<McpServer[]>
  filters: Accessor<ManagerFilters>
  onChangeFilters: (update: Partial<ManagerFilters>) => void
  onServerRetry: (server: McpServer) => void
  onOpenNativeMcp: () => void
  skillItems: Accessor<SkillAdminRow[]>
  location: Accessor<LocationRef>
  onImportSkill: (sourceDir: string, scope: "project" | "user") => Promise<AdminActionResult>
  onTrashSkill: (skill: SkillAdminRow) => Promise<AdminActionResult>
}

type SettingOption = {
  key: keyof SkillsSiderSettings
  label?: string
  category: string
  values: readonly (string | number)[]
  labels?: readonly string[]
}

const OPTIONS: SettingOption[] = [
  { key: "switch", label: "Show sidebar", category: "Sidebar Display", values: ["off", "on"] },
  { key: "scope", label: "Display scope", category: "Sidebar Display", values: ["model", "registered", "loaded"], labels: ["model-visible", "registered", "loaded-only"] },
  { key: "visibleSkills", label: "Visible skills", category: "Sidebar Display", values: VISIBLE_SKILL_VALUES },
  { key: "preview", label: "Skill overview", category: "Mouse actions", values: ["left-click", "middle-click", "right-click", "off"] },
  { key: "mention", label: "Insert @mention", category: "Mouse actions", values: ["left-click", "middle-click", "right-click", "off"] },
]

type NoticeVariant = "error" | "warning" | "success" | "info"
type Notice = { variant: NoticeVariant; text: string }
type SkillSubView =
  | { kind: "list" }
  | { kind: "detail"; skillId: string }
  | { kind: "confirm-trash"; skillId: string }
  | { kind: "add" }
type AddField = "path" | "scope" | "submit" | "cancel"
type AddScope = "project" | "user"

const PAGES: readonly DialogPage[] = ["mcp", "skill", "filter", "settings"]
const PAGE_LABELS: Record<DialogPage, string> = { mcp: "MCP", skill: "SKILL", filter: "Filter", settings: "Settings" }
const MCP_STATUS_FILTERS: readonly { value: McpStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "connected", label: "Connected" },
  { value: "pending", label: "Pending" },
  { value: "failed", label: "Failed" },
  { value: "disabled", label: "Disabled" },
  { value: "needs_auth", label: "Needs auth" },
]
const SKILL_SOURCE_FILTERS: readonly { value: SkillSourceFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "proj", label: "proj" },
  { value: "user", label: "user" },
  { value: "plug", label: "plug" },
  { value: "core", label: "core" },
  { value: "ext", label: "ext" },
]
type FilterRow = "mcpStatus" | "mcpName" | "skillSource" | "skillName" | "clear"
const FILTER_ROWS: readonly FilterRow[] = ["mcpStatus", "mcpName", "skillSource", "skillName", "clear"]
type FilterTextField = "mcpName" | "skillName"
const ADD_FIELDS: readonly AddField[] = ["path", "scope", "submit", "cancel"]
const NO_LONGER_REGISTERED_NOTICE: Notice = { variant: "warning", text: "Skill is no longer registered; list refreshed" }

const statusLabel = (status: string) => {
  if (status === "connected") return "Connected"
  if (status === "pending") return "Connecting"
  if (status === "failed") return "Error"
  if (status === "disabled") return "Disabled"
  if (status === "needs_auth") return "Sign in"
  return status
}

const skillTokenText = (skill: SkillAdminRow) => {
  const tokens = estimateSkillTokens(skill, "listing")
  return tokens === undefined ? "-" : `~${formatTokenCount(tokens)}`
}

/** SKILL list rows estimate SKILL.md body size: UTF-8 bytes / 4 (host content excludes frontmatter). */
const skillContentTokenText = (skill: SkillAdminRow) => `~${formatTokenCount(estimateTokens(skill.content ?? ""))}`

export function SkillsDialog(props: SkillsDialogProps) {
  const dims = useTerminalDimensions()
  const theme = () => props.ctx.theme.surface("dialog")

  const [page, setPage] = createSignal<DialogPage>(props.initialPage)
  const [subView, setSubView] = createSignal<SkillSubView>({ kind: "list" })
  const [addField, setAddField] = createSignal<AddField>("path")
  const [pathInput, setPathInput] = createSignal("")
  const [addScope, setAddScope] = createSignal<AddScope>("project")
  const [busy, setBusy] = createSignal(false)
  const [notice, setNotice] = createSignal<Notice | undefined>(undefined)
  const [settingsIndex, setSettingsIndex] = createSignal(0)
  const [filterIndex, setFilterIndex] = createSignal(0)
  const [editingField, setEditingField] = createSignal<FilterTextField | undefined>(undefined)
  const [filterDraft, setFilterDraft] = createSignal("")
  const [filterDraftOriginal, setFilterDraftOriginal] = createSignal("")
  const [mcpIndex, setMcpIndex] = createSignal(0)
  const [skillIndex, setSkillIndex] = createSignal(0)
  const [detailChoice, setDetailChoice] = createSignal(0)
  const [confirmChoice, setConfirmChoice] = createSignal(0)
  let alive = true
  onCleanup(() => { alive = false })

  // Settings page local state (invalid mouse-binding candidates never leave the dialog).
  const [pending, setPending] = createSignal<Partial<SkillsSiderSettings>>({})
  const value = (key: keyof SkillsSiderSettings): string | number => pending()[key] ?? props.settings()[key]
  const conflict = () => value("preview") !== "off" && value("preview") === value("mention")
  let scroll: ScrollBoxRenderable | undefined

  const click = (event: MouseEvent, action: () => void) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    action()
  }
  /** Every mouse activation bails out first while an import/trash request is in flight. */
  const clickIdle = (event: MouseEvent, action: () => void) => {
    if (busy()) return
    click(event, action)
  }

  const close = () => {
    props.ctx.renderer.clearSelection()
    props.ctx.ui.dialog.clear()
  }

  const resetAddForm = () => {
    setPathInput("")
    setAddField("path")
    setAddScope("project")
  }

  // --- Filter page ---------------------------------------------------------

  const currentFilterIndex = () => Math.max(0, Math.min(FILTER_ROWS.length - 1, filterIndex()))
  const commitFilterEdit = () => {
    const field = editingField()
    if (!field) return
    props.onChangeFilters({ [field]: filterDraft() })
    setEditingField(undefined)
  }
  const cancelFilterEdit = () => {
    const field = editingField()
    if (!field) return
    props.onChangeFilters({ [field]: filterDraftOriginal() })
    setEditingField(undefined)
  }
  const beginFilterEdit = (field: FilterTextField) => {
    const current = props.filters()[field] ?? ""
    setFilterIndex(field === "mcpName" ? 1 : 3)
    setEditingField(field)
    setFilterDraft(current)
    setFilterDraftOriginal(current)
    setNotice(undefined)
  }
  const moveFilter = (delta: number) => setFilterIndex(Math.max(0, Math.min(FILTER_ROWS.length - 1, currentFilterIndex() + delta)))
  const cycleFilterValue = <T extends string>(values: readonly { value: T; label: string }[], current: T, delta: number): T => {
    const index = values.findIndex((item) => item.value === current)
    const start = index < 0 ? 0 : index
    return values[(start + delta + values.length) % values.length].value
  }
  const changeFilterRow = (delta: number, row = currentFilterIndex()) => {
    const key = FILTER_ROWS[row]
    if (key === "mcpStatus") {
      props.onChangeFilters({ mcpStatus: cycleFilterValue(MCP_STATUS_FILTERS, props.filters().mcpStatus, delta) })
      setNotice(undefined)
    } else if (key === "skillSource") {
      props.onChangeFilters({ skillSource: cycleFilterValue(SKILL_SOURCE_FILTERS, props.filters().skillSource, delta) })
      setNotice(undefined)
    }
  }
  const clearFilters = () => {
    setEditingField(undefined)
    props.onChangeFilters({ ...DEFAULT_MANAGER_FILTERS })
    setNotice({ variant: "info", text: "Filters cleared" })
  }
  const activateFilterRow = (row = currentFilterIndex()) => {
    const key = FILTER_ROWS[row]
    if (key === "mcpStatus" || key === "skillSource") changeFilterRow(1, row)
    else if (key === "mcpName" || key === "skillName") beginFilterEdit(key)
    else clearFilters()
  }

  const switchPage = (next: DialogPage) => {
    if (busy()) return
    if (editingField()) commitFilterEdit()
    setPage(next)
    setSubView({ kind: "list" })
    setNotice(undefined)
    resetAddForm()
    setDetailChoice(0)
    setConfirmChoice(0)
    setPending({})
    if (next === "settings") setSettingsIndex(0)
    else if (next === "mcp") setMcpIndex(0)
    else if (next === "filter") setFilterIndex(0)
    else setSkillIndex(0)
  }

  const backToList = () => {
    setSubView({ kind: "list" })
    resetAddForm()
  }

  const enterAdd = () => {
    setSubView({ kind: "add" })
    resetAddForm()
    setNotice(undefined)
  }

  const enterConfirmTrash = (skillId: string) => {
    setSubView({ kind: "confirm-trash", skillId })
    setConfirmChoice(0)
    setNotice(undefined)
  }

  const openSkillDetail = (skillId: string) => {
    setSubView({ kind: "detail", skillId })
    setDetailChoice(0)
  }

  const applyActionResult = (res: AdminActionResult, fromAdd: boolean) => {
    if (!res.ok) {
      setSubView(fromAdd ? { kind: "add" } : { kind: "list" })
      setNotice({ variant: "error", text: res.error })
      return
    }
    setSubView({ kind: "list" })
    if (fromAdd) resetAddForm()
    setNotice({ variant: res.warning === true ? "warning" : "success", text: res.message })
  }

  // --- Settings page -------------------------------------------------------

  const moveSettings = (delta: number) => setSettingsIndex((index) => (index + delta + OPTIONS.length) % OPTIONS.length)
  const changeSettings = (delta: number, option = OPTIONS[settingsIndex()]) => {
    const index = option.values.indexOf(value(option.key))
    const next = option.values[(index + delta + option.values.length) % option.values.length]
    if (option.key === "preview" || option.key === "mention") {
      const other = option.key === "preview" ? "mention" : "preview"
      const action = next as SkillClickAction
      if (action !== "off" && action === props.settings()[other]) {
        setPending({ [option.key]: action })
        return
      }
      setPending({})
    }
    if (option.key === "visibleSkills") props.onChange({ visibleSkills: next as number })
    else if (option.key === "switch") props.onChange({ switch: next as SkillsSiderSettings["switch"] })
    else if (option.key === "scope") props.onChange({ scope: next as SkillsSiderSettings["scope"] })
    else if (option.key === "preview") props.onChange({ preview: next as SkillClickAction })
    else if (option.key === "mention") props.onChange({ mention: next as SkillClickAction })
  }

  // --- MCP page ------------------------------------------------------------

  const visibleServers = createMemo(() => {
    const filters = props.filters()
    const nameQuery = filters.mcpName.trim().toLowerCase()
    return props.servers().filter((server) =>
      (filters.mcpStatus === "all" || server.status.status === filters.mcpStatus)
      && (nameQuery.length === 0 || server.name.toLowerCase().includes(nameQuery)))
  })
  const activeMcpCount = () => props.servers().filter((server) => server.status.status === "connected").length
  const errorMcpCount = () => props.servers().filter((server) => isMcpErrorStatus(server.status.status)).length
  const mcpMeta = () => `${activeMcpCount()} active · ${errorMcpCount()} errors · ${visibleServers().length}/${props.servers().length} servers`
  const currentMcpIndex = () => Math.max(0, Math.min(visibleServers().length, mcpIndex()))
  const moveMcp = (delta: number) => setMcpIndex(Math.max(0, Math.min(visibleServers().length, currentMcpIndex() + delta)))
  const activateMcpIndex = (index: number) => {
    if (busy()) return
    const servers = visibleServers()
    if (index >= servers.length) {
      props.onOpenNativeMcp()
      return
    }
    const server = servers[index]
    if (server && (server.status.status === "failed" || server.status.status === "disabled")) props.onServerRetry(server)
  }

  // --- SKILL page ----------------------------------------------------------

  const detailRow = createMemo(() => {
    const sv = subView()
    return sv.kind === "detail" ? props.skillItems().find((row) => row.id === sv.skillId) : undefined
  })
  const confirmRow = createMemo(() => {
    const sv = subView()
    return sv.kind === "confirm-trash" ? props.skillItems().find((row) => row.id === sv.skillId) : undefined
  })
  const visibleSkills = createMemo(() => {
    const filters = props.filters()
    const nameQuery = filters.skillName.trim().toLowerCase()
    return props.skillItems().filter((skill) =>
      (filters.skillSource === "all" || sourceShortLabel(skill.source).trim() === filters.skillSource)
      && (nameQuery.length === 0
        || (skill.name ?? "").toLowerCase().includes(nameQuery)
        || skill.id.toLowerCase().includes(nameQuery)))
  })
  const detailChoiceCount = () => detailRow()?.deletable ? 2 : 1
  const currentDetailChoice = () => Math.max(0, Math.min(detailChoice(), detailChoiceCount() - 1))
  const skillMeta = createMemo(() => {
    const total = props.skillItems().length
    const visible = visibleSkills().length
    const counts = countSkillSources(props.skillItems())
    const prefix = visible !== total ? `${visible}/${total} skills` : `${total} skills`
    return `${prefix} · proj ${counts.proj} · user ${counts.user} · plug ${counts.plug} · core ${counts.core} · ext ${counts.ext}`
  })
  const currentSkillIndex = () => Math.max(0, Math.min(visibleSkills().length, skillIndex()))
  const skillTokenWidth = createMemo(() =>
    Math.max(2, ...visibleSkills().map((skill) => skillContentTokenText(skill).length)))

  const moveSkill = (delta: number) => setSkillIndex(Math.max(0, Math.min(visibleSkills().length, currentSkillIndex() + delta)))
  const moveDetailChoice = (delta: number) => {
    const count = detailChoiceCount()
    setDetailChoice((currentDetailChoice() + delta + count) % count)
  }
  const toggleConfirmChoice = (delta: number) => setConfirmChoice((choice) => (choice + delta + 2) % 2)
  const moveAddField = (delta: number) => {
    const index = ADD_FIELDS.indexOf(addField())
    setAddField(ADD_FIELDS[(index + delta + ADD_FIELDS.length) % ADD_FIELDS.length])
  }
  const toggleAddScope = () => setAddScope((scope) => scope === "project" ? "user" : "project")

  const activateSkillListIndex = (index: number) => {
    if (busy()) return
    const items = visibleSkills()
    if (index >= items.length) {
      enterAdd()
      return
    }
    const row = items[index]
    if (row) openSkillDetail(row.id)
  }

  const activateDetailChoice = () => {
    if (busy()) return
    const sv = subView()
    const row = detailRow()
    if (sv.kind !== "detail" || !row) return
    if (row.deletable && currentDetailChoice() === 0) enterConfirmTrash(row.id)
    else backToList()
  }

  const submitImport = async () => {
    if (busy()) return
    if (pathInput().trim().length === 0) {
      setNotice({ variant: "error", text: "Source directory is required" })
      setAddField("path")
      return
    }
    setNotice(undefined)
    setBusy(true)
    try {
      const res = await props.onImportSkill(pathInput(), addScope())
      if (!alive) return
      applyActionResult(res, true)
    } catch (error) {
      if (!alive) return
      applyActionResult({ ok: false, error: error instanceof Error ? error.message : String(error) }, true)
    } finally {
      if (alive) setBusy(false)
    }
  }

  const runTrash = async () => {
    if (busy()) return
    const sv = subView()
    if (sv.kind !== "confirm-trash") return
    const row = props.skillItems().find((item) => item.id === sv.skillId)
    if (!row) {
      setSubView({ kind: "list" })
      setNotice(NO_LONGER_REGISTERED_NOTICE)
      return
    }
    if (!row.deletable) {
      setSubView({ kind: "list" })
      setNotice({ variant: "error", text: "Skill is no longer deletable; list refreshed" })
      return
    }
    setNotice(undefined)
    setBusy(true)
    try {
      const res = await props.onTrashSkill(row)
      if (!alive) return
      applyActionResult(res, false)
    } catch (error) {
      if (!alive) return
      applyActionResult({ ok: false, error: error instanceof Error ? error.message : String(error) }, false)
    } finally {
      if (alive) setBusy(false)
    }
  }

  const activateConfirmChoice = () => {
    if (busy()) return
    if (confirmChoice() === 0) backToList()
    else void runTrash()
  }

  // --- Keyboard handlers (read current signals when invoked) ---------------

  const filterEditing = () => page() === "filter" && editingField() !== undefined
  const canUseHorizontal = () => {
    if (filterEditing()) return false
    if (page() === "skill" && subView().kind === "add" && addField() === "path") return false
    return true
  }

  const onEscape = () => {
    if (busy()) return
    if (page() === "filter" && editingField()) {
      cancelFilterEdit()
      return
    }
    if (page() === "skill" && subView().kind !== "list") {
      backToList()
      return
    }
    close()
  }

  const onTab = (delta: number) => {
    if (busy() || filterEditing()) return
    if (page() === "skill" && subView().kind === "add") {
      moveAddField(delta)
      return
    }
    const index = PAGES.indexOf(page())
    switchPage(PAGES[(index + delta + PAGES.length) % PAGES.length])
  }

  const onVertical = (delta: number) => {
    if (busy() || delta === 0 || filterEditing()) return
    const currentPage = page()
    if (currentPage === "settings") {
      moveSettings(delta)
      return
    }
    if (currentPage === "filter") {
      moveFilter(delta)
      return
    }
    if (currentPage === "mcp") {
      moveMcp(delta)
      return
    }
    const sv = subView()
    if (sv.kind === "add") {
      moveAddField(delta)
      return
    }
    if (sv.kind === "detail") {
      moveDetailChoice(delta)
      return
    }
    if (sv.kind === "confirm-trash") {
      toggleConfirmChoice(delta)
      return
    }
    moveSkill(delta)
  }

  const onHome = () => {
    if (busy() || filterEditing()) return
    const currentPage = page()
    if (currentPage === "settings") {
      setSettingsIndex(0)
      return
    }
    if (currentPage === "filter") {
      setFilterIndex(0)
      return
    }
    if (currentPage === "mcp") {
      setMcpIndex(0)
      return
    }
    const sv = subView()
    if (sv.kind === "add") {
      setAddField("path")
      return
    }
    if (sv.kind === "detail") {
      setDetailChoice(0)
      return
    }
    if (sv.kind === "confirm-trash") {
      setConfirmChoice(0)
      return
    }
    setSkillIndex(0)
  }

  const onEnd = () => {
    if (busy() || filterEditing()) return
    const currentPage = page()
    if (currentPage === "settings") {
      setSettingsIndex(OPTIONS.length - 1)
      return
    }
    if (currentPage === "filter") {
      setFilterIndex(FILTER_ROWS.length - 1)
      return
    }
    if (currentPage === "mcp") {
      setMcpIndex(visibleServers().length)
      return
    }
    const sv = subView()
    if (sv.kind === "add") {
      setAddField("cancel")
      return
    }
    if (sv.kind === "detail") {
      setDetailChoice(detailChoiceCount() - 1)
      return
    }
    if (sv.kind === "confirm-trash") {
      setConfirmChoice(1)
      return
    }
    setSkillIndex(visibleSkills().length)
  }

  const onHorizontal = (delta: number) => {
    if (busy() || delta === 0 || !canUseHorizontal()) return
    const currentPage = page()
    if (currentPage === "settings") {
      changeSettings(delta)
      return
    }
    if (currentPage === "filter") {
      const key = FILTER_ROWS[currentFilterIndex()]
      if (key === "mcpStatus" || key === "skillSource") changeFilterRow(delta)
      return
    }
    if (currentPage !== "skill") return
    const sv = subView()
    if (sv.kind === "detail") {
      moveDetailChoice(delta)
      return
    }
    if (sv.kind === "confirm-trash") {
      toggleConfirmChoice(delta)
      return
    }
    if (sv.kind === "add") {
      const field = addField()
      if (field === "scope") toggleAddScope()
      else if (field === "submit" || field === "cancel") setAddField(field === "submit" ? "cancel" : "submit")
    }
  }

  const onEnter = () => {
    if (busy()) return
    const currentPage = page()
    if (currentPage === "filter") {
      if (editingField()) {
        commitFilterEdit()
        return
      }
      activateFilterRow()
      return
    }
    if (currentPage === "settings") {
      changeSettings(1)
      return
    }
    if (currentPage === "mcp") {
      activateMcpIndex(currentMcpIndex())
      return
    }
    const sv = subView()
    if (sv.kind === "list") {
      activateSkillListIndex(currentSkillIndex())
      return
    }
    if (sv.kind === "detail") {
      activateDetailChoice()
      return
    }
    if (sv.kind === "confirm-trash") {
      activateConfirmChoice()
      return
    }
    if (addField() === "cancel") {
      backToList()
      return
    }
    void submitImport()
  }

  const modalCommands = [
    { bind: "escape", enabled: () => !busy(), run: onEscape },
    { bind: "tab", enabled: () => !busy() && !filterEditing(), run: () => onTab(1) },
    { bind: "shift+tab", enabled: () => !busy() && !filterEditing(), run: () => onTab(-1) },
    { bind: "up,ctrl+p", enabled: () => !busy() && !filterEditing(), run: () => onVertical(-1) },
    { bind: "down,ctrl+n", enabled: () => !busy() && !filterEditing(), run: () => onVertical(1) },
    { bind: "home", enabled: () => !busy() && !filterEditing(), run: onHome },
    { bind: "end", enabled: () => !busy() && !filterEditing(), run: onEnd },
    { bind: "left", enabled: () => !busy() && !filterEditing() && canUseHorizontal(), run: () => onHorizontal(-1) },
    { bind: "right", enabled: () => !busy() && !filterEditing() && canUseHorizontal(), run: () => onHorizontal(1) },
    { bind: "return", enabled: () => !busy(), run: onEnter },
  ]
  props.ctx.keymap.layer(() => ({ mode: "modal", priority: 10, commands: modalCommands }))

  // --- Effects --------------------------------------------------------------

  createEffect(() => {
    if (!alive || busy()) return
    const sv = subView()
    if (sv.kind !== "detail" && sv.kind !== "confirm-trash") return
    if (!props.skillItems().some((row) => row.id === sv.skillId)) {
      setSubView({ kind: "list" })
      setNotice(NO_LONGER_REGISTERED_NOTICE)
    }
  })

  createEffect(() => {
    const max = visibleSkills().length
    if (skillIndex() > max) setSkillIndex(max)
    else if (skillIndex() < 0) setSkillIndex(0)
  })

  createEffect(() => {
    const max = visibleServers().length
    if (mcpIndex() > max) setMcpIndex(max)
    else if (mcpIndex() < 0) setMcpIndex(0)
  })

  createEffect(() => {
    const max = detailChoiceCount() - 1
    if (detailChoice() > max) setDetailChoice(Math.max(0, max))
  })

  createEffect(() => {
    if (page() !== "settings") return
    const index = settingsIndex()
    const option = OPTIONS[Math.min(index, OPTIONS.length - 1)]
    dims().height
    const reveal = () => {
      if (!scroll || scroll.isDestroyed) return
      if (index === 0) scroll.scrollTo(0)
      else scroll.scrollChildIntoView(`skills-sider.${option.key}`)
    }
    props.ctx.renderer.once(CliRenderEvents.FRAME, reveal)
    props.ctx.renderer.requestRender()
    onCleanup(() => props.ctx.renderer.off(CliRenderEvents.FRAME, reveal))
  })

  // --- Footer ---------------------------------------------------------------

  const noticeColor = (variant: NoticeVariant) => {
    const t = theme()
    if (variant === "error") return t.text.feedback.error.base
    if (variant === "warning") return t.text.feedback.warning.base
    if (variant === "success") return t.text.feedback.success.base
    return t.text.muted
  }

  const hintText = () => {
    if (page() === "filter") {
      return editingField() ? "type to filter · enter done · esc cancel" : "tab next page · ↑/↓ select · ←/→ / enter change · esc close"
    }
    if (page() === "settings") return "↑/↓ select · ←/→ / enter change · tab next page"
    if (page() === "mcp") return "↑/↓ select · enter open/retry · tab next page"
    const sv = subView()
    if (sv.kind === "detail") return "←/→ choose · enter confirm · esc back"
    if (sv.kind === "confirm-trash") return "←/→ choose · enter confirm · esc cancel"
    if (sv.kind === "add") return "tab field · ←/→ change scope · enter import · esc back"
    return "↑/↓ select · enter open · tab next page"
  }

  const footer = () => {
    if (busy()) return { text: "Working…", color: theme().text.muted }
    if (page() === "settings" && conflict()) return { text: "Button conflict · change not saved", color: theme().text.feedback.error.base }
    const current = notice()
    if (current) return { text: current.text, color: noticeColor(current.variant) }
    return { text: hintText(), color: theme().text.muted }
  }

  // --- Rendering ------------------------------------------------------------

  const selectedBg = () => theme().background.action.primary.focused
  const selectedFg = () => theme().text.action.primary.focused
  const actionBg = (selected: boolean) => selected ? selectedBg() : undefined
  const actionFg = (selected: boolean) => selected ? selectedFg() : theme().text.base
  const serverStatusColor = (status: string) => {
    if (status === "failed") return theme().text.feedback.error.base
    if (status === "needs_auth") return theme().text.feedback.warning.base
    return theme().text.muted
  }
  const serverNameColor = (status: string) => {
    if (status === "failed") return theme().text.feedback.error.base
    if (status === "needs_auth") return theme().text.feedback.warning.base
    return theme().text.base
  }
  const filterRowBg = (index: number) => currentFilterIndex() === index ? selectedBg() : undefined
  const filterLabelFg = (index: number) => currentFilterIndex() === index ? selectedFg() : theme().text.base
  const filterValueFg = (index: number) => currentFilterIndex() === index ? selectedFg() : theme().text.muted
  const filterInput = (field: FilterTextField) => (
    <box flexGrow={1} minWidth={0} height={1}>
      <input
        id="manager-filter.input"
        value={filterDraft()}
        placeholder="type to filter…"
        width="100%"
        onInput={(value) => {
          setFilterDraft(value)
          const active = editingField()
          if (active) props.onChangeFilters({ [active]: value })
          setNotice(undefined)
        }}
        ref={(value) => { queueMicrotask(() => { if (!value.isDestroyed) value.focus() }) }}
      />
    </box>
  )

  return (
    <box width="100%" height={Math.max(1, Math.min(24, dims().height - 4))} paddingBottom={1} gap={dims().height < 12 ? 0 : 1} flexDirection="column" backgroundColor={theme().background.base}>
      <box id="manager-dialog.nav" flexDirection="row" height={1} flexShrink={0} paddingX={2} gap={1}>
        <For each={PAGES}>{(p) => {
          const active = () => page() === p
          return (
            <box
              id={`manager-dialog.nav.${p}`}
              height={1}
              flexShrink={0}
              paddingX={1}
              backgroundColor={active() ? selectedBg() : undefined}
              onMouseDown={(event) => clickIdle(event, () => {})}
              onMouseUp={(event) => clickIdle(event, () => switchPage(p))}
            >
              <text fg={active() ? selectedFg() : theme().text.base}>{PAGE_LABELS[p]}</text>
            </box>
          )
        }}</For>
        <box flexGrow={1} />
        <text flexShrink={0} fg={theme().text.muted} onMouseUp={(event) => clickIdle(event, () => { if (editingField()) commitFilterEdit(); close() })}>esc</text>
      </box>

      <box flexGrow={1} minHeight={0} flexDirection="column" width="100%">
        <Show when={page() === "settings"}>
          <scrollbox
            id="skills-sider.options"
            ref={(value) => {
              scroll = value
              value.verticalScrollBar.resetVisibilityControl()
              value.horizontalScrollBar.resetVisibilityControl()
            }}
            flexGrow={1}
            minHeight={0}
            width="100%"
            paddingX={1}
            scrollX={false}
          >
            <For each={OPTIONS}>{(option, index) => {
              const active = () => settingsIndex() === index()
              const invalid = () => conflict() && (option.key === "preview" || option.key === "mention")
              return (
                <>
                  <Show when={index() === 0 || OPTIONS[index() - 1].category !== option.category}>
                    <box paddingTop={index() > 0 ? 1 : 0} paddingLeft={3} flexShrink={0}>
                      <text fg={theme().hue.accent[200]}><b>{option.category}</b></text>
                    </box>
                  </Show>
                  <box
                    id={`skills-sider.${option.key}`}
                    width="100%"
                    flexDirection="row"
                    columnGap={1}
                    paddingLeft={3}
                    paddingRight={2}
                    height={1}
                    flexShrink={0}
                    backgroundColor={active() ? selectedBg() : undefined}
                    onMouseMove={() => { if (!busy()) setSettingsIndex(index()) }}
                    onMouseDown={(event) => clickIdle(event, () => setSettingsIndex(index()))}
                    onMouseUp={(event) => clickIdle(event, () => { setSettingsIndex(index()); changeSettings(1, option) })}
                  >
                    <text flexShrink={0} fg={active() ? selectedFg() : theme().text.base}>{option.label ?? option.key}</text>
                    <text
                      flexGrow={1}
                      minWidth={0}
                      height={1}
                      flexShrink={1}
                      wrapMode="none"
                      truncate
                      textAlign="right"
                      fg={invalid() ? theme().text.feedback.error.base : active() ? selectedFg() : theme().text.muted}
                    >
                      {String((option.labels ?? option.values)[option.values.indexOf(value(option.key))])}
                    </text>
                  </box>
                </>
              )
            }}</For>
          </scrollbox>
        </Show>
        <Show when={page() === "settings"}>
          <box height={1} flexShrink={0} paddingX={4}>
            <text
              id="manager-dialog.version"
              width="100%"
              height={1}
              wrapMode="none"
              truncate
              textAlign="right"
              fg={theme().text.muted}
            >
              {PLUGIN_VERSION_LABEL}
            </text>
          </box>
        </Show>

        <Show when={page() === "mcp"}>
          <box flexGrow={1} minHeight={0} flexDirection="column" width="100%">
            <box height={1} flexShrink={0} paddingLeft={4} paddingRight={2}>
              <text width="100%" height={1} wrapMode="none" truncate fg={theme().text.muted}>{mcpMeta()}</text>
            </box>
            <scrollbox flexGrow={1} minHeight={0} width="100%" paddingX={1} scrollX={false}>
              <For each={visibleServers()}>{(server, index) => {
                const selected = () => currentMcpIndex() === index()
                const retryable = () => server.status.status === "failed" || server.status.status === "disabled"
                return (
                  <box
                    id={`manager-mcp.${server.name}`}
                    width="100%"
                    height={1}
                    flexShrink={0}
                    flexDirection="row"
                    columnGap={1}
                    paddingLeft={3}
                    paddingRight={2}
                    backgroundColor={selected() ? selectedBg() : undefined}
                    onMouseMove={() => { if (!busy()) setMcpIndex(index()) }}
                    onMouseDown={(event) => clickIdle(event, () => setMcpIndex(index()))}
                    onMouseUp={(event) => clickIdle(event, () => { setMcpIndex(index()); activateMcpIndex(index()) })}
                  >
                    <text flexShrink={0} fg={selected() ? selectedFg() : serverStatusColor(server.status.status)}>•</text>
                    <text
                      flexGrow={1}
                      minWidth={0}
                      height={1}
                      flexShrink={1}
                      wrapMode="none"
                      truncate
                      fg={selected() ? selectedFg() : serverNameColor(server.status.status)}
                    >
                      {server.name}
                    </text>
                    <text flexShrink={0} fg={selected() ? selectedFg() : serverStatusColor(server.status.status)}>
                      <Show when={retryable()} fallback={statusLabel(server.status.status)}>
                        <u>{statusLabel(server.status.status)}</u>
                      </Show>
                    </text>
                  </box>
                )
              }}</For>
              <Show when={visibleServers().length === 0}>
                <box id="manager-mcp.empty-filter" width="100%" height={1} flexShrink={0} paddingLeft={3} paddingRight={2}>
                  <text height={1} width="100%" wrapMode="none" truncate fg={theme().text.muted}>
                    No MCP servers match current filters
                  </text>
                </box>
              </Show>
              <box
                id="manager-mcp.native"
                width="100%"
                height={1}
                flexShrink={0}
                paddingLeft={3}
                paddingRight={2}
                backgroundColor={currentMcpIndex() === visibleServers().length ? selectedBg() : undefined}
                onMouseMove={() => { if (!busy()) setMcpIndex(visibleServers().length) }}
                onMouseDown={(event) => clickIdle(event, () => setMcpIndex(visibleServers().length))}
                onMouseUp={(event) => clickIdle(event, () => { setMcpIndex(visibleServers().length); activateMcpIndex(visibleServers().length) })}
              >
                <text
                  height={1}
                  width="100%"
                  wrapMode="none"
                  truncate
                  fg={currentMcpIndex() === visibleServers().length ? selectedFg() : theme().text.base}
                >
                  Open native MCP management
                </text>
              </box>
            </scrollbox>
          </box>
        </Show>

        <Show when={page() === "filter"}>
          <box flexGrow={1} minHeight={0} flexDirection="column" width="100%" paddingX={1}>
            <box
              id="manager-filter.mcpStatus"
              width="100%"
              flexDirection="row"
              columnGap={1}
              paddingLeft={3}
              paddingRight={2}
              height={1}
              flexShrink={0}
              backgroundColor={filterRowBg(0)}
              onMouseMove={() => { if (!busy() && !editingField()) setFilterIndex(0) }}
              onMouseDown={(event) => clickIdle(event, () => { if (editingField()) commitFilterEdit(); setFilterIndex(0) })}
              onMouseUp={(event) => clickIdle(event, () => { if (editingField()) commitFilterEdit(); setFilterIndex(0); changeFilterRow(1, 0) })}
            >
              <text flexShrink={0} fg={filterLabelFg(0)}>MCP status</text>
              <text
                flexGrow={1}
                minWidth={0}
                height={1}
                flexShrink={1}
                wrapMode="none"
                truncate
                textAlign="right"
                fg={filterValueFg(0)}
              >
                {MCP_STATUS_FILTERS.find((item) => item.value === props.filters().mcpStatus)?.label ?? "All"}
              </text>
            </box>
            <box
              id="manager-filter.mcpName"
              width="100%"
              flexDirection="row"
              columnGap={1}
              paddingLeft={3}
              paddingRight={2}
              height={1}
              flexShrink={0}
              backgroundColor={filterRowBg(1)}
              onMouseMove={() => { if (!busy() && !editingField()) setFilterIndex(1) }}
              onMouseDown={(event) => clickIdle(event, () => {
                if (editingField() && editingField() !== "mcpName") commitFilterEdit()
                setFilterIndex(1)
              })}
              onMouseUp={(event) => clickIdle(event, () => {
                if (editingField() === "mcpName") return
                if (editingField()) commitFilterEdit()
                setFilterIndex(1)
                beginFilterEdit("mcpName")
              })}
            >
              <text flexShrink={0} fg={filterLabelFg(1)}>MCP name</text>
              <Show
                when={editingField() === "mcpName"}
                fallback={
                  <text
                    flexGrow={1}
                    minWidth={0}
                    height={1}
                    flexShrink={1}
                    wrapMode="none"
                    truncate
                    textAlign="right"
                    fg={filterValueFg(1)}
                  >
                    {props.filters().mcpName.trim().length > 0 ? props.filters().mcpName : "(all)"}
                  </text>
                }
              >
                {filterInput("mcpName")}
              </Show>
            </box>
            <box
              id="manager-filter.skillSource"
              width="100%"
              flexDirection="row"
              columnGap={1}
              paddingLeft={3}
              paddingRight={2}
              height={1}
              flexShrink={0}
              backgroundColor={filterRowBg(2)}
              onMouseMove={() => { if (!busy() && !editingField()) setFilterIndex(2) }}
              onMouseDown={(event) => clickIdle(event, () => { if (editingField()) commitFilterEdit(); setFilterIndex(2) })}
              onMouseUp={(event) => clickIdle(event, () => { if (editingField()) commitFilterEdit(); setFilterIndex(2); changeFilterRow(1, 2) })}
            >
              <text flexShrink={0} fg={filterLabelFg(2)}>SKILL source</text>
              <text
                flexGrow={1}
                minWidth={0}
                height={1}
                flexShrink={1}
                wrapMode="none"
                truncate
                textAlign="right"
                fg={filterValueFg(2)}
              >
                {SKILL_SOURCE_FILTERS.find((item) => item.value === props.filters().skillSource)?.label ?? "All"}
              </text>
            </box>
            <box
              id="manager-filter.skillName"
              width="100%"
              flexDirection="row"
              columnGap={1}
              paddingLeft={3}
              paddingRight={2}
              height={1}
              flexShrink={0}
              backgroundColor={filterRowBg(3)}
              onMouseMove={() => { if (!busy() && !editingField()) setFilterIndex(3) }}
              onMouseDown={(event) => clickIdle(event, () => {
                if (editingField() && editingField() !== "skillName") commitFilterEdit()
                setFilterIndex(3)
              })}
              onMouseUp={(event) => clickIdle(event, () => {
                if (editingField() === "skillName") return
                if (editingField()) commitFilterEdit()
                setFilterIndex(3)
                beginFilterEdit("skillName")
              })}
            >
              <text flexShrink={0} fg={filterLabelFg(3)}>SKILL name</text>
              <Show
                when={editingField() === "skillName"}
                fallback={
                  <text
                    flexGrow={1}
                    minWidth={0}
                    height={1}
                    flexShrink={1}
                    wrapMode="none"
                    truncate
                    textAlign="right"
                    fg={filterValueFg(3)}
                  >
                    {props.filters().skillName.trim().length > 0 ? props.filters().skillName : "(all)"}
                  </text>
                }
              >
                {filterInput("skillName")}
              </Show>
            </box>
            <box
              id="manager-filter.clear"
              width="100%"
              flexDirection="row"
              paddingLeft={3}
              paddingRight={2}
              height={1}
              flexShrink={0}
              backgroundColor={filterRowBg(4)}
              onMouseMove={() => { if (!busy() && !editingField()) setFilterIndex(4) }}
              onMouseDown={(event) => clickIdle(event, () => { if (editingField()) commitFilterEdit(); setFilterIndex(4) })}
              onMouseUp={(event) => clickIdle(event, () => { if (editingField()) commitFilterEdit(); setFilterIndex(4); clearFilters() })}
            >
              <text flexShrink={0} fg={filterLabelFg(4)}>Clear filters</text>
            </box>
          </box>
        </Show>

        <Show when={page() === "skill"}>
          <box flexGrow={1} minHeight={0} flexDirection="column" width="100%">
            <box height={1} flexShrink={0} paddingLeft={4} paddingRight={2}>
              <text id="manager-skill.meta" width="100%" height={1} wrapMode="none" truncate fg={theme().text.muted}>
                {skillMeta()}
              </text>
            </box>

            <Show when={subView().kind === "list"}>
              <scrollbox id="manager-skill.list" flexGrow={1} minHeight={0} width="100%" paddingX={1} scrollX={false}>
                <For each={visibleSkills()}>{(skill, index) => {
                  const selected = () => currentSkillIndex() === index()
                  return (
                    <box
                      id={`manager-skill.${skill.id}`}
                      width="100%"
                      height={1}
                      flexShrink={0}
                      flexDirection="row"
                      columnGap={1}
                      paddingLeft={3}
                      paddingRight={2}
                      backgroundColor={selected() ? selectedBg() : undefined}
                      onMouseMove={() => { if (!busy()) setSkillIndex(index()) }}
                      onMouseDown={(event) => clickIdle(event, () => setSkillIndex(index()))}
                      onMouseUp={(event) => clickIdle(event, () => { setSkillIndex(index()); openSkillDetail(skill.id) })}
                    >
                      <text
                        flexGrow={1}
                        minWidth={0}
                        height={1}
                        flexShrink={1}
                        wrapMode="none"
                        truncate
                        fg={selected() ? selectedFg() : theme().text.base}
                      >
                        {skill.name ?? skill.id}
                      </text>
                      <text
                        width={4}
                        height={1}
                        flexShrink={0}
                        wrapMode="none"
                        fg={selected() ? selectedFg() : theme().text.muted}
                      >
                        {sourceShortLabel(skill.source)}
                      </text>
                      <text
                        width={skillTokenWidth()}
                        height={1}
                        flexShrink={0}
                        wrapMode="none"
                        textAlign="right"
                        fg={selected() ? selectedFg() : theme().text.muted}
                      >
                        {skillContentTokenText(skill)}
                      </text>
                    </box>
                  )
                }}</For>
                <Show when={visibleSkills().length === 0}>
                  <box id="manager-skill.empty-filter" width="100%" height={1} flexShrink={0} paddingLeft={3} paddingRight={2}>
                    <text height={1} width="100%" wrapMode="none" truncate fg={theme().text.muted}>
                      No skills match current filters
                    </text>
                  </box>
                </Show>
                <box
                  id="manager-skill.add"
                  width="100%"
                  height={1}
                  flexShrink={0}
                  paddingLeft={3}
                  paddingRight={2}
                  backgroundColor={currentSkillIndex() === visibleSkills().length ? selectedBg() : undefined}
                  onMouseMove={() => { if (!busy()) setSkillIndex(visibleSkills().length) }}
                  onMouseDown={(event) => clickIdle(event, () => setSkillIndex(visibleSkills().length))}
                  onMouseUp={(event) => clickIdle(event, () => { setSkillIndex(visibleSkills().length); enterAdd() })}
                >
                  <text
                    height={1}
                    width="100%"
                    wrapMode="none"
                    truncate
                    fg={currentSkillIndex() === visibleSkills().length ? selectedFg() : theme().text.base}
                  >
                    + Import skill from local directory…
                  </text>
                </box>
              </scrollbox>
            </Show>

            <Show when={subView().kind === "detail" ? detailRow() : undefined}>
              {(row) => {
                const item = () => row()
                const tokenText = () => skillTokenText(item())
                const backIndex = () => item().deletable ? 1 : 0
                return (
                  <box flexGrow={1} minHeight={0} flexDirection="column" width="100%" paddingLeft={4} paddingRight={2}>
                    <text height={1} wrapMode="none" truncate fg={theme().text.base}><b>{`name: ${item().name ?? "-"}`}</b></text>
                    <text height={1} wrapMode="none" truncate fg={theme().text.muted}>{`source: ${sourceFullLabel(item().source)}`}</text>
                    <text height={1} wrapMode="none" truncate fg={theme().text.muted}>{`path: ${item().path ?? "-"}`}</text>
                    <text height={1} wrapMode="none" truncate fg={theme().text.muted}>{`tokens: ${tokenText()} (list entry estimate)`}</text>
                    <text height={1} wrapMode="none" truncate fg={theme().text.muted}>{`model-visible: ${item().modelVisible === false ? "no" : "yes"}`}</text>
                    <Show when={!item().deletable}>
                      <text height={1} wrapMode="none" truncate fg={theme().text.muted}>Read-only skill · only local proj/user skills can be moved to trash</text>
                    </Show>
                    <box flexDirection="row" gap={2} paddingTop={1} flexShrink={0}>
                      <Show when={item().deletable}>
                        <box
                          id="manager-skill.detail.trash"
                          height={1}
                          flexShrink={0}
                          paddingX={1}
                          backgroundColor={actionBg(currentDetailChoice() === 0)}
                          onMouseMove={() => { if (!busy()) setDetailChoice(0) }}
                          onMouseDown={(event) => clickIdle(event, () => setDetailChoice(0))}
                          onMouseUp={(event) => clickIdle(event, () => { setDetailChoice(0); enterConfirmTrash(item().id) })}
                        >
                          <text fg={actionFg(currentDetailChoice() === 0)}>Move to trash</text>
                        </box>
                      </Show>
                      <box
                        id="manager-skill.detail.back"
                        height={1}
                        flexShrink={0}
                        paddingX={1}
                        backgroundColor={actionBg(currentDetailChoice() === backIndex())}
                        onMouseMove={() => { if (!busy()) setDetailChoice(backIndex()) }}
                        onMouseDown={(event) => clickIdle(event, () => setDetailChoice(backIndex()))}
                        onMouseUp={(event) => clickIdle(event, () => { setDetailChoice(backIndex()); backToList() })}
                      >
                        <text fg={actionFg(currentDetailChoice() === backIndex())}>Back</text>
                      </box>
                    </box>
                  </box>
                )
              }}
            </Show>

            <Show when={subView().kind === "confirm-trash" ? confirmRow() : undefined}>
              {(row) => {
                const item = () => row()
                return (
                  <box flexGrow={1} minHeight={0} flexDirection="column" width="100%" paddingLeft={4} paddingRight={2}>
                    <text height={1} wrapMode="none" truncate fg={theme().text.base}><b>{`Move to trash: ${item().name ?? item().id}`}</b></text>
                    <text height={1} wrapMode="none" truncate fg={theme().text.muted}>{`from: ${dirname(item().path ?? "")}`}</text>
                    <text height={1} wrapMode="none" truncate fg={theme().text.muted}>Move it back into the skills folder to restore.</text>
                    <box flexDirection="row" gap={2} paddingTop={1} flexShrink={0}>
                      <box
                        id="manager-skill.trash.cancel"
                        height={1}
                        flexShrink={0}
                        paddingX={1}
                        backgroundColor={actionBg(confirmChoice() === 0)}
                        onMouseMove={() => { if (!busy()) setConfirmChoice(0) }}
                        onMouseDown={(event) => clickIdle(event, () => setConfirmChoice(0))}
                        onMouseUp={(event) => clickIdle(event, () => { setConfirmChoice(0); backToList() })}
                      >
                        <text fg={actionFg(confirmChoice() === 0)}>Cancel</text>
                      </box>
                      <box
                        id="manager-skill.trash.confirm"
                        height={1}
                        flexShrink={0}
                        paddingX={1}
                        backgroundColor={actionBg(confirmChoice() === 1)}
                        onMouseMove={() => { if (!busy()) setConfirmChoice(1) }}
                        onMouseDown={(event) => clickIdle(event, () => setConfirmChoice(1))}
                        onMouseUp={(event) => clickIdle(event, () => { setConfirmChoice(1); void runTrash() })}
                      >
                        <text fg={actionFg(confirmChoice() === 1)}>Move to trash</text>
                      </box>
                    </box>
                  </box>
                )
              }}
            </Show>

            <Show when={subView().kind === "add"}>
              <box flexGrow={1} minHeight={0} flexDirection="column" width="100%" paddingLeft={4} paddingRight={2}>
                <text height={1} wrapMode="none" truncate fg={theme().text.base}>Source directory (absolute path or ~/)</text>
                <Show
                  when={addField() === "path"}
                  fallback={<text height={1} width="100%" wrapMode="none" truncate fg={theme().text.muted}>{pathInput()}</text>}
                >
                  <input
                    id="manager-skill.add-input"
                    value={pathInput()}
                    placeholder="Absolute path or ~/..."
                    width="100%"
                    onInput={(value) => { if (!busy()) setPathInput(value) }}
                    ref={(value) => { queueMicrotask(() => { if (!value.isDestroyed) value.focus() }) }}
                  />
                </Show>
                <box
                  id="manager-skill.add-scope"
                  height={1}
                  flexShrink={0}
                  paddingX={1}
                  backgroundColor={actionBg(addField() === "scope")}
                  onMouseDown={(event) => clickIdle(event, () => setAddField("scope"))}
                  onMouseUp={(event) => clickIdle(event, () => { setAddField("scope"); toggleAddScope() })}
                >
                  <text fg={actionFg(addField() === "scope")}>
                    {addScope() === "project" ? "Scope: Project (.opencode/skills)" : "Scope: User (~/.config/opencode/skills)"}
                  </text>
                </box>
                <box flexDirection="row" gap={2} paddingTop={1} flexShrink={0}>
                  <box
                    id="manager-skill.add-submit"
                    height={1}
                    flexShrink={0}
                    paddingX={1}
                    backgroundColor={actionBg(addField() === "submit")}
                    onMouseDown={(event) => clickIdle(event, () => setAddField("submit"))}
                    onMouseUp={(event) => clickIdle(event, () => { setAddField("submit"); void submitImport() })}
                  >
                    <text fg={actionFg(addField() === "submit")}>Import</text>
                  </box>
                  <box
                    id="manager-skill.add-cancel"
                    height={1}
                    flexShrink={0}
                    paddingX={1}
                    backgroundColor={actionBg(addField() === "cancel")}
                    onMouseDown={(event) => clickIdle(event, () => setAddField("cancel"))}
                    onMouseUp={(event) => clickIdle(event, () => { setAddField("cancel"); backToList() })}
                  >
                    <text fg={actionFg(addField() === "cancel")}>Cancel</text>
                  </box>
                </box>
              </box>
            </Show>
          </box>
        </Show>
      </box>

      <box flexShrink={0} paddingX={4}>
        <text id="manager-dialog.footer" width="100%" height={1} wrapMode="none" truncate fg={footer().color}>
          {footer().text}
        </text>
      </box>
    </box>
  )
}
