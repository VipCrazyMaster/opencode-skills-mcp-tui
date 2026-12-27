/** @jsxImportSource @opentui/solid */

import { Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import { RGBA, TextAttributes } from "@opentui/core"
import type { MouseEvent, ThemeMode } from "@opentui/core"
import type { McpServer } from "@opencode/client"
import type { ResolvedTheme } from "@opencode/theme/tui"
import type { SkillDisplayMode, SkillSummary } from "../skill-data"
import type { SidebarTab } from "../sidebar-types"
import { mixRgba, pickContrastColor } from "../color-utils"
import { SPINNER_FRAMES, SPINNER_INTERVAL_MS } from "./activity-spinner"
import { mixRgb, useBreathingWeight, useEasedProgress, useMinimumActive } from "./breathing"
import { McpPanel } from "./mcp-panel"
import { SkillsPanel } from "./skills-panel"

const GEAR_WIDTH = 2
const DIVIDER_WIDTH = 1
const REFRESH_WIDTH = 2
const INITIAL_HEADER_WIDTH = 37
const MCP_LABEL = "MCP"
const SKILL_LABEL = "SKILL"
const MCP_ICON = "\u{29C9}"
const SKILL_ICON = "\u{2756}"

export interface HeaderLayout {
  tier: "wide" | "medium" | "compact" | "minimal"
  padX: number
  showIcon: boolean
  showCount: boolean
  mcpLabel: string
  skillLabel: string
  mcpCount: string
  skillCount: string
  /** Equals `switchOn`. */
  showSkillTab: boolean
  /** Always 0 when `showSkillTab` is false; otherwise 2, 1 (and 0 in the extreme fallback). */
  sepWidth: number
  minSpacerWidth: number
  /** Always 2. */
  gearWidth: number
  /** Always 1. */
  dividerWidth: number
  /** Always 2. */
  refreshWidth: number
  naturalWidth: number
}

interface LayoutCandidate {
  tier: HeaderLayout["tier"]
  padX: number
  showIcon: boolean
  showCount: boolean
  sepWidth: number
  minSpacerWidth: number
}

/**
 * Single badge width: left padding + (icon + gap) + label + (gap + count pill).
 * There is no outer right padding: the count pill's own right padding is the badge tail.
 */
export function badgeWidthOf(candidate: Pick<LayoutCandidate, "padX" | "showIcon" | "showCount">, label: string, count: string): number {
  const iconPart = candidate.showIcon ? 1 + 1 : 0
  const countPart = candidate.showCount ? 1 + count.length + 2 : 0
  return candidate.padX + iconPart + label.length + countPart
}

function naturalWidthOf(
  candidate: LayoutCandidate,
  showSkillTab: boolean,
  mcpCount: string,
  skillCount: string,
): number {
  const mcpWidth = badgeWidthOf(candidate, MCP_LABEL, mcpCount)
  const skillWidth = showSkillTab
    ? candidate.sepWidth + badgeWidthOf(candidate, SKILL_LABEL, skillCount)
    : 0
  return 2 + mcpWidth + skillWidth + candidate.minSpacerWidth + DIVIDER_WIDTH + REFRESH_WIDTH + GEAR_WIDTH
}

/**
 * Deterministic width degradation for the merged header:
 * wide → medium → compact → minimal, then an extreme fallback below 19 columns.
 * The first tier whose natural width fits `input.width` wins.
 */
export function computeHeaderLayout(input: {
  width: number; switchOn: boolean; mcpCount: number; skillCount: number
}): HeaderLayout {
  const showSkillTab = input.switchOn
  const mcpCount = String(input.mcpCount)
  const skillCount = String(input.skillCount)
  const candidates: LayoutCandidate[] = [
    {
      tier: "wide",
      padX: 1,
      showIcon: true,
      showCount: true,
      sepWidth: showSkillTab ? 2 : 0,
      minSpacerWidth: 1,
    },
    {
      tier: "medium",
      padX: 1,
      showIcon: true,
      showCount: true,
      sepWidth: showSkillTab ? 1 : 0,
      minSpacerWidth: 1,
    },
    {
      tier: "compact",
      padX: 1,
      showIcon: false,
      showCount: true,
      sepWidth: showSkillTab ? 1 : 0,
      minSpacerWidth: 1,
    },
    {
      tier: "minimal",
      padX: 1,
      showIcon: false,
      showCount: false,
      sepWidth: showSkillTab ? 1 : 0,
      minSpacerWidth: 1,
    },
  ]
  for (const candidate of candidates) {
    const naturalWidth = naturalWidthOf(candidate, showSkillTab, mcpCount, skillCount)
    if (naturalWidth <= input.width) {
      return {
        tier: candidate.tier,
        padX: candidate.padX,
        showIcon: candidate.showIcon,
        showCount: candidate.showCount,
        mcpLabel: MCP_LABEL,
        skillLabel: SKILL_LABEL,
        mcpCount,
        skillCount,
        showSkillTab,
        sepWidth: candidate.sepWidth,
        minSpacerWidth: candidate.minSpacerWidth,
        gearWidth: GEAR_WIDTH,
        dividerWidth: DIVIDER_WIDTH,
        refreshWidth: REFRESH_WIDTH,
        naturalWidth,
      }
    }
  }
  const fallback: LayoutCandidate = {
    tier: "minimal",
    padX: 0,
    showIcon: false,
    showCount: false,
    sepWidth: 0,
    minSpacerWidth: 0,
  }
  return {
    tier: fallback.tier,
    padX: fallback.padX,
    showIcon: fallback.showIcon,
    showCount: fallback.showCount,
    mcpLabel: MCP_LABEL,
    skillLabel: SKILL_LABEL,
    mcpCount,
    skillCount,
    showSkillTab,
    sepWidth: fallback.sepWidth,
    minSpacerWidth: fallback.minSpacerWidth,
    gearWidth: GEAR_WIDTH,
    dividerWidth: DIVIDER_WIDTH,
    refreshWidth: REFRESH_WIDTH,
    naturalWidth: naturalWidthOf(fallback, showSkillTab, mcpCount, skillCount),
  }
}

export interface SkillsMcpBarProps {
  collapsed: Accessor<boolean>
  activeTab: Accessor<SidebarTab>
  switchOn: Accessor<boolean>
  onToggleCollapsed: () => void
  onSelectTab: (tab: SidebarTab) => void
  onOpenManage: () => void
  refreshing: Accessor<boolean>
  onRefresh: () => void
  servers: Accessor<McpServer[]>
  invoking: Accessor<ReadonlySet<string>>
  used: Accessor<ReadonlySet<string>>
  dismissed: Accessor<ReadonlySet<string>>
  onServerClick: (server: McpServer) => void
  onServerRetry: (server: McpServer) => void
  skills: Accessor<SkillSummary[]>
  skillScope: Accessor<SkillDisplayMode>
  loadedIDs: Accessor<Set<string>>
  invokingIDs: Accessor<Set<string>>
  dismissedIDs: Accessor<ReadonlySet<string>>
  emptyMessage: Accessor<string>
  locationDirectory: Accessor<string>
  visibleSkills: Accessor<number>
  onSkillClick: (skill: SkillSummary, button: 0 | 1 | 2) => void
  theme: Accessor<ResolvedTheme>
  themeMode: Accessor<ThemeMode>
}

type HoverTarget = "mcp" | "skill" | "refresh" | "gear" | undefined

export function SkillsMcpBar(props: SkillsMcpBarProps) {
  const [hovered, setHovered] = createSignal<HoverTarget>(undefined)
  const [headerWidth, setHeaderWidth] = createSignal(INITIAL_HEADER_WIDTH)
  const [showAll, setShowAll] = createSignal(false)
  const [refreshFrame, setRefreshFrame] = createSignal(0)
  createEffect(() => {
    if (!props.refreshing()) {
      setRefreshFrame(0)
      return
    }
    setRefreshFrame(0)
    const timer = setInterval(() => {
      setRefreshFrame((index) => (index + 1) % SPINNER_FRAMES.length)
    }, SPINNER_INTERVAL_MS)
    onCleanup(() => clearInterval(timer))
  })
  const refreshGlyph = () => props.refreshing() ? SPINNER_FRAMES[refreshFrame()] : "↻"

  const layout = createMemo(() => computeHeaderLayout({
    width: headerWidth(),
    switchOn: props.switchOn(),
    mcpCount: props.servers().length,
    skillCount: props.skills().length,
  }))

  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff"

  // MCP badge: low-saturation two-tone palette (left light, right deep), defined by design spec.
  const mcpPalette = (selected: boolean, isHovered: boolean) => {
    if (selected) {
      const left = RGBA.fromHex("#8199B2")
      const frame = RGBA.fromHex("#AFC7DF")
      const bg = isHovered ? mixRgba(left, frame, 0.20) : left
      return {
        bg,
        fg: RGBA.fromHex("#142019"),
        countBg: RGBA.fromHex("#35495E"),
        countFg: frame,
      }
    }
    const left = RGBA.fromHex("#252F3B")
    const right = RGBA.fromHex("#1E2630")
    const text = RGBA.fromHex("#71859B")
    return {
      bg: isHovered ? mixRgba(left, text, 0.15) : left,
      fg: text,
      countBg: isHovered ? mixRgba(right, text, 0.12) : right,
      countFg: text,
    }
  }

  // SKILL badge: low-saturation two-tone palette (left light, right deep), defined by design spec.
  const skillPalette = (selected: boolean, isHovered: boolean) => {
    if (selected) {
      const left = RGBA.fromHex("#8DAA7D")
      const frame = RGBA.fromHex("#BBD9A6")
      const bg = isHovered ? mixRgba(left, frame, 0.20) : left
      return {
        bg,
        fg: RGBA.fromHex("#142019"),
        countBg: RGBA.fromHex("#3C5033"),
        countFg: frame,
      }
    }
    const left = RGBA.fromHex("#293526")
    const right = RGBA.fromHex("#222C20")
    const text = RGBA.fromHex("#7C9471")
    return {
      bg: isHovered ? mixRgba(left, text, 0.15) : left,
      fg: text,
      countBg: isHovered ? mixRgba(right, text, 0.12) : right,
      countFg: text,
    }
  }

  // Tab activation/deactivation eases palette colors in both directions; no layout change.
  const [stateTrigger, setStateTrigger] = createSignal(0)
  const [previousTab, setPreviousTab] = createSignal<SidebarTab | undefined>(undefined)
  let currentTab = props.activeTab()
  createEffect(() => {
    const tab = props.activeTab()
    if (tab === currentTab) return
    setPreviousTab(currentTab)
    currentTab = tab
    setStateTrigger((value) => value + 1)
  })
  const stateProgress = useEasedProgress(stateTrigger)
  const stateAmount = (tab: SidebarTab) => {
    const progress = stateProgress()
    if (props.activeTab() === tab) return progress
    if (previousTab() === tab) return 1 - progress
    return 0
  }
  const blendColors = (tab: "mcp" | "skill") => {
    const palette = tab === "mcp" ? mcpPalette : skillPalette
    const isHovered = hovered() === tab
    const active = palette(true, isHovered)
    const inactive = palette(false, isHovered)
    const amount = stateAmount(tab)
    return {
      bg: mixRgba(inactive.bg, active.bg, amount),
      fg: mixRgba(inactive.fg, active.fg, amount),
      countBg: mixRgba(inactive.countBg, active.countBg, amount),
      countFg: mixRgba(inactive.countFg, active.countFg, amount),
    }
  }
  const mcpColors = createMemo(() => blendColors("mcp"))
  const skillColors = createMemo(() => blendColors("skill"))

  // While invoking, the icon breathes smoothly (1400ms period, 55ms frames, sine ease-in-out)
  // between the badge's highlighted-state icon color and its non-highlighted-state icon color.
  const mcpInvoking = useMinimumActive(createMemo(() => {
    const s = props.invoking()
    return s != null && s.size > 0
  }))
  const mcpBreath = useBreathingWeight(mcpInvoking)
  const mcpIconFg = () => !mcpInvoking()
    ? mcpColors().fg
    : mixRgb(mcpPalette(false, false).fg, mcpPalette(true, false).fg, mcpBreath())
  const skillInvoking = useMinimumActive(createMemo(() => props.invokingIDs().size > 0))
  const skillBreath = useBreathingWeight(skillInvoking)
  const skillIconFg = () => !skillInvoking()
    ? skillColors().fg
    : mixRgb(skillPalette(false, false).fg, skillPalette(true, false).fg, skillBreath())

  const refreshHover = () => hovered() === "refresh"
  const refreshHoverBg = (): RGBA | undefined => refreshHover() ? props.theme().background.raised.base : undefined
  const refreshFg = () => props.refreshing() ? props.theme().text.muted : refreshHover() ? props.theme().text.base : props.theme().text.muted
  const gearHoverBg = (): RGBA | undefined => hovered() === "gear" ? props.theme().background.raised.base : undefined
  const gearHoverFg = () => hovered() === "gear" ? props.theme().text.base : props.theme().text.muted

  const guardDown = (event: MouseEvent) => {
    event.preventDefault()
    event.stopPropagation()
  }
  const guardUp = (action: () => void) => (event: MouseEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    action()
  }
  const hoverOn = (target: "mcp" | "skill" | "refresh" | "gear") => (event: MouseEvent) => {
    event.stopPropagation()
    setHovered(target)
  }
  const clearHover = (event?: MouseEvent) => {
    event?.stopPropagation()
    setHovered(undefined)
  }
  const onMcpChipClick = () => {
    props.onSelectTab("mcp")
  }
  const onSkillChipClick = () => {
    props.onSelectTab("skill")
  }

  const mcpBadgeWidth = () => badgeWidthOf(layout(), layout().mcpLabel, layout().mcpCount)
  const skillBadgeWidth = () => badgeWidthOf(layout(), layout().skillLabel, layout().skillCount)

  return (
    <box id="mcp-skill-bar" flexDirection="column" paddingRight={1} onMouseMove={clearHover}>
      <box
        id="mcp-skill-bar.header"
        width="100%"
        height={1}
        flexDirection="row"
        alignItems="flex-start"
        onSizeChange={function () { setHeaderWidth(this.width) }}
      >
        <box
          id="mcp-skill-bar.toggle"
          width={2}
          height={1}
          flexShrink={0}
          onMouseDown={guardDown}
          onMouseUp={guardUp(props.onToggleCollapsed)}
        >
          <text height={1} width={2} wrapMode="none" fg={normalColor()}>{props.collapsed() ? "▶" : "▼"}</text>
        </box>

        <box
          id="mcp-skill-bar.tab-mcp"
          flexDirection="row"
          width={mcpBadgeWidth()}
          height={1}
          paddingLeft={layout().padX}
          flexShrink={0}
          backgroundColor={mcpColors().bg}
          onMouseMove={hoverOn("mcp")}
          onMouseDown={guardDown}
          onMouseUp={guardUp(onMcpChipClick)}
        >
          <Show when={layout().showIcon}>
            <text height={1} width={1} flexShrink={0} wrapMode="none" fg={mcpIconFg()} attributes={TextAttributes.BOLD}>{MCP_ICON}</text>
            <box width={1} height={1} flexShrink={0} />
          </Show>
          <text
            height={1}
            width={layout().mcpLabel.length}
            flexShrink={0}
            wrapMode="none"
            fg={mcpColors().fg}
            attributes={props.activeTab() === "mcp" ? TextAttributes.BOLD : TextAttributes.NONE}
          >
            {layout().mcpLabel}
          </text>
          <Show when={layout().showCount}>
            <box width={1} height={1} flexShrink={0} />
            <box
              id="mcp-skill-bar.tab-mcp.count"
              flexDirection="row"
              height={1}
              paddingX={1}
              flexShrink={0}
              backgroundColor={mcpColors().countBg}
            >
              <text height={1} width={layout().mcpCount.length} flexShrink={0} wrapMode="none" fg={mcpColors().countFg}>
                {layout().mcpCount}
              </text>
            </box>
          </Show>
        </box>

        <Show when={layout().showSkillTab}>
          <box
            width={layout().sepWidth}
            height={1}
            flexShrink={0}
            onMouseMove={clearHover}
          />

          <box
            id="mcp-skill-bar.tab-skill"
            flexDirection="row"
            width={skillBadgeWidth()}
            height={1}
            paddingLeft={layout().padX}
            flexShrink={0}
            backgroundColor={skillColors().bg}
            onMouseMove={hoverOn("skill")}
            onMouseDown={guardDown}
            onMouseUp={guardUp(onSkillChipClick)}
          >
            <Show when={layout().showIcon}>
              <text height={1} width={1} flexShrink={0} wrapMode="none" fg={skillIconFg()} attributes={TextAttributes.BOLD}>{SKILL_ICON}</text>
              <box width={1} height={1} flexShrink={0} />
            </Show>
            <text
              height={1}
              width={layout().skillLabel.length}
              flexShrink={0}
              wrapMode="none"
              fg={skillColors().fg}
              attributes={props.activeTab() === "skill" ? TextAttributes.BOLD : TextAttributes.NONE}
            >
              {layout().skillLabel}
            </text>
            <Show when={layout().showCount}>
              <box width={1} height={1} flexShrink={0} />
              <box
                id="mcp-skill-bar.tab-skill.count"
                flexDirection="row"
                height={1}
                paddingX={1}
                flexShrink={0}
                backgroundColor={skillColors().countBg}
              >
                <text height={1} width={layout().skillCount.length} flexShrink={0} wrapMode="none" fg={skillColors().countFg}>
                  {layout().skillCount}
                </text>
              </box>
            </Show>
          </box>
        </Show>

        <box
          flexGrow={1}
          minWidth={layout().minSpacerWidth}
          height={1}
          onMouseMove={clearHover}
        />

        <text
          id="mcp-skill-bar.divider"
          width={DIVIDER_WIDTH}
          height={1}
          flexShrink={0}
          wrapMode="none"
          fg={props.theme().text.muted}
          onMouseMove={clearHover}
        >│</text>

        <box
          id="mcp-skill-bar.refresh"
          width={REFRESH_WIDTH}
          height={1}
          flexShrink={0}
          backgroundColor={refreshHoverBg()}
          onMouseMove={hoverOn("refresh")}
          onMouseDown={guardDown}
          onMouseUp={guardUp(props.onRefresh)}
        >
          <text height={1} width={REFRESH_WIDTH} wrapMode="none" textAlign="right" fg={refreshFg()}>{refreshGlyph()}</text>
        </box>

        <box
          id="mcp-skill-bar.manage"
          width={GEAR_WIDTH}
          height={1}
          flexShrink={0}
          backgroundColor={gearHoverBg()}
          onMouseMove={hoverOn("gear")}
          onMouseDown={guardDown}
          onMouseUp={guardUp(props.onOpenManage)}
        >
          <text height={1} width={GEAR_WIDTH} wrapMode="none" textAlign="right" fg={gearHoverFg()}>⚙</text>
        </box>
      </box>

      <Show when={!props.collapsed()}>
        {/* One blank row keeps the badge header visually separate from the list. */}
        <box id="mcp-skill-bar.gap" height={1} width="100%" flexShrink={0} />
        <Show
          when={props.activeTab() === "mcp" || !props.switchOn()}
          fallback={
            <SkillsPanel
              skills={props.skills}
              scope={props.skillScope}
              loadedIDs={props.loadedIDs}
              invokingIDs={props.invokingIDs}
              dismissedIDs={props.dismissedIDs}
              emptyMessage={props.emptyMessage}
              theme={props.theme}
              themeMode={props.themeMode}
              locationDirectory={props.locationDirectory}
              visibleSkills={props.visibleSkills}
              showAll={showAll}
              onToggleShowAll={() => setShowAll((value) => !value)}
              onSkillClick={props.onSkillClick}
            />
          }
        >
          <McpPanel
            servers={props.servers}
            invoking={props.invoking}
            used={props.used}
            dismissed={props.dismissed}
            onServerClick={props.onServerClick}
            onServerRetry={props.onServerRetry}
            theme={props.theme}
            themeMode={props.themeMode}
          />
        </Show>
      </Show>
    </box>
  )
}
