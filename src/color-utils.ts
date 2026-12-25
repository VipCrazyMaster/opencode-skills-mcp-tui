import { RGBA } from "@opentui/core"

const clamp01 = (value: number) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))

/** Linear blend `bg * (1 - weight) + fg * weight` (0.18 → 0.82 / 0.18). */
export function mixRgba(bg: RGBA, fg: RGBA, fgWeight: number): RGBA {
  const weight = clamp01(fgWeight)
  const inverse = 1 - weight
  return RGBA.fromValues(
    bg.r * inverse + fg.r * weight,
    bg.g * inverse + fg.g * weight,
    bg.b * inverse + fg.b * weight,
    bg.a * inverse + fg.a * weight,
  )
}

function linearizeChannel(channel: number): number {
  const value = clamp01(channel)
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

/** WCAG relative luminance of an sRGB color. */
export function relativeLuminance(color: RGBA): number {
  return 0.2126 * linearizeChannel(color.r) + 0.7152 * linearizeChannel(color.g) + 0.0722 * linearizeChannel(color.b)
}

/** WCAG contrast ratio between two colors (1..21). */
export function contrastRatio(a: RGBA, b: RGBA): number {
  const first = relativeLuminance(a)
  const second = relativeLuminance(b)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Pick the candidate with the highest contrast against `bg`; ties keep the first candidate. */
export function pickContrastColor(bg: RGBA, candidates: readonly RGBA[]): RGBA {
  if (candidates.length === 0) throw new Error("pickContrastColor requires at least one candidate")
  let best = candidates[0]!
  let bestRatio = contrastRatio(bg, best)
  for (let index = 1; index < candidates.length; index++) {
    const candidate = candidates[index]!
    const ratio = contrastRatio(bg, candidate)
    if (ratio > bestRatio) {
      best = candidate
      bestRatio = ratio
    }
  }
  return best
}
