/** @jsxImportSource @opentui/solid */

import { createEffect, createSignal, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import { RGBA } from "@opentui/core"

export const BREATHING_PERIOD_MS = 1400
export const BREATHING_INTERVAL_MS = 55

const toRgba = (color: string | RGBA): RGBA => (typeof color === "string" ? RGBA.fromHex(color) : color)

declare const performance: { now(): number }

const nowMs = (): number => performance.now()

/** Sine ease-in-out weight: 0 → 1 → 0 over one period. */
export function breathingWeight(elapsedMs: number): number {
  const phase = ((elapsedMs % BREATHING_PERIOD_MS) + BREATHING_PERIOD_MS) % BREATHING_PERIOD_MS
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * phase) / BREATHING_PERIOD_MS)
}

/** RGB-only linear blend; alpha stays `base.a`. */
export function mixRgb(base: RGBA, highlight: RGBA, weight: number): RGBA {
  const inverse = 1 - weight
  return RGBA.fromValues(
    base.r * inverse + highlight.r * weight,
    base.g * inverse + highlight.g * weight,
    base.b * inverse + highlight.b * weight,
    base.a,
  )
}

export function breathingColor(base: string | RGBA, highlight: string | RGBA, elapsedMs: number): RGBA {
  return mixRgb(toRgba(base), toRgba(highlight), breathingWeight(elapsedMs))
}

export function useBreathingColor(
  active: Accessor<boolean>,
  base: Accessor<string | RGBA>,
  highlight?: Accessor<string | RGBA>,
): Accessor<RGBA> {
  const [elapsed, setElapsed] = createSignal(0)
  createEffect(() => {
    if (!active()) {
      setElapsed(0)
      return
    }
    setElapsed(0)
    const started = nowMs()
    const timer = setInterval(() => {
      setElapsed(nowMs() - started)
    }, BREATHING_INTERVAL_MS)
    onCleanup(() => clearInterval(timer))
  })
  return () => {
    const baseColor = base()
    if (!active()) return toRgba(baseColor)
    return breathingColor(baseColor, highlight?.() ?? baseColor, elapsed())
  }
}
