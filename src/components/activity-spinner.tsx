/** @jsxImportSource @opentui/solid */

// 10-frame braille spinner at 100ms per frame, matching OMO-Slim's activity indicator.
import { createEffect, createSignal, onCleanup } from "solid-js"
import type { Accessor } from "solid-js"
import type { RGBA } from "@opentui/core"

export const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"] as const
export const SPINNER_INTERVAL_MS = 100
export const USED_GLYPH = "✦"
export const USED_COLOR = "#60a5fa"

export function ActivityIndicator(props: {
  active: Accessor<boolean>
  used?: Accessor<boolean>
  color: Accessor<string | RGBA>
  idle?: string
}) {
  const [frame, setFrame] = createSignal(0)
  const used = () => props.used?.() ?? false
  createEffect(() => {
    if (!props.active()) {
      setFrame(0)
      return
    }
    setFrame(0)
    const timer = setInterval(() => {
      setFrame((index) => (index + 1) % SPINNER_FRAMES.length)
    }, SPINNER_INTERVAL_MS)
    onCleanup(() => clearInterval(timer))
  })

  return (
    <text flexShrink={0} fg={props.active() ? props.color() : used() ? USED_COLOR : props.color()}>
      {props.active() ? SPINNER_FRAMES[frame()] : used() ? USED_GLYPH : (props.idle ?? "•")}
    </text>
  )
}
