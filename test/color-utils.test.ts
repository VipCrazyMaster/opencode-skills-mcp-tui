import { expect, test } from "bun:test"
import { RGBA } from "@opentui/core"
import { contrastRatio, mixRgba, pickContrastColor, relativeLuminance } from "../src/color-utils"

const black = RGBA.fromHex("#000000")
const white = RGBA.fromHex("#ffffff")

test("relativeLuminance follows WCAG sRGB linearization", () => {
  expect(relativeLuminance(black)).toBe(0)
  expect(relativeLuminance(white)).toBeCloseTo(1, 12)
  // #808080 → 128/255 = 0.50196; linear = ((c + 0.055) / 1.055) ** 2.4 ≈ 0.21586
  expect(relativeLuminance(RGBA.fromHex("#808080"))).toBeCloseTo(0.21586, 4)
  // Pure red contributes only the 0.2126 term; blue only 0.0722.
  expect(relativeLuminance(RGBA.fromHex("#ff0000"))).toBeCloseTo(0.2126, 4)
  expect(relativeLuminance(RGBA.fromHex("#0000ff"))).toBeCloseTo(0.0722, 4)
})

test("contrastRatio(black, white) is 21 and is symmetric", () => {
  expect(contrastRatio(black, white)).toBeCloseTo(21, 10)
  expect(contrastRatio(white, black)).toBeCloseTo(21, 10)
  expect(contrastRatio(black, black)).toBeCloseTo(1, 12)
  expect(contrastRatio(RGBA.fromHex("#777777"), white)).toBeCloseTo(contrastRatio(white, RGBA.fromHex("#777777")), 12)
})

test("mixRgba uses bg*(1-w)+fg*w with 0.18 → 0.82/0.18", () => {
  const mixed = mixRgba(black, white, 0.18)
  // 0.18 * 255 = 45.9 → rounds to 46 in the 8-bit RGBA buffer.
  expect(mixed.toInts()).toEqual([46, 46, 46, 255])
  expect(mixRgba(black, white, 0.5).toInts()).toEqual([128, 128, 128, 255])
  expect(mixRgba(black, white, 0).toInts()).toEqual([0, 0, 0, 255])
  expect(mixRgba(black, white, 1).toInts()).toEqual([255, 255, 255, 255])

  const bg = RGBA.fromHex("#4f9cf7")
  const fg = RGBA.fromHex("#ffffff")
  const bgBefore = bg.toInts()
  const fgBefore = fg.toInts()
  const blended = mixRgba(bg, fg, 0.18)
  // r: 79*0.82 + 255*0.18 = 110.68 → 111; g: 156*0.82 + 255*0.18 = 173.82 → 174; b: 247*0.82 + 255*0.18 = 248.44 → 248
  expect(blended.toInts()).toEqual([111, 174, 248, 255])
  expect(bg.toInts()).toEqual(bgBefore)
  expect(fg.toInts()).toEqual(fgBefore)
})

test("mixRgba mixes alpha and clamps out-of-range weights", () => {
  const halfAlpha = RGBA.fromValues(0, 0, 0, 0.5)
  expect(mixRgba(halfAlpha, black, 0).toInts()).toEqual([0, 0, 0, 128])
  expect(mixRgba(black, white, -1).toInts()).toEqual([0, 0, 0, 255])
  expect(mixRgba(black, white, 2).toInts()).toEqual([255, 255, 255, 255])
})

test("pickContrastColor picks the candidate with maximum contrast regardless of order", () => {
  expect(pickContrastColor(white, [black, white])).toBe(black)
  expect(pickContrastColor(white, [white, black])).toBe(black)
  expect(pickContrastColor(black, [black, white])).toBe(white)
  expect(pickContrastColor(black, [white, black])).toBe(white)
  // A mid-tone background prefers whichever candidate wins the ratio, not simply a fixed index.
  const blue = RGBA.fromHex("#1d4ed8")
  const red = RGBA.fromHex("#ff0000")
  expect(pickContrastColor(black, [red, blue])).toBe(red)
})

test("pickContrastColor keeps the first candidate on a tie", () => {
  const firstWhite = RGBA.fromHex("#ffffff")
  const secondWhite = RGBA.fromHex("#ffffff")
  expect(contrastRatio(black, firstWhite)).toBeCloseTo(contrastRatio(black, secondWhite), 12)
  expect(pickContrastColor(black, [firstWhite, secondWhite])).toBe(firstWhite)
  expect(pickContrastColor(black, [secondWhite, firstWhite])).toBe(secondWhite)
  expect(pickContrastColor(black, [firstWhite])).toBe(firstWhite)
})

test("pickContrastColor rejects an empty candidate list", () => {
  expect(() => pickContrastColor(black, [])).toThrow()
})
