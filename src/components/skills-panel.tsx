/** @jsxImportSource @opentui/solid */

import { For, Show, createMemo } from "solid-js"
import type { Accessor } from "solid-js"
import type { MouseEvent, ThemeMode } from "@opentui/core"
import type { ResolvedTheme } from "@opencode/theme/tui"
import { homedir } from "node:os"
import type { SkillDisplayMode, SkillSummary } from "../skill-data"
import { sortSkillsByLoaded } from "../skill-data"
import { classifySkillSource, sourceRootsFor, sourceShortLabel } from "../skill-source"
import { ActivityIndicator } from "./activity-spinner"

const DEFAULT_VISIBLE_SKILLS = 10

export interface SkillsPanelProps {
  skills: Accessor<SkillSummary[]>
  scope: Accessor<SkillDisplayMode>
  /** All IDs loaded in the current stage, including skills hidden from the model listing. */
  loadedIDs: Accessor<Set<string>>
  /** IDs invoked in the current active turn; shown with a green dot and pinned first. */
  invokingIDs: Accessor<Set<string>>
  /** Loaded IDs whose blue used-marker bullet was dismissed by clicking the row in this session. */
  dismissedIDs: Accessor<ReadonlySet<string>>
  emptyMessage: Accessor<string>
  theme: Accessor<ResolvedTheme>
  themeMode: Accessor<ThemeMode>
  /** Workspace directory used to classify a skill path into its source root. */
  locationDirectory: Accessor<string>
  /** Configured maximum number of rows shown before the "more" row. */
  visibleSkills: Accessor<number>
  /** Controlled expansion state for rows beyond the visible limit. */
  showAll: Accessor<boolean>
  onToggleShowAll: () => void
  onSkillClick: (skill: SkillSummary, button: 0 | 1 | 2) => void
}

export function SkillsPanel(props: SkillsPanelProps) {
  const activeColor = () => props.theme().text.feedback.success.base
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff"
  const displayedSkills = createMemo(() => {
    const loaded = props.loadedIDs()
    return sortSkillsByLoaded(props.skills(), loaded, props.invokingIDs())
  })
  const visibleLimit = createMemo(() => {
    const limit = props.visibleSkills()
    return Number.isFinite(limit) && limit > 0 ? Math.max(1, Math.floor(limit)) : DEFAULT_VISIBLE_SKILLS
  })
  const hiddenCount = createMemo(() => Math.max(0, displayedSkills().length - visibleLimit()))
  const visibleRows = createMemo(() =>
    props.showAll() || displayedSkills().length <= visibleLimit()
      ? displayedSkills()
      : displayedSkills().slice(0, visibleLimit()))
  const sourceRoots = createMemo(() => sourceRootsFor(props.locationDirectory(), homedir()))

  return (
    <box flexDirection="column" width="100%">
      <Show
        when={displayedSkills().length > 0}
        fallback={<text width="100%" flexShrink={0} wrapMode="char" fg={props.theme().text.muted}>{props.emptyMessage()}</text>}
      >
        <For each={visibleRows()}>
          {(skill) => {
            const loaded = () => props.loadedIDs().has(skill.id)
            const invoking = () => props.invokingIDs().has(skill.id)
            const used = () => loaded() && !props.dismissedIDs().has(skill.id)
            const color = () => loaded() || invoking()
              ? normalColor()
              : props.scope() === "model" && skill.modelVisible === false
                ? props.theme().text.muted
                : normalColor()
            // Open on mouseUp, not mouseDown: the host dialog's full-screen
            // backdrop closes the dialog on any mouseup it receives, so a
            // dialog opened during mousedown is dismissed by the release.
            const onRowMouseUp = (event: MouseEvent) => {
              if (event.button !== 0 && event.button !== 1 && event.button !== 2) return
              event.preventDefault()
              event.stopPropagation()
              props.onSkillClick(skill, event.button)
            }

            return (
              <box id={`skills-panel.${skill.id}`} width="100%" height={1} flexDirection="row" columnGap={1} onMouseUp={onRowMouseUp}>
                <ActivityIndicator
                  active={invoking}
                  used={used}
                  color={() => invoking() ? activeColor() : color()}
                />
                {/* Numeric height resets flexShrink; restore it afterwards. */}
                <text
                  flexGrow={1}
                  minWidth={0}
                  height={1}
                  flexShrink={1}
                  wrapMode="none"
                  truncate
                  fg={color()}
                >
                  {skill.name ?? skill.id}
                </text>
                <text
                  id={`skills-panel.${skill.id}.source`}
                  width={4}
                  height={1}
                  flexShrink={0}
                  wrapMode="none"
                  fg={props.theme().text.muted}
                >
                  {sourceShortLabel(classifySkillSource(skill.path, sourceRoots()))}
                </text>
              </box>
            )
          }}
        </For>
        <Show when={hiddenCount() > 0}>
          <box
            id="skills-panel.more"
            width="100%"
            flexDirection="row"
            columnGap={1}
            onMouseUp={(event: MouseEvent) => {
              if (event.button !== 0 && event.button !== 2) return
              event.preventDefault()
              event.stopPropagation()
              props.onToggleShowAll()
            }}
          >
            <text flexShrink={0} fg={props.theme().text.muted}>
              {props.showAll() ? "▾" : "▸"}
            </text>
            <text flexGrow={1} minWidth={0} height={1} flexShrink={1} wrapMode="none" truncate fg={props.theme().text.muted}>
              {props.showAll() ? "Show less" : hiddenCount() + " more"}
            </text>
          </box>
        </Show>
      </Show>
    </box>
  )
}
