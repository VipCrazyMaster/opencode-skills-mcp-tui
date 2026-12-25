import type { SkillDisplayMode, SkillTokenMode } from "./skill-data"

export const CURRENT_SETTINGS_VERSION = 2
export const VISIBLE_SKILL_VALUES = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const
export const DEFAULT_VISIBLE_SKILLS = 10

type ClickAction = "left-click" | "middle-click" | "right-click" | "off"
type OnOff = "off" | "on"

export interface NormalizedSettings {
  switch: OnOff
  scope: SkillDisplayMode
  visibleSkills: number
  preview: ClickAction
  mention: ClickAction
  token: SkillTokenMode
  state: OnOff
}

export type StoredSettings = Partial<Omit<NormalizedSettings, "token">> & {
  token?: string
  settingsVersion?: number
  displayMode?: SkillDisplayMode
}

/** Factory: every call returns a fresh object; never export one shared mutable default. */
export function defaultStoredSettings(): StoredSettings {
  return {
    settingsVersion: CURRENT_SETTINGS_VERSION,
    switch: "on", scope: "model", visibleSkills: DEFAULT_VISIBLE_SKILLS, preview: "left-click", mention: "right-click",
    token: "listing", state: "on",
  }
}

const DISPLAY_MODES: readonly SkillDisplayMode[] = ["model", "registered", "loaded"]
const CLICK_ACTIONS: readonly ClickAction[] = ["left-click", "middle-click", "right-click", "off"]
const ON_OFF: readonly OnOff[] = ["on", "off"]

function asDisplayMode(value: unknown): SkillDisplayMode | undefined {
  return typeof value === "string" && (DISPLAY_MODES as readonly string[]).includes(value)
    ? value as SkillDisplayMode
    : undefined
}

function asClickAction(value: unknown): ClickAction | undefined {
  return typeof value === "string" && (CLICK_ACTIONS as readonly string[]).includes(value)
    ? value as ClickAction
    : undefined
}

function asOnOff(value: unknown): OnOff | undefined {
  return typeof value === "string" && (ON_OFF as readonly string[]).includes(value)
    ? value as OnOff
    : undefined
}

function asVisibleSkills(value: unknown): number | undefined {
  return typeof value === "number" && (VISIBLE_SKILL_VALUES as readonly number[]).includes(value)
    ? value
    : undefined
}

/**
 * Pure migration to the current settings shape.
 * v2 respects an explicit `token: "off"`; everything else (legacy, including old persisted
 * `"off"`/`"metadata"`/`"instructions"`/`"load-delta"`/`"loaded-total"`/missing) becomes `"listing"`.
 * Preview/mention conflict handling stays with the caller.
 */
export function migrateStoredSettings(raw: StoredSettings): NormalizedSettings & { settingsVersion: typeof CURRENT_SETTINGS_VERSION } {
  const value: StoredSettings = raw ?? {}
  const isV2 = value.settingsVersion === CURRENT_SETTINGS_VERSION
  const token: SkillTokenMode = isV2 && value.token === "off" ? "off" : "listing"
  return {
    switch: asOnOff(value.switch) ?? "on",
    scope: asDisplayMode(value.scope) ?? asDisplayMode(value.displayMode) ?? "model",
    visibleSkills: asVisibleSkills(value.visibleSkills) ?? DEFAULT_VISIBLE_SKILLS,
    preview: asClickAction(value.preview) ?? "left-click",
    mention: asClickAction(value.mention) ?? "right-click",
    token,
    state: asOnOff(value.state) ?? "on",
    settingsVersion: CURRENT_SETTINGS_VERSION,
  }
}
