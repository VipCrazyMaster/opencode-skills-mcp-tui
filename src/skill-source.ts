import { realpathSync } from "node:fs"
import { homedir } from "node:os"
import { posix, win32, default as path } from "node:path"

export type SkillSourceKind = "project" | "user" | "plugin" | "builtin" | "unknown"

export interface SourceRoots {
  projectSkillsRoot: string
  userSkillsRoot: string
}

const MAX_ANCESTOR_STEPS = 64

// Choose the path's own syntax, not the host OS, for pure-string classification.
const pathFor = (p: string) => /^(?:[a-z]:[\\/]|\\\\)/i.test(p) ? win32 : posix

const isHostWindows = process.platform === "win32"
const normCase = (p: string) => isHostWindows ? p.toLowerCase() : p

// `realpathSync.native` resolves 8.3 short names, symlinks and junctions on Windows
// (Bun's JS-port `realpathSync` does not expand short names/subst). This matches the
// native `realpath` used by `fs/promises` in `src/skill-admin.ts` on every platform.
const nativeRealpathSync = realpathSync.native

/**
 * Canonicalize a path even when it (or its parent) no longer exists: resolve the nearest
 * existing ancestor with `realpathSync.native` and append the remaining suffix. This keeps
 * symlink aliases (for example `/tmp` → `/private/tmp`, or Windows junction/8.3 aliases)
 * equal after a skill directory has been moved into the trash. Never creates or writes paths.
 */
export function canonicalPathSync(p: string | undefined): string {
  if (!p) return ""
  try {
    return nativeRealpathSync(p)
  } catch {}
  const segments: string[] = []
  let current = path.resolve(p)
  for (let step = 0; step < MAX_ANCESTOR_STEPS; step++) {
    try {
      const realAncestor = nativeRealpathSync(current)
      return segments.length > 0 ? path.join(realAncestor, ...segments) : realAncestor
    } catch {
      const parent = path.dirname(current)
      if (parent === current) break // Reached the filesystem root; fall back to lexical resolution.
      segments.unshift(path.basename(current))
      current = parent
    }
  }
  return path.resolve(p)
}

export function isSamePath(a: string, b: string): boolean {
  return normCase(path.resolve(a)) === normCase(path.resolve(b))
}

export function isSameCanonicalPath(a: string | undefined, b: string | undefined): boolean {
  if (!a || !b) return false
  const first = canonicalPathSync(a)
  const second = canonicalPathSync(b)
  if (!first || !second) return false
  return isSamePath(first, second)
}

/** Whitelist roots for local skills, canonicalized (works while the directories do not exist yet). */
export function sourceRootsFor(workspaceDir: string | undefined, homeDir?: string): SourceRoots {
  const home = homeDir ?? homedir()
  const projectSkillsRoot = workspaceDir
    ? canonicalPathSync(path.join(workspaceDir, ".opencode", "skills"))
    : ""
  const userSkillsRoot = home
    ? canonicalPathSync(path.join(home, ".config", "opencode", "skills"))
    : ""
  return { projectSkillsRoot, userSkillsRoot }
}

function folded(pathModule: typeof posix | typeof win32, value: string): string {
  return pathModule === win32 ? value.toLowerCase() : value
}

/** Only a direct `<root>/<dir>/SKILL.md` entry counts as a local project/user skill. */
export function isDirectChildOfScopeRoot(
  skillPath: string | undefined,
  scope: "project" | "user",
  roots: SourceRoots,
): boolean {
  if (!skillPath) return false
  const root = scope === "project" ? roots?.projectSkillsRoot : roots?.userSkillsRoot
  if (!root) return false
  const syntax = pathFor(skillPath)
  if (syntax === win32) {
    // Pure string fast path for win32 paths: never run host fs calls on foreign `C:\...` or UNC.
    if (win32.basename(skillPath) !== "SKILL.md") return false
    const skillDir = win32.dirname(skillPath)
    const parent = win32.dirname(skillDir)
    if (win32.resolve(parent).toLowerCase() === win32.resolve(root).toLowerCase()) return true
    // On non-Windows hosts a non-matching synthetic win32 path is not local; on Windows,
    // fall through to canonical resolution so junction/symlink/8.3 aliases still match.
    if (!isHostWindows) return false
  }
  if (syntax.basename(skillPath) !== "SKILL.md") return false
  const skillDir = canonicalPathSync(syntax.dirname(skillPath))
  const canonicalRoot = canonicalPathSync(root)
  if (!skillDir || !canonicalRoot) return false
  return isSamePath(path.dirname(skillDir), canonicalRoot)
}

/** Display classification for a skill path; plugin/builtin checks precede local whitelist roots. */
export function classifySkillSource(skillPath: string | undefined, roots: SourceRoots): SkillSourceKind {
  if (!skillPath) return "unknown"
  const syntax = pathFor(skillPath)
  const normalized = syntax === win32 ? skillPath.replace(/\\/g, "/") : skillPath
  const segments = normalized.split("/").filter(Boolean)
  const fold = (value: string) => folded(syntax, value)
  const isPlugin = segments.some((segment, index) =>
    fold(segment) === "node_modules" ||
    (fold(segment) === ".cache" && index + 1 < segments.length && fold(segments[index + 1]!) === "opencode"))
  if (isPlugin) return "plugin"
  if (segments.some((segment) => fold(segment) === "builtin")) return "builtin"
  if (isDirectChildOfScopeRoot(skillPath, "project", roots)) return "project"
  if (isDirectChildOfScopeRoot(skillPath, "user", roots)) return "user"
  return "unknown"
}

const SHORT_LABELS: Record<SkillSourceKind, string> = {
  project: "proj",
  user: "user",
  plugin: "plug",
  builtin: "core",
  unknown: "ext ",
}

const FULL_LABELS: Record<SkillSourceKind, string> = {
  project: "project",
  user: "user",
  plugin: "plugin",
  builtin: "builtin",
  unknown: "external",
}

/** Fixed 4-character label for the narrow source column (`proj`/`user`/`plug`/`core`/`ext `). */
export function sourceShortLabel(kind: SkillSourceKind): string {
  return SHORT_LABELS[kind] ?? SHORT_LABELS.unknown
}

export function sourceFullLabel(kind: SkillSourceKind): string {
  return FULL_LABELS[kind] ?? FULL_LABELS.unknown
}

export type SkillSourceCounts = Record<"proj" | "user" | "plug" | "core" | "ext", number>

/** Count skills by fixed display source label (`proj`/`user`/`plug`/`core`/`ext`). */
export function countSkillSources(skills: readonly { source: SkillSourceKind }[]): SkillSourceCounts {
  const counts: SkillSourceCounts = { proj: 0, user: 0, plug: 0, core: 0, ext: 0 }
  for (const skill of skills) {
    if (skill.source === "project") counts.proj += 1
    else if (skill.source === "user") counts.user += 1
    else if (skill.source === "plugin") counts.plug += 1
    else if (skill.source === "builtin") counts.core += 1
    else counts.ext += 1
  }
  return counts
}
