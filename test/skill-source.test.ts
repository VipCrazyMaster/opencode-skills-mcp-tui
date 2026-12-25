import { afterAll, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join } from "node:path"
import {
  canonicalPathSync,
  classifySkillSource,
  isDirectChildOfScopeRoot,
  isSameCanonicalPath,
  isSamePath,
  sourceFullLabel,
  sourceRootsFor,
  sourceShortLabel,
} from "../src/skill-source"
import type { SkillSourceKind, SourceRoots } from "../src/skill-source"

const tempRoots: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "skills-mcp-tui-source-"))
  tempRoots.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of tempRoots) {
    if (dir.startsWith(tmpdir()) || dir.startsWith(realpathSync.native(tmpdir()))) {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

function writeSkill(file: string): void {
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, "---\nname: test\n---\nbody\n")
}

test("canonicalPathSync returns empty string for empty or undefined input", () => {
  expect(canonicalPathSync("")).toBe("")
  expect(canonicalPathSync(undefined)).toBe("")
})

test("canonicalPathSync resolves existing paths directly with realpathSync", () => {
  const realDir = tempDir()
  const real = realpathSync.native(realDir)
  const file = join(realDir, "ws", "skills", "foo", "SKILL.md")
  writeSkill(file)
  expect(canonicalPathSync(file)).toBe(realpathSync.native(file))
  expect(canonicalPathSync(realDir)).toBe(real)
})

test("canonicalPathSync keeps symlink aliases equal after the target file is moved into trash", () => {
  const root = tempDir()
  const realDir = realpathSync.native(root)
  writeSkill(join(root, "ws", "skills", "foo", "SKILL.md"))
  const aliasDir = join(root, "alias")
  symlinkSync(realDir, aliasDir, "dir")

  const aliasSkillMd = join(aliasDir, "ws", "skills", "foo", "SKILL.md")
  const realSkillMd = join(realDir, "ws", "skills", "foo", "SKILL.md")

  // 1. While the file exists both sides canonicalize to the same real path.
  expect(realpathSync.native(aliasSkillMd)).toBe(realSkillMd)
  expect(canonicalPathSync(aliasSkillMd)).toBe(realSkillMd)
  expect(canonicalPathSync(realSkillMd)).toBe(realSkillMd)
  expect(isSameCanonicalPath(aliasSkillMd, realSkillMd)).toBe(true)

  // 2. Move `foo` into trash: the original SKILL.md no longer exists.
  const trashFoo = join(realDir, ".skill-trash", "stamp-foo")
  mkdirSync(join(realDir, ".skill-trash"), { recursive: true })
  renameSync(join(realDir, "ws", "skills", "foo"), trashFoo)
  expect(() => realpathSync.native(realSkillMd)).toThrow()

  // Both alias and real lexical paths resolve the nearest existing ancestor (`.../skills`)
  // and append `foo/SKILL.md`, yielding the same canonical path.
  const expectedAfterTrash = join(realDir, "ws", "skills", "foo", "SKILL.md")
  expect(canonicalPathSync(aliasSkillMd)).toBe(expectedAfterTrash)
  expect(canonicalPathSync(realSkillMd)).toBe(expectedAfterTrash)
  expect(canonicalPathSync(aliasSkillMd)).toBe(canonicalPathSync(realSkillMd))
  expect(isSameCanonicalPath(aliasSkillMd, realSkillMd)).toBe(true)

  // 3. Remove the parent `skills` directory too: multi-level non-existent suffix.
  const trashSkills = join(realDir, ".skill-trash", "stamp-skills")
  renameSync(join(realDir, "ws", "skills"), trashSkills)
  expect(() => realpathSync.native(join(realDir, "ws", "skills"))).toThrow()

  const expectedDeep = join(realDir, "ws", "skills", "foo", "SKILL.md")
  expect(canonicalPathSync(aliasSkillMd)).toBe(expectedDeep)
  expect(canonicalPathSync(realSkillMd)).toBe(expectedDeep)
  expect(canonicalPathSync(aliasSkillMd)).toBe(canonicalPathSync(realSkillMd))
  expect(isSameCanonicalPath(aliasSkillMd, realSkillMd)).toBe(true)
  expect(isSameCanonicalPath(aliasSkillMd, join(realDir, "ws", "skills", "other", "SKILL.md"))).toBe(false)
})

test("isSameCanonicalPath returns false when either side is empty or undefined", () => {
  const root = tempDir()
  const skill = join(realpathSync.native(root), "SKILL.md")
  writeSkill(skill)
  expect(isSameCanonicalPath("", skill)).toBe(false)
  expect(isSameCanonicalPath(skill, "")).toBe(false)
  expect(isSameCanonicalPath("", "")).toBe(false)
  expect(isSameCanonicalPath(undefined, skill)).toBe(false)
  expect(isSameCanonicalPath(skill, undefined)).toBe(false)
  expect(canonicalPathSync("")).toBe("")
})

test("isSamePath normalizes lexical path forms", () => {
  expect(isSamePath("/a/b/../c", "/a/c")).toBe(true)
  expect(isSamePath("/a/b/", "/a/b")).toBe(true)
  expect(isSamePath("/a/b", "/a/c")).toBe(false)
})

test("sourceRootsFor canonicalizes whitelist roots through symlink aliases", () => {
  const root = tempDir()
  const realDir = realpathSync.native(root)
  const aliasDir = join(root, "alias")
  symlinkSync(realDir, aliasDir, "dir")

  const roots = sourceRootsFor(join(aliasDir, "ws"), join(aliasDir, "home"))
  expect(roots).toEqual({
    projectSkillsRoot: join(realDir, "ws", ".opencode", "skills"),
    userSkillsRoot: join(realDir, "home", ".config", "opencode", "skills"),
  })
  expect(sourceRootsFor("").projectSkillsRoot).toBe("")
})

test("sourceRootsFor defaults the user root to the current home directory", () => {
  const roots = sourceRootsFor("/workspace/example")
  expect(roots.userSkillsRoot).toBe(canonicalPathSync(join(homedir(), ".config", "opencode", "skills")))
})

test("classifySkillSource and isDirectChildOfScopeRoot recognize direct local skill entries", () => {
  const root = tempDir()
  const realDir = realpathSync.native(root)
  writeSkill(join(root, "ws", ".opencode", "skills", "foo", "SKILL.md"))
  writeSkill(join(root, "home", ".config", "opencode", "skills", "bar", "SKILL.md"))
  const aliasDir = join(root, "alias")
  symlinkSync(realDir, aliasDir, "dir")

  const roots = sourceRootsFor(join(aliasDir, "ws"), join(aliasDir, "home"))

  const projectAlias = join(aliasDir, "ws", ".opencode", "skills", "foo", "SKILL.md")
  const projectReal = join(realDir, "ws", ".opencode", "skills", "foo", "SKILL.md")
  expect(classifySkillSource(projectAlias, roots)).toBe("project")
  expect(classifySkillSource(projectReal, roots)).toBe("project")
  expect(isDirectChildOfScopeRoot(projectAlias, "project", roots)).toBe(true)
  expect(isDirectChildOfScopeRoot(projectReal, "project", roots)).toBe(true)
  expect(isDirectChildOfScopeRoot(projectReal, "user", roots)).toBe(false)

  const userAlias = join(aliasDir, "home", ".config", "opencode", "skills", "bar", "SKILL.md")
  expect(classifySkillSource(userAlias, roots)).toBe("user")
  expect(isDirectChildOfScopeRoot(userAlias, "user", roots)).toBe(true)
  expect(isDirectChildOfScopeRoot(userAlias, "project", roots)).toBe(false)
})

test("nested subpaths and non-SKILL.md files are not direct children and classify as unknown", () => {
  const root = tempDir()
  const realDir = realpathSync.native(root)
  writeSkill(join(root, "ws", ".opencode", "skills", "foo", "SKILL.md"))
  writeSkill(join(root, "ws", ".opencode", "skills", "foo", "nested", "SKILL.md"))
  writeFileSync(join(root, "ws", ".opencode", "skills", "foo", "README.md"), "readme")
  const roots = sourceRootsFor(join(root, "ws"), join(root, "home"))

  const nested = join(realDir, "ws", ".opencode", "skills", "foo", "nested", "SKILL.md")
  const direct = join(realDir, "ws", ".opencode", "skills", "foo", "SKILL.md")
  const readme = join(realDir, "ws", ".opencode", "skills", "foo", "README.md")
  const rootLevel = join(realDir, "ws", ".opencode", "skills", "SKILL.md")
  const wrongBasename = join(realDir, "ws", ".opencode", "skills", "foo", "skill.md")

  expect(isDirectChildOfScopeRoot(nested, "project", roots)).toBe(false)
  expect(classifySkillSource(nested, roots)).toBe("unknown")
  expect(isDirectChildOfScopeRoot(direct, "project", roots)).toBe(true)
  expect(isDirectChildOfScopeRoot(readme, "project", roots)).toBe(false)
  expect(classifySkillSource(readme, roots)).toBe("unknown")
  expect(isDirectChildOfScopeRoot(rootLevel, "project", roots)).toBe(false)
  expect(classifySkillSource(rootLevel, roots)).toBe("unknown")
  expect(isDirectChildOfScopeRoot(wrongBasename, "project", roots)).toBe(false)
  expect(classifySkillSource(wrongBasename, roots)).toBe("unknown")
})

test("plugin and builtin sources take precedence over local whitelist roots", () => {
  const root = tempDir()
  const realDir = realpathSync.native(root)
  const workspace = join(realDir, "ws")
  const home = join(realDir, "home")
  const roots = sourceRootsFor(workspace, home)

  // A node_modules skill under the workspace still classifies as plugin, not project.
  const nodeModulesSkill = join(workspace, "node_modules", "pkg", "skills", "x", "SKILL.md")
  expect(classifySkillSource(nodeModulesSkill, roots)).toBe("plugin")
  expect(isDirectChildOfScopeRoot(nodeModulesSkill, "project", roots)).toBe(false)

  // Outside node_modules but inside the workspace skills root would be project; put it in skills/foo to prove precedence.
  const pluginInsideSkills = join(workspace, ".opencode", "skills", "foo", "node_modules", "pkg", "SKILL.md")
  expect(classifySkillSource(pluginInsideSkills, roots)).toBe("plugin")

  // ~/.cache/opencode path is plugin even under the user home.
  const cacheSkill = join(home, ".cache", "opencode", "skills", "x", "SKILL.md")
  expect(classifySkillSource(cacheSkill, roots)).toBe("plugin")

  expect(classifySkillSource("/builtin/opencode.md", roots)).toBe("builtin")
  expect(classifySkillSource("/pkg/builtin/thing/SKILL.md", roots)).toBe("builtin")
  // builtin wins over a local-looking root only if it actually has a `builtin` segment.
  const builtinInsideRoot = join(workspace, ".opencode", "skills", "builtin", "SKILL.md")
  expect(classifySkillSource(builtinInsideRoot, roots)).toBe("builtin")
})

test("empty, undefined and unknown paths classify as unknown", () => {
  const roots = sourceRootsFor("/workspace/example", "/home/example")
  expect(classifySkillSource(undefined, roots)).toBe("unknown")
  expect(classifySkillSource("", roots)).toBe("unknown")
  expect(classifySkillSource("/somewhere/else/SKILL.md", roots)).toBe("unknown")
  expect(classifySkillSource("/workspace/example/SKILL.md", roots)).toBe("unknown")
  expect(classifySkillSource("/workspace/example/.opencode/skills/SKILL.md", roots)).toBe("unknown")
  expect(isDirectChildOfScopeRoot(undefined, "project", roots)).toBe(false)
  expect(isDirectChildOfScopeRoot("", "project", roots)).toBe(false)
})

test("win32-style paths are classified syntactically without touching the host filesystem", () => {
  const roots: SourceRoots = {
    projectSkillsRoot: "C:\\Work\\.opencode\\skills",
    userSkillsRoot: "C:\\Users\\me\\.config\\opencode\\skills",
  }
  expect(classifySkillSource("C:\\Work\\.opencode\\skills\\foo\\SKILL.md", roots)).toBe("project")
  expect(isDirectChildOfScopeRoot("C:\\Work\\.opencode\\skills\\foo\\SKILL.md", "project", roots)).toBe(true)

  // Separator and case differences (win32 comparison folds case).
  expect(classifySkillSource("c:/work/.opencode/Skills/Foo/SKILL.md", roots)).toBe("project")
  expect(isDirectChildOfScopeRoot("c:/work/.opencode/Skills/Foo/SKILL.md", "project", roots)).toBe(true)
  expect(classifySkillSource("C:\\WORK\\.OPENCODE\\SKILLS\\FOO\\SKILL.md", roots)).toBe("project")

  // Nested subpath stays non-deletable / unknown.
  expect(classifySkillSource("C:\\Work\\.opencode\\skills\\foo\\nested\\SKILL.md", roots)).toBe("unknown")
  expect(isDirectChildOfScopeRoot("C:\\Work\\.opencode\\skills\\foo\\nested\\SKILL.md", "project", roots)).toBe(false)

  // User root, plugin and builtin on win32 syntax.
  expect(classifySkillSource("C:\\Users\\me\\.config\\opencode\\skills\\bar\\SKILL.md", roots)).toBe("user")
  expect(isDirectChildOfScopeRoot("C:\\Users\\me\\.config\\opencode\\skills\\bar\\SKILL.md", "user", roots)).toBe(true)
  expect(classifySkillSource("C:\\Users\\me\\.cache\\opencode\\skills\\x\\SKILL.md", roots)).toBe("plugin")
  expect(classifySkillSource("C:\\Work\\node_modules\\pkg\\skills\\x\\SKILL.md", roots)).toBe("plugin")
  expect(classifySkillSource("C:\\Work\\builtin\\x.md", roots)).toBe("builtin")
  expect(classifySkillSource("D:\\other\\SKILL.md", roots)).toBe("unknown")

  // UNC path syntax.
  const uncRoots: SourceRoots = {
    projectSkillsRoot: "\\\\server\\share\\.opencode\\skills",
    userSkillsRoot: "\\\\server\\share\\.config\\opencode\\skills",
  }
  expect(classifySkillSource("\\\\server\\share\\.opencode\\skills\\foo\\SKILL.md", uncRoots)).toBe("project")
})

test("sourceShortLabel always returns 4 characters and sourceFullLabel returns full names", () => {
  const kinds: SkillSourceKind[] = ["project", "user", "plugin", "builtin", "unknown"]
  const expectedShort: Record<SkillSourceKind, string> = {
    project: "proj",
    user: "user",
    plugin: "plug",
    builtin: "core",
    unknown: "ext ",
  }
  const expectedFull: Record<SkillSourceKind, string> = {
    project: "project",
    user: "user",
    plugin: "plugin",
    builtin: "builtin",
    unknown: "external",
  }
  for (const kind of kinds) {
    const short = sourceShortLabel(kind)
    expect(short.length).toBe(4)
    expect(short).toBe(expectedShort[kind])
    expect(sourceFullLabel(kind)).toBe(expectedFull[kind])
  }
  expect(sourceShortLabel("unknown").trim()).toBe("ext")
})
