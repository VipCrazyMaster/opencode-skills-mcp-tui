import { expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { PLUGIN_VERSION, PLUGIN_VERSION_LABEL } from "../src/version"

test("PLUGIN_VERSION matches package.json version", () => {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string }
  expect(PLUGIN_VERSION).toBe(pkg.version)
  expect(PLUGIN_VERSION).toBe("1.1.3")
  expect(PLUGIN_VERSION_LABEL).toBe(`v${PLUGIN_VERSION}`)
  expect(PLUGIN_VERSION_LABEL).toBe("v1.1.3")
})
