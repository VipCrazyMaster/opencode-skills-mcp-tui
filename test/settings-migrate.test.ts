import { expect, test } from "bun:test"
import {
  CURRENT_SETTINGS_VERSION,
  defaultStoredSettings,
  migrateStoredSettings,
} from "../src/settings-migrate"
import type { StoredSettings } from "../src/settings-migrate"

test("CURRENT_SETTINGS_VERSION is 2", () => {
  expect(CURRENT_SETTINGS_VERSION).toBe(2)
})

test("defaultStoredSettings returns the v2 production defaults", () => {
  expect(defaultStoredSettings()).toEqual({
    settingsVersion: 2,
    switch: "on",
    scope: "model",
    visibleSkills: 10,
    preview: "left-click",
    mention: "right-click",
    token: "listing",
    state: "on",
  })
})

test("defaultStoredSettings is a factory: every call returns a fresh independent object", () => {
  const first = defaultStoredSettings()
  const second = defaultStoredSettings()
  expect(first).not.toBe(second)
  expect(first).toEqual(second)

  first.settingsVersion = 1
  first.switch = "off"
  first.scope = "registered"
  first.preview = "middle-click"
  first.mention = "off"
  first.token = "off"
  first.state = "off"
  first.visibleSkills = 5

  expect(second).toEqual({
    settingsVersion: 2,
    switch: "on",
    scope: "model",
    visibleSkills: 10,
    preview: "left-click",
    mention: "right-click",
    token: "listing",
    state: "on",
  })
  expect(defaultStoredSettings().token).toBe("listing")
  expect(defaultStoredSettings().visibleSkills).toBe(10)
})

test("migrateStoredSettings({}) fills every normalized default and marks version 2", () => {
  expect(migrateStoredSettings({})).toEqual({
    switch: "on",
    scope: "model",
    visibleSkills: 10,
    preview: "left-click",
    mention: "right-click",
    token: "listing",
    state: "on",
    settingsVersion: 2,
  })
})

test.each([
  ["missing", undefined],
  ["off", "off"],
  ["metadata", "metadata"],
  ["instructions", "instructions"],
  ["load-delta", "load-delta"],
  ["loaded-total", "loaded-total"],
  ["listing", "listing"],
  ["garbage", "garbage"],
])("legacy token %s (no settingsVersion) migrates to listing", (_label, token) => {
  const legacy: StoredSettings = {
    switch: "off",
    scope: "registered",
    preview: "middle-click",
    mention: "off",
    state: "off",
    ...(token === undefined ? {} : { token }),
  }
  const migrated = migrateStoredSettings(legacy)
  expect(migrated).toEqual({
    switch: "off",
    scope: "registered",
    visibleSkills: 10,
    preview: "middle-click",
    mention: "off",
    token: "listing",
    state: "off",
    settingsVersion: 2,
  })
})

test.each([
  ["off", "off"],
  ["metadata", "metadata"],
  ["instructions", "instructions"],
  ["load-delta", "load-delta"],
  ["loaded-total", "loaded-total"],
  ["garbage", "garbage"],
  ["missing", undefined],
])("legacy settingsVersion 1 token %s migrates to listing", (_label, token) => {
  const legacy = {
    settingsVersion: 1,
    ...(token === undefined ? {} : { token }),
  } satisfies StoredSettings
  expect(migrateStoredSettings(legacy).token).toBe("listing")
  expect(migrateStoredSettings(legacy).settingsVersion).toBe(2)
})

test("v2 keeps an explicit token off", () => {
  const migrated = migrateStoredSettings({ settingsVersion: 2, token: "off" })
  expect(migrated.token).toBe("off")
  expect(migrated.settingsVersion).toBe(2)
})

test.each([
  ["listing", "listing"],
  ["metadata", "listing"],
  ["instructions", "listing"],
  ["load-delta", "listing"],
  ["loaded-total", "listing"],
  ["garbage", "listing"],
  ["missing", "listing"],
])("v2 token %s normalizes to %s", (token, expected) => {
  const stored: StoredSettings = token === "missing"
    ? { settingsVersion: 2 }
    : { settingsVersion: 2, token }
  expect(migrateStoredSettings(stored).token).toBe(expected)
})

test("invalid scope, preview, mention, state and switch fall back to defaults", () => {
  const migrated = migrateStoredSettings({
    settingsVersion: 2,
    switch: "maybe" as never,
    scope: "everything" as never,
    preview: "double-click" as never,
    mention: "tap" as never,
    state: "paused" as never,
    token: "off",
  })
  expect(migrated).toEqual({
    switch: "on",
    scope: "model",
    visibleSkills: 10,
    preview: "left-click",
    mention: "right-click",
    token: "off",
    state: "on",
    settingsVersion: 2,
  })
})

test("displayMode is the legacy scope fallback when scope is absent or invalid", () => {
  expect(migrateStoredSettings({ displayMode: "registered" }).scope).toBe("registered")
  expect(migrateStoredSettings({ displayMode: "loaded" }).scope).toBe("loaded")
  expect(migrateStoredSettings({ displayMode: "model" }).scope).toBe("model")
  expect(migrateStoredSettings({ displayMode: "not-a-mode" as never }).scope).toBe("model")
  expect(migrateStoredSettings({ scope: "loaded", displayMode: "model" }).scope).toBe("loaded")
  expect(migrateStoredSettings({ scope: "bogus" as never, displayMode: "registered" }).scope).toBe("registered")
})

test("preview/mention conflict is preserved verbatim for the caller to validate", () => {
  const migrated = migrateStoredSettings({
    settingsVersion: 2,
    preview: "left-click",
    mention: "left-click",
  })
  expect(migrated.preview).toBe("left-click")
  expect(migrated.mention).toBe("left-click")
})

test("migrateStoredSettings is pure and does not mutate its input", () => {
  const raw: StoredSettings = Object.freeze({
    token: "off",
    scope: "registered",
    preview: "right-click",
    mention: "off",
    state: "off",
    switch: "off",
  })
  const snapshot = { ...raw }
  const migrated = migrateStoredSettings(raw)
  expect(raw).toEqual(snapshot)
  expect(migrated).not.toBe(raw)
  expect(migrated.token).toBe("listing")
  expect(migrated.scope).toBe("registered")
  expect(migrated.visibleSkills).toBe(10)
})

test("migrateStoredSettings tolerates an undefined runtime payload", () => {
  expect(migrateStoredSettings(undefined as unknown as StoredSettings)).toEqual({
    switch: "on",
    scope: "model",
    visibleSkills: 10,
    preview: "left-click",
    mention: "right-click",
    token: "listing",
    state: "on",
    settingsVersion: 2,
  })
})


test.each([5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])("migrateStoredSettings preserves allowed visibleSkills %s", (visibleSkills) => {
  expect(migrateStoredSettings({ settingsVersion: 2, visibleSkills }).visibleSkills).toBe(visibleSkills)
  expect(migrateStoredSettings({ visibleSkills }).visibleSkills).toBe(visibleSkills)
})

test.each([
  ["zero", 0],
  ["below range", 4],
  ["above range", 16],
  ["old value 20", 20],
  ["old value 30", 30],
  ["old value 50", 50],
  ["old value 100", 100],
  ["negative", -5],
  ["decimal", 10.5],
  ["string", "10"],
  ["NaN", Number.NaN],
  ["Infinity", Number.POSITIVE_INFINITY],
  ["null", null],
  ["undefined", undefined],
  ["boolean", true],
])("invalid visibleSkills %s falls back to 10", (_label, visibleSkills) => {
  const stored = { settingsVersion: 2, visibleSkills } as unknown as StoredSettings
  expect(migrateStoredSettings(stored).visibleSkills).toBe(10)
})

test("legacy stored settings without visibleSkills normalize to 10", () => {
  const migrated = migrateStoredSettings({ switch: "off", scope: "registered", state: "off" })
  expect(migrated.visibleSkills).toBe(10)
  expect(migrated.settingsVersion).toBe(CURRENT_SETTINGS_VERSION)
})

test("migrateStoredSettings defaults visibleSkills to 10 when missing at v2", () => {
  expect(migrateStoredSettings({ settingsVersion: 2 }).visibleSkills).toBe(10)
})
