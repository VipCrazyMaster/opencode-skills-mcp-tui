/** @jsxImportSource @opentui/solid */

// Smooth 1400ms breathing (0 → 1 → 0, sine ease-in-out) using OpenTUI's Timeline
// animation primitives (`inOutSine`, alternate half-cycles) driven at ~55ms frames.
import { createEffect, createSignal, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import { RGBA, Timeline } from "@opentui/core"

export const BREATHING_PERIOD_MS = 1400
export const BREATHING_INTERVAL_MS = 55
/** Keep short tool calls visibly animated for at least one full breathing cycle. */
export const BREATHING_MIN_ACTIVE_MS = 1500

/** Shared in-out sine easing for breathing and one-shot state transitions. */
const EASE_IN_OUT_SINE = "inOutSine" as const
const TRANSITION_DURATION_MS = 260
const TRANSITION_INTERVAL_MS = 16
const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))

const toRgba = (color: string | RGBA): RGBA => (typeof color === "string" ? RGBA.fromHex(color) : color)

declare const performance: { now(): number }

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

/** Hold `active` true for at least `minMs` after each activation so fast tool calls stay visible. */
export function useMinimumActive(active: Accessor<boolean>, minMs = BREATHING_MIN_ACTIVE_MS): Accessor<boolean> {
  const [held, setHeld] = createSignal(false)
  let timer: ReturnType<typeof setTimeout> | undefined
  const clear = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }
  createEffect(() => {
    const nowActive = active()
    clear()
    if (nowActive) {
      setHeld(true)
      return
    }
    if (!held()) return
    timer = setTimeout(() => {
      timer = undefined
      setHeld(false)
    }, minMs)
  })
  onCleanup(clear)
  return held
}

/**
 * 0 → 1 → 0 sine ease-in-out breathing weight over 1400ms.
 * Uses OpenTUI's Timeline with two 700ms alternate `inOutSine` half-cycles,
 * updated every 55ms (~50–60ms frame interval).
 */
export function useBreathingWeight(active: Accessor<boolean>): Accessor<number> {
  const [weight, setWeight] = createSignal(0)
  const target = { value: 0 }
  const timeline = new Timeline({ duration: BREATHING_PERIOD_MS, loop: true, autoplay: false })
  timeline.add(target, {
    value: 1,
    duration: BREATHING_PERIOD_MS / 2,
    ease: EASE_IN_OUT_SINE,
    alternate: true,
    loop: true,
    onUpdate: () => setWeight(target.value),
  })
  let timer: ReturnType<typeof setInterval> | undefined
  let last = 0
  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
  createEffect(() => {
    stop()
    if (active()) {
      target.value = 0
      setWeight(0)
      timeline.restart()
      last = performance.now()
      timer = setInterval(() => {
        const now = performance.now()
        timeline.update(Math.max(0, now - last))
        last = now
      }, BREATHING_INTERVAL_MS)
      return
    }
    timeline.pause()
    target.value = 0
    setWeight(0)
  })
  onCleanup(stop)
  return weight
}

/**
 * One-shot 0 → 1 eased transition restarted whenever `trigger` changes.
 * Reuses the breathing Timeline and `inOutSine` easing; the initial render is settled at 1.
 */
export function useEasedProgress(trigger: Accessor<unknown>, duration = TRANSITION_DURATION_MS): Accessor<number> {
  const [progress, setProgress] = createSignal(1)
  const target = { value: 1 }
  let timer: ReturnType<typeof setInterval> | undefined
  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
  const timeline = new Timeline({ duration, loop: false, autoplay: false })
  timeline.add(target, {
    value: 1,
    duration,
    ease: EASE_IN_OUT_SINE,
    onUpdate: () => setProgress(clamp01(target.value)),
    onComplete: () => {
      setProgress(1)
      stop()
    },
  })
  let last = 0
  let mounted = false
  createEffect(() => {
    trigger()
    stop()
    if (!mounted) {
      mounted = true
      target.value = 1
      setProgress(1)
      return
    }
    target.value = 0
    setProgress(0)
    timeline.restart()
    last = performance.now()
    timer = setInterval(() => {
      const now = performance.now()
      timeline.update(Math.max(0, now - last))
      last = now
      if (timeline.isComplete) {
        setProgress(1)
        stop()
      }
    }, TRANSITION_INTERVAL_MS)
  })
  onCleanup(stop)
  return progress
}
