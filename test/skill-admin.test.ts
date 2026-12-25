import { afterAll, expect, test } from "bun:test"
import {
  chmodSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, dirname, join } from "node:path"
import {
  SKILL_IMPORT_LIMITS,
  importSkillFromDirectory,
  isSamePath,
  isStrictlyInside,
  resolveSkillRoots,
  trashLocalSkill,
  validateSkillDirName,
} from "../src/skill-admin"

const createdRoots: string[] = []

function tempDir(label: string): string {
  const dir = mkdtempSync(join(tmpdir(), `skill-admin-${label}-`))
  createdRoots.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of createdRoots) {
    try {
      rmSync(dir, { recursive: true, force: true })
    } catch {
      // restore permissions for any read-only test fixture before cleanup
      continue
    }
  }
})

function writeFileAt(root: string, relPath: string, content: string | Buffer = ""): string {
  const target = join(root, relPath)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, content)
  return target
}

function makeSourceDir(name: string, files: Record<string, string | Buffer> = { "SKILL.md": `# ${name}\n` }): string {
  const parent = tempDir("src")
  const dir = join(parent, name)
  mkdirSync(dir, { recursive: true })
  for (const [relPath, content] of Object.entries(files)) {
    writeFileAt(dir, relPath, content)
  }
  return dir
}

function projectPaths(workspace: string) {
  const wsReal = realpathSync.native(workspace)
  const base = join(wsReal, ".opencode")
  return {
    wsReal,
    base,
    skills: join(base, "skills"),
    staging: join(base, ".skill-staging"),
    trash: join(base, ".skill-trash"),
  }
}

function userPaths(home: string) {
  const homeReal = realpathSync.native(home)
  const base = join(homeReal, ".config", "opencode")
  return {
    homeReal,
    base,
    skills: join(base, "skills"),
    staging: join(base, ".skill-staging"),
    trash: join(base, ".skill-trash"),
  }
}

function makeEnv() {
  const workspace = tempDir("ws")
  const home = tempDir("home")
  return { workspace, home }
}

async function expectRejectedImport(
  source: string,
  workspace: string,
  home: string,
  scope: "project" | "user" = "project",
): Promise<string> {
  const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope })
  expect(res.ok).toBe(false)
  if (res.ok) throw new Error("expected import rejection")
  const paths = scope === "project" ? projectPaths(workspace) : userPaths(home)
  const name = basename(realpathSync.native(source))
  expect(existsSync(join(paths.skills, name))).toBe(false)
  expect(existsSync(paths.staging)).toBe(true)
  expect(readdirSync(paths.staging)).toEqual([])
  return res.error
}

test("1. normal project import copies nested files and leaves no staging residue", async () => {
  const { workspace, home } = makeEnv()
  const binary = Buffer.from([0, 1, 2, 255, 10, 13])
  const source = makeSourceDir("imported-skill", {
    "SKILL.md": "# Imported\n",
    "reference/guide.md": "guide",
    "assets/nested/data.bin": binary,
  })
  const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
  const paths = projectPaths(workspace)
  expect(res.ok).toBe(true)
  if (!res.ok) throw new Error(res.error)
  expect(res.name).toBe("imported-skill")
  expect(res.targetDir).toBe(join(paths.skills, "imported-skill"))
  expect(res.skillMdPath).toBe(join(paths.skills, "imported-skill", "SKILL.md"))
  expect(res.warning).toBeUndefined()
  expect(readFileSync(join(paths.skills, "imported-skill", "SKILL.md"), "utf8")).toBe("# Imported\n")
  expect(readFileSync(join(paths.skills, "imported-skill", "reference/guide.md"), "utf8")).toBe("guide")
  expect(Buffer.compare(readFileSync(join(paths.skills, "imported-skill", "assets/nested/data.bin")), binary)).toBe(0)
  expect(existsSync(paths.staging)).toBe(true)
  expect(readdirSync(paths.staging)).toEqual([])
  expect(isStrictlyInside(paths.staging, paths.skills)).toBe(false)
  expect(isStrictlyInside(paths.trash, paths.skills)).toBe(false)
  expect(isStrictlyInside(paths.skills, paths.wsReal)).toBe(true)
})

test("2. normal user import lands in <home>/.config/opencode/skills/<name>", async () => {
  const { workspace, home } = makeEnv()
  const source = makeSourceDir("user-skill", {
    "SKILL.md": "# User skill\n",
    "reference/a.md": "user-ref",
  })
  const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "user" })
  const paths = userPaths(home)
  expect(res.ok).toBe(true)
  if (!res.ok) throw new Error(res.error)
  expect(res.name).toBe("user-skill")
  expect(res.targetDir).toBe(join(paths.skills, "user-skill"))
  expect(res.skillMdPath).toBe(join(paths.skills, "user-skill", "SKILL.md"))
  expect(readFileSync(join(paths.skills, "user-skill", "SKILL.md"), "utf8")).toBe("# User skill\n")
  expect(readFileSync(join(paths.skills, "user-skill", "reference/a.md"), "utf8")).toBe("user-ref")
  expect(readdirSync(paths.staging)).toEqual([])
  expect(isStrictlyInside(paths.skills, paths.homeReal)).toBe(true)
})

test("3. sources containing symlinks (file, directory, SKILL.md, dangling) are rejected and staging is clean", async () => {
  const external = tempDir("external")
  const externalFile = writeFileAt(external, "payload.txt", "external-data")
  const externalDir = join(external, "folder")
  mkdirSync(externalDir, { recursive: true })
  const externalEntriesBefore = readdirSync(external).sort()

  const cases: Array<{ label: string; build: (source: string) => void; pattern: RegExp }> = [
    {
      label: "file-symlink",
      build: (source) => {
        writeFileAt(source, "SKILL.md", "# symlink file\n")
        symlinkSync(externalFile, join(source, "link.txt"), "file")
      },
      pattern: /symbolic link/i,
    },
    {
      label: "dir-symlink",
      build: (source) => {
        writeFileAt(source, "SKILL.md", "# symlink dir\n")
        symlinkSync(externalDir, join(source, "linkdir"), "dir")
      },
      pattern: /symbolic link/i,
    },
    {
      label: "skill-md-symlink",
      build: (source) => {
        symlinkSync(externalFile, join(source, "SKILL.md"), "file")
      },
      pattern: /symbolic link/i,
    },
    {
      label: "dangling-symlink",
      build: (source) => {
        writeFileAt(source, "SKILL.md", "# dangling\n")
        symlinkSync(join(external, "does-not-exist"), join(source, "dangling.txt"), "file")
      },
      pattern: /symbolic link/i,
    },
  ]

  for (const testCase of cases) {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir(testCase.label, {})
    testCase.build(source)
    const error = await expectRejectedImport(source, workspace, home)
    expect(error).toMatch(testCase.pattern)
    expect(existsSync(join(projectPaths(workspace).skills, testCase.label))).toBe(false)
  }

  expect(readFileSync(externalFile, "utf8")).toBe("external-data")
  expect(readdirSync(external).sort()).toEqual(externalEntriesBefore)
})

test("4. sources missing SKILL.md or with SKILL.md as a directory are rejected", async () => {
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("missing-skill-md", { "README.md": "no skill here" })
    const error = await expectRejectedImport(source, workspace, home)
    expect(error).toMatch(/SKILL\.md/)
  }
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("directory-skill-md", { "SKILL.md/inside.txt": "not a file" })
    const error = await expectRejectedImport(source, workspace, home)
    expect(error).toMatch(/SKILL\.md/)
  }
})

test("5. malformed source paths are rejected before touching the filesystem", async () => {
  const { workspace, home } = makeEnv()
  const cases = [
    "",
    "   ",
    "relative/path",
    "./local-skill",
    "../escape",
    "\u0000",
    "/tmp/bad\u0000path",
    "a".repeat(1025),
    `/${"a".repeat(1025)}`,
    "~other/x",
    "~root/x",
  ]
  for (const sourceDir of cases) {
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error.length).toBeGreaterThan(0)
  }
  expect(existsSync(join(workspace, ".opencode"))).toBe(false)
  expect(existsSync(join(home, ".config"))).toBe(false)
  expect(readdirSync(workspace)).toEqual([])
  expect(readdirSync(home)).toEqual([])
})

test("6. invalid skill directory names are rejected (validation and import integration)", async () => {
  const invalidNames = [
    "a..b",
    "trail.",
    "bad name",
    "a/b",
    "CON",
    "CON.txt",
    "NUL.md",
    "com1",
    "lpt9.txt",
    "a".repeat(65),
    "",
    "..",
    ".hidden",
    "-leading",
  ]
  for (const name of invalidNames) {
    expect(validateSkillDirName(name), `validateSkillDirName(${JSON.stringify(name)})`).not.toBeNull()
  }
  expect(validateSkillDirName("good-skill_1.0")).toBeNull()
  expect(validateSkillDirName("A")).toBeNull()
  expect(validateSkillDirName("a".repeat(64))).toBeNull()

  const filesystemNames = ["a..b", "trail.", "bad name", "CON", "CON.txt", "NUL.md", "com1", "lpt9.txt", "a".repeat(65)]
  for (const name of filesystemNames) {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir(name)
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok, `import of ${JSON.stringify(name)} must be rejected`).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/Invalid skill directory name/i)
    expect(existsSync(join(workspace, ".opencode"))).toBe(false)
    expect(existsSync(join(home, ".config"))).toBe(false)
  }
})

test("7. trashLocalSkill rejects destructive or malformed dirName values", async () => {
  const { workspace, home } = makeEnv()
  const dirNames = ["..", "../x", "/etc", "a/b", "", "CON", "bad name", "trail."]
  for (const dirName of dirNames) {
    const res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName })
    expect(res.ok, `trash(${JSON.stringify(dirName)}) must be rejected`).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/Invalid skill directory name/i)
  }
  expect(existsSync(join(workspace, ".opencode"))).toBe(false)
  expect(existsSync(join(home, ".config"))).toBe(false)
})

test("8. import limits reject oversized files, totals, file counts and depth with clean staging", async () => {
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("too-big-file", { "SKILL.md": "# big\n" })
    const huge = writeFileAt(source, "huge.bin", "")
    truncateSync(huge, SKILL_IMPORT_LIMITS.maxFileBytes + 1)
    const error = await expectRejectedImport(source, workspace, home)
    expect(error).toMatch(/file size/i)
  }
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("too-big-total", { "SKILL.md": "# total\n" })
    const first = writeFileAt(source, "a.bin", "")
    const second = writeFileAt(source, "b.bin", "")
    truncateSync(first, 3 * 1024 * 1024)
    truncateSync(second, 3 * 1024 * 1024)
    const error = await expectRejectedImport(source, workspace, home)
    expect(error).toMatch(/total size/i)
  }
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("too-many-files", { "SKILL.md": "# many\n" })
    for (let index = 0; index < 500; index += 1) {
      writeFileAt(source, `file-${String(index).padStart(3, "0")}.txt`, "x")
    }
    const error = await expectRejectedImport(source, workspace, home)
    expect(error).toMatch(/file count/i)
  }
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("too-deep", { "SKILL.md": "# deep\n" })
    let current = source
    for (let depth = 1; depth <= SKILL_IMPORT_LIMITS.maxDepth + 1; depth += 1) {
      current = join(current, `level-${depth}`)
      mkdirSync(current)
    }
    writeFileAt(current, "leaf.txt", "leaf")
    const error = await expectRejectedImport(source, workspace, home)
    expect(error).toMatch(/directory depth/i)
  }
})

test("9. import never overwrites existing directories, files or dangling symlinks", async () => {
  {
    // non-empty directory
    const { workspace, home } = makeEnv()
    const paths = projectPaths(workspace)
    const target = join(paths.skills, "existing")
    writeFileAt(target, "SKILL.md", "# Original\n")
    writeFileAt(target, "keep.txt", "keep")
    const source = makeSourceDir("existing", { "SKILL.md": "# New\n", "extra.txt": "new" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/already exists/i)
    expect(readFileSync(join(target, "SKILL.md"), "utf8")).toBe("# Original\n")
    expect(readFileSync(join(target, "keep.txt"), "utf8")).toBe("keep")
    expect(existsSync(join(target, "extra.txt"))).toBe(false)
    expect(readdirSync(paths.staging)).toEqual([])
  }
  {
    // empty directory
    const { workspace, home } = makeEnv()
    const paths = projectPaths(workspace)
    const target = join(paths.skills, "existing")
    mkdirSync(target, { recursive: true })
    const source = makeSourceDir("existing", { "SKILL.md": "# New\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/already exists/i)
    expect(lstatSync(target).isDirectory()).toBe(true)
    expect(readdirSync(target)).toEqual([])
    expect(readdirSync(paths.staging)).toEqual([])
  }
  {
    // regular file
    const { workspace, home } = makeEnv()
    const paths = projectPaths(workspace)
    const target = join(paths.skills, "existing")
    mkdirSync(paths.skills, { recursive: true })
    writeFileSync(target, "original-file")
    const source = makeSourceDir("existing", { "SKILL.md": "# New\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/already exists/i)
    expect(lstatSync(target).isFile()).toBe(true)
    expect(readFileSync(target, "utf8")).toBe("original-file")
    expect(readdirSync(paths.staging)).toEqual([])
  }
  {
    // dangling symlink
    const { workspace, home } = makeEnv()
    const paths = projectPaths(workspace)
    const target = join(paths.skills, "existing")
    mkdirSync(paths.skills, { recursive: true })
    const missingTarget = join(tempDir("missing"), "not-created")
    symlinkSync(missingTarget, target, "dir")
    const source = makeSourceDir("existing", { "SKILL.md": "# New\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/already exists/i)
    expect(lstatSync(target).isSymbolicLink()).toBe(true)
    expect(existsSync(missingTarget)).toBe(false)
    expect(readdirSync(paths.staging)).toEqual([])
  }
})

test("10. trashing a project skill moves it into <ws>/.opencode/.skill-trash (outside skills/)", async () => {
  const { workspace, home } = makeEnv()
  const paths = projectPaths(workspace)
  const skillDir = join(paths.skills, "proj-skill")
  writeFileAt(skillDir, "SKILL.md", "# Project skill\n")
  writeFileAt(skillDir, "notes/extra.txt", "extra")
  const res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "proj-skill" })
  expect(res.ok).toBe(true)
  if (!res.ok) throw new Error(res.error)
  expect(res.name).toBe("proj-skill")
  expect(res.targetDir).toBe(skillDir)
  expect(res.skillMdPath).toBe(join(skillDir, "SKILL.md"))
  expect(res.trashPath).toBeDefined()
  const trashPath = res.trashPath!
  expect(dirname(trashPath)).toBe(paths.trash)
  expect(basename(trashPath)).toMatch(/^\d{8}-\d{6}-proj-skill$/)
  expect(existsSync(skillDir)).toBe(false)
  expect(readFileSync(join(trashPath, "SKILL.md"), "utf8")).toBe("# Project skill\n")
  expect(readFileSync(join(trashPath, "notes/extra.txt"), "utf8")).toBe("extra")
  expect(isStrictlyInside(trashPath, paths.skills)).toBe(false)
  expect(isSamePath(trashPath, paths.skills)).toBe(false)
  expect(isStrictlyInside(trashPath, paths.base)).toBe(true)
  expect(res.message).toContain(trashPath)
})

test("11. trashing a user skill moves it into <home>/.config/opencode/.skill-trash", async () => {
  const { workspace, home } = makeEnv()
  const paths = userPaths(home)
  const skillDir = join(paths.skills, "user-skill")
  writeFileAt(skillDir, "SKILL.md", "# User skill\n")
  writeFileAt(skillDir, "reference/a.txt", "user-extra")
  const res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "user", dirName: "user-skill" })
  expect(res.ok).toBe(true)
  if (!res.ok) throw new Error(res.error)
  expect(res.name).toBe("user-skill")
  const trashPath = res.trashPath!
  expect(dirname(trashPath)).toBe(paths.trash)
  expect(basename(trashPath)).toMatch(/^\d{8}-\d{6}-user-skill$/)
  expect(existsSync(skillDir)).toBe(false)
  expect(readFileSync(join(trashPath, "SKILL.md"), "utf8")).toBe("# User skill\n")
  expect(readFileSync(join(trashPath, "reference/a.txt"), "utf8")).toBe("user-extra")
  expect(isStrictlyInside(trashPath, paths.skills)).toBe(false)
  expect(isStrictlyInside(trashPath, paths.base)).toBe(true)
})

test("12. trashLocalSkill rejects external symlinks, missing/symlinked SKILL.md, plain files and missing names", async () => {
  const { workspace, home } = makeEnv()
  const paths = projectPaths(workspace)
  mkdirSync(paths.skills, { recursive: true })

  // external symlink directory must not be touched
  const external = tempDir("external")
  writeFileAt(external, "SKILL.md", "# External\n")
  const externalEntriesBefore = readdirSync(external).sort()
  const linkedSkill = join(paths.skills, "linked-skill")
  symlinkSync(external, linkedSkill, "dir")
  let res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "linked-skill" })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/symbolic link/i)
  expect(readFileSync(join(external, "SKILL.md"), "utf8")).toBe("# External\n")
  expect(readdirSync(external).sort()).toEqual(externalEntriesBefore)
  expect(lstatSync(linkedSkill).isSymbolicLink()).toBe(true)

  // missing SKILL.md
  const noMd = join(paths.skills, "no-skill-md")
  writeFileAt(noMd, "readme.txt", "x")
  res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "no-skill-md" })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/SKILL\.md/)
  expect(readFileSync(join(noMd, "readme.txt"), "utf8")).toBe("x")

  // SKILL.md is a symlink
  const symMd = join(paths.skills, "symlink-md")
  mkdirSync(symMd, { recursive: true })
  symlinkSync(join(external, "SKILL.md"), join(symMd, "SKILL.md"), "file")
  res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "symlink-md" })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/symbolic link/i)
  expect(lstatSync(join(symMd, "SKILL.md")).isSymbolicLink()).toBe(true)

  // SKILL.md is a directory
  const dirMd = join(paths.skills, "dir-md")
  mkdirSync(join(dirMd, "SKILL.md"), { recursive: true })
  res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "dir-md" })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/regular file/i)
  expect(lstatSync(join(dirMd, "SKILL.md")).isDirectory()).toBe(true)

  // plain file target
  const plain = join(paths.skills, "plain.txt")
  writeFileSync(plain, "plain-content")
  res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "plain.txt" })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/Not a directory/i)
  expect(readFileSync(plain, "utf8")).toBe("plain-content")

  // missing dirName
  res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "missing-skill" })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/not found/i)

  expect(existsSync(paths.trash)).toBe(true)
  expect(readdirSync(paths.trash)).toEqual([])
})

test("13. trash name conflicts get -1 suffix and both copies keep their own content", async () => {
  const { workspace, home } = makeEnv()
  const paths = projectPaths(workspace)
  const fixedDate = new Date(2026, 11, 25, 13, 5, 9)
  const deps = { homeDir: home, now: () => fixedDate }

  writeFileAt(join(paths.skills, "dup"), "SKILL.md", "# First copy\n")
  const first = await trashLocalSkill({ workspaceDirectory: workspace, scope: "project", dirName: "dup", deps })
  expect(first.ok).toBe(true)
  if (!first.ok) throw new Error(first.error)

  writeFileAt(join(paths.skills, "dup"), "SKILL.md", "# Second copy\n")
  const second = await trashLocalSkill({ workspaceDirectory: workspace, scope: "project", dirName: "dup", deps })
  expect(second.ok).toBe(true)
  if (!second.ok) throw new Error(second.error)

  expect(basename(first.trashPath!)).toBe("20261225-130509-dup")
  expect(basename(second.trashPath!)).toBe("20261225-130509-dup-1")
  expect(readFileSync(join(first.trashPath!, "SKILL.md"), "utf8")).toBe("# First copy\n")
  expect(readFileSync(join(second.trashPath!, "SKILL.md"), "utf8")).toBe("# Second copy\n")
  expect(existsSync(join(paths.skills, "dup"))).toBe(false)
})

test("14. concurrent same-name imports let exactly one succeed and leave no staging residue", async () => {
  const { workspace, home } = makeEnv()
  const paths = projectPaths(workspace)
  const source = makeSourceDir("concurrent-skill", { "SKILL.md": "# Concurrent\n", "a.txt": "a" })
  const results = await Promise.all([
    importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" }),
    importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" }),
  ])
  const successes = results.filter((result) => result.ok)
  const failures = results.filter((result) => !result.ok)
  expect(successes.length).toBe(1)
  expect(failures.length).toBe(1)
  if (!failures[0].ok) expect(failures[0].error).toMatch(/already exists/i)
  expect(readFileSync(join(paths.skills, "concurrent-skill", "SKILL.md"), "utf8")).toBe("# Concurrent\n")
  expect(readFileSync(join(paths.skills, "concurrent-skill", "a.txt"), "utf8")).toBe("a")
  expect(readdirSync(paths.staging)).toEqual([])
})

test("15. permission failures return friendly { ok:false } results without throwing", async () => {
  if (typeof process.getuid === "function" && process.getuid() === 0) return
  // Windows directory permission bits do not block writes (especially for administrators);
  // POSIX continues to exercise the real chmod failure path.
  if (process.platform === "win32") return

  {
    const { workspace, home } = makeEnv()
    const paths = projectPaths(workspace)
    mkdirSync(paths.skills, { recursive: true })
    const source = makeSourceDir("locked-skill", { "SKILL.md": "# Locked\n" })
    chmodSync(paths.base, 0o555)
    let res: Awaited<ReturnType<typeof importSkillFromDirectory>> | undefined
    try {
      res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    } finally {
      chmodSync(paths.base, 0o755)
    }
    expect(res).toBeDefined()
    expect(res!.ok).toBe(false)
    if (res && !res.ok) expect(res.error.length).toBeGreaterThan(0)
    expect(existsSync(join(paths.skills, "locked-skill"))).toBe(false)
  }

  {
    const { workspace, home } = makeEnv()
    const paths = projectPaths(workspace)
    writeFileAt(join(paths.skills, "stuck-skill"), "SKILL.md", "# Stuck\n")
    mkdirSync(paths.trash, { recursive: true })
    chmodSync(paths.trash, 0o555)
    let res: Awaited<ReturnType<typeof trashLocalSkill>> | undefined
    try {
      res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "stuck-skill" })
    } finally {
      chmodSync(paths.trash, 0o755)
    }
    expect(res).toBeDefined()
    expect(res!.ok).toBe(false)
    if (res && !res.ok) expect(res.error).toMatch(/EACCES|permission/i)
    expect(readFileSync(join(paths.skills, "stuck-skill", "SKILL.md"), "utf8")).toBe("# Stuck\n")
  }
})

test("16. root symlink escapes are rejected while an in-home .config symlink is allowed", async () => {
  const externalSentinel = "sentinel"
  function makeExternal(label: string) {
    const dir = tempDir(`external-${label}`)
    writeFileAt(dir, "sentinel.txt", externalSentinel)
    return { dir, before: readdirSync(dir).sort() }
  }
  function expectExternalUntouched(external: { dir: string; before: string[] }) {
    expect(readFileSync(join(external.dir, "sentinel.txt"), "utf8")).toBe(externalSentinel)
    expect(readdirSync(external.dir).sort()).toEqual(external.before)
  }

  // project .opencode symlink -> outside workspace
  {
    const { workspace, home } = makeEnv()
    const external = makeExternal("opencode")
    symlinkSync(external.dir, join(workspace, ".opencode"), "dir")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/symlink/i)
    const source = makeSourceDir("escape-skill", { "SKILL.md": "# x\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/symlink/i)
    expectExternalUntouched(external)
  }

  // project .opencode/skills symlink -> outside
  {
    const { workspace, home } = makeEnv()
    mkdirSync(join(workspace, ".opencode"), { recursive: true })
    const external = makeExternal("project-skills")
    symlinkSync(external.dir, join(workspace, ".opencode", "skills"), "dir")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/symlink/i)
    const source = makeSourceDir("escape-skills", { "SKILL.md": "# x\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/symlink/i)
    expectExternalUntouched(external)
  }

  // project .opencode/.skill-staging symlink -> outside
  {
    const { workspace, home } = makeEnv()
    mkdirSync(join(workspace, ".opencode", "skills"), { recursive: true })
    const external = makeExternal("project-staging")
    symlinkSync(external.dir, join(workspace, ".opencode", ".skill-staging"), "dir")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/symlink/i)
    const source = makeSourceDir("escape-staging", { "SKILL.md": "# x\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/symlink/i)
    expectExternalUntouched(external)
    expect(existsSync(join(projectPaths(workspace).skills, "escape-staging"))).toBe(false)
  }

  // project .opencode/.skill-trash symlink -> outside
  {
    const { workspace, home } = makeEnv()
    writeFileAt(join(workspace, ".opencode", "skills", "keep-skill"), "SKILL.md", "# Keep\n")
    const external = makeExternal("project-trash")
    symlinkSync(external.dir, join(workspace, ".opencode", ".skill-trash"), "dir")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/symlink/i)
    const res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "keep-skill" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/symlink/i)
    expect(readFileSync(join(workspace, ".opencode", "skills", "keep-skill", "SKILL.md"), "utf8")).toBe("# Keep\n")
    expectExternalUntouched(external)
  }

  // user .skill-trash symlink -> outside home
  {
    const { workspace, home } = makeEnv()
    const userPathsReal = userPaths(home)
    writeFileAt(join(userPathsReal.skills, "keep-user-skill"), "SKILL.md", "# Keep user\n")
    const external = makeExternal("user-trash")
    symlinkSync(external.dir, join(userPathsReal.base, ".skill-trash"), "dir")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/symlink/i)
    const res = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "user", dirName: "keep-user-skill" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/symlink/i)
    expect(readFileSync(join(userPathsReal.skills, "keep-user-skill", "SKILL.md"), "utf8")).toBe("# Keep user\n")
    expectExternalUntouched(external)
  }

  // user .config symlink inside home is allowed and imports still work
  {
    const { workspace, home } = makeEnv()
    const homeReal = realpathSync.native(home)
    const dotfilesConfig = join(homeReal, "dotfiles", "config")
    mkdirSync(join(dotfilesConfig, "opencode", "skills"), { recursive: true })
    mkdirSync(join(dotfilesConfig, "opencode", ".skill-staging"), { recursive: true })
    mkdirSync(join(dotfilesConfig, "opencode", ".skill-trash"), { recursive: true })
    symlinkSync(join("dotfiles", "config"), join(homeReal, ".config"), "dir")
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })
    const configBase = join(homeReal, "dotfiles", "config", "opencode")
    expect(roots.projectSkillsRoot).toBeNull()
    expect(roots.projectStagingRoot).toBeNull()
    expect(roots.projectTrashRoot).toBeNull()
    expect(roots.userConfigRoot).toBe(join(configBase))
    expect(roots.userSkillsRoot).toBe(join(configBase, "skills"))
    expect(roots.userStagingRoot).toBe(join(configBase, ".skill-staging"))
    expect(roots.userTrashRoot).toBe(join(configBase, ".skill-trash"))
    expect(isStrictlyInside(roots.userConfigRoot!, homeReal)).toBe(true)
    const source = makeSourceDir("through-symlink", { "SKILL.md": "# Sym\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "user" })
    expect(res.ok).toBe(true)
    if (!res.ok) throw new Error(res.error)
    expect(res.targetDir).toBe(join(configBase, "skills", "through-symlink"))
    expect(readFileSync(join(configBase, "skills", "through-symlink", "SKILL.md"), "utf8")).toBe("# Sym\n")
    expect(readdirSync(join(configBase, ".skill-staging"))).toEqual([])
  }

  // user .config symlink pointing outside home is rejected
  {
    const { workspace, home } = makeEnv()
    const external = makeExternal("config-outside")
    symlinkSync(external.dir, join(home, ".config"), "dir")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/outside parent/i)
    const source = makeSourceDir("external-config-src", { "SKILL.md": "# x\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "user" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/outside parent/i)
    expectExternalUntouched(external)
  }

  // user .config symlink pointing at a regular file is rejected by stat directory check
  {
    const { workspace, home } = makeEnv()
    const fileTarget = writeFileAt(tempDir("not-a-dir"), "plain.txt", "file-content")
    symlinkSync(fileTarget, join(home, ".config"), "file")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/Not a directory/i)
    const source = makeSourceDir("config-file-src", { "SKILL.md": "# x\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "user" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/Not a directory/i)
    expect(readFileSync(fileTarget, "utf8")).toBe("file-content")
  }

  // user .config/opencode symlink -> outside is rejected (layer-level forbidSymlink)
  {
    const { workspace, home } = makeEnv()
    const homeReal = realpathSync.native(home)
    mkdirSync(join(homeReal, ".config"), { recursive: true })
    const external = makeExternal("user-opencode")
    symlinkSync(external.dir, join(homeReal, ".config", "opencode"), "dir")
    await expect(resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })).rejects.toThrow(/symlink/i)
    const source = makeSourceDir("user-opencode-src", { "SKILL.md": "# x\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "user" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/symlink/i)
    expectExternalUntouched(external)
  }
})

test("17. copyFile EEXIST is converted to a friendly error and staging is cleaned", async () => {
  const { workspace, home } = makeEnv()
  const paths = projectPaths(workspace)
  const source = makeSourceDir("eexist-skill", { "SKILL.md": "# EEXIST\n", "a.txt": "a" })
  const calls: Array<{ src: string; dest: string; mode: number | undefined }> = []
  const res = await importSkillFromDirectory({
    workspaceDirectory: workspace,
    sourceDir: source,
    scope: "project",
    deps: {
      homeDir: home,
      fs: {
        copyFile: async (src, dest, mode) => {
          calls.push({ src, dest, mode })
          throw Object.assign(new Error("simulated existing file"), { code: "EEXIST" })
        },
      },
    },
  })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/EEXIST|already exists|overwrite/i)
  expect(calls.length).toBeGreaterThan(0)
  expect(calls[0]!.mode).toBe(constants.COPYFILE_EXCL)
  expect(isStrictlyInside(calls[0]!.dest, paths.staging)).toBe(true)
  expect(existsSync(join(paths.skills, "eexist-skill"))).toBe(false)
  expect(readdirSync(paths.staging)).toEqual([])
})

test("18. rename EXDEV is reported without copy+rm fallback, source stays intact and staging is cleaned", async () => {
  const { workspace, home } = makeEnv()
  const paths = projectPaths(workspace)
  const source = makeSourceDir("exdev-skill", { "SKILL.md": "# EXDEV\n", "a.txt": "a" })
  const renameCalls: Array<[string, string]> = []
  const res = await importSkillFromDirectory({
    workspaceDirectory: workspace,
    sourceDir: source,
    scope: "project",
    deps: {
      homeDir: home,
      fs: {
        rename: async (oldPath, newPath) => {
          renameCalls.push([oldPath, newPath])
          throw Object.assign(new Error("simulated cross-device"), { code: "EXDEV" })
        },
      },
    },
  })
  expect(res.ok).toBe(false)
  if (!res.ok) expect(res.error).toMatch(/EXDEV|across filesystems/i)
  expect(renameCalls.length).toBe(1)
  expect(existsSync(join(paths.skills, "exdev-skill"))).toBe(false)
  expect(readdirSync(paths.staging)).toEqual([])
  expect(readFileSync(join(source, "SKILL.md"), "utf8")).toBe("# EXDEV\n")
  expect(readFileSync(join(source, "a.txt"), "utf8")).toBe("a")
  expect(readdirSync(source).sort()).toEqual(["a.txt", "SKILL.md"].sort())
})

test("19. resolveSkillRoots(create:false) short-circuits project and user sides independently", async () => {
  const allNull = (roots: Awaited<ReturnType<typeof resolveSkillRoots>>) => {
    expect(roots.projectSkillsRoot).toBeNull()
    expect(roots.projectStagingRoot).toBeNull()
    expect(roots.projectTrashRoot).toBeNull()
    expect(roots.userConfigRoot).toBeNull()
    expect(roots.userSkillsRoot).toBeNull()
    expect(roots.userStagingRoot).toBeNull()
    expect(roots.userTrashRoot).toBeNull()
  }

  // A. empty workspace + empty home: all null, nothing created
  {
    const { workspace, home } = makeEnv()
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })
    expect(roots.workspaceReal).toBe(realpathSync.native(workspace))
    expect(roots.homeReal).toBe(realpathSync.native(home))
    allNull(roots)
    expect(existsSync(join(workspace, ".opencode"))).toBe(false)
    expect(existsSync(join(home, ".config"))).toBe(false)
    expect(readdirSync(workspace)).toEqual([])
    expect(readdirSync(home)).toEqual([])
  }
  // A2. deps.homeDir injection is respected and still creates nothing
  {
    const workspace = tempDir("ws")
    const home = tempDir("home")
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, deps: { homeDir: home }, create: false })
    expect(roots.homeReal).toBe(realpathSync.native(home))
    allNull(roots)
    expect(readdirSync(workspace)).toEqual([])
    expect(readdirSync(home)).toEqual([])
  }

  // B. only project tree (partial then complete): user side stays null
  {
    const { workspace, home } = makeEnv()
    const paths = projectPaths(workspace)
    mkdirSync(paths.skills, { recursive: true })
    const partial = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })
    expect(partial.projectSkillsRoot).toBe(paths.skills)
    expect(partial.projectStagingRoot).toBeNull()
    expect(partial.projectTrashRoot).toBeNull()
    expect(partial.userConfigRoot).toBeNull()
    expect(partial.userSkillsRoot).toBeNull()
    expect(partial.userStagingRoot).toBeNull()
    expect(partial.userTrashRoot).toBeNull()
    expect(readdirSync(paths.base)).toEqual(["skills"])

    mkdirSync(paths.staging, { recursive: true })
    mkdirSync(paths.trash, { recursive: true })
    const complete = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })
    expect(complete.projectSkillsRoot).toBe(paths.skills)
    expect(complete.projectStagingRoot).toBe(paths.staging)
    expect(complete.projectTrashRoot).toBe(paths.trash)
    expect(complete.userConfigRoot).toBeNull()
    expect(complete.userSkillsRoot).toBeNull()
    expect(complete.userStagingRoot).toBeNull()
    expect(complete.userTrashRoot).toBeNull()
  }

  // C. only <home>/.config (missing opencode): userConfigRoot and all user roots null; project unaffected
  {
    const { workspace, home } = makeEnv()
    mkdirSync(join(home, ".config"), { recursive: true })
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })
    allNull(roots)
    expect(readdirSync(join(home, ".config"))).toEqual([])

    const second = makeEnv()
    const paths = projectPaths(second.workspace)
    mkdirSync(paths.skills, { recursive: true })
    mkdirSync(paths.staging, { recursive: true })
    mkdirSync(paths.trash, { recursive: true })
    mkdirSync(join(second.home, ".config"), { recursive: true })
    const unaffected = await resolveSkillRoots({ workspaceDirectory: second.workspace, homeDir: second.home, create: false })
    expect(unaffected.projectSkillsRoot).toBe(paths.skills)
    expect(unaffected.projectStagingRoot).toBe(paths.staging)
    expect(unaffected.projectTrashRoot).toBe(paths.trash)
    expect(unaffected.userConfigRoot).toBeNull()
    expect(unaffected.userSkillsRoot).toBeNull()
    expect(unaffected.userStagingRoot).toBeNull()
    expect(unaffected.userTrashRoot).toBeNull()
  }
  // C2. <home>/.config/opencode exists but no skills/staging/trash: userConfigRoot only
  {
    const { workspace, home } = makeEnv()
    const homeReal = realpathSync.native(home)
    mkdirSync(join(homeReal, ".config", "opencode"), { recursive: true })
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })
    expect(roots.userConfigRoot).toBe(join(homeReal, ".config", "opencode"))
    expect(roots.userSkillsRoot).toBeNull()
    expect(roots.userStagingRoot).toBeNull()
    expect(roots.userTrashRoot).toBeNull()
    expect(roots.projectSkillsRoot).toBeNull()
    expect(roots.projectStagingRoot).toBeNull()
    expect(roots.projectTrashRoot).toBeNull()
  }

  // D. complete user tree with empty project: user roots resolve, project roots stay null
  {
    const { workspace, home } = makeEnv()
    const paths = userPaths(home)
    mkdirSync(paths.skills, { recursive: true })
    mkdirSync(paths.staging, { recursive: true })
    mkdirSync(paths.trash, { recursive: true })
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: false })
    expect(roots.projectSkillsRoot).toBeNull()
    expect(roots.projectStagingRoot).toBeNull()
    expect(roots.projectTrashRoot).toBeNull()
    expect(roots.userConfigRoot).toBe(paths.base)
    expect(roots.userSkillsRoot).toBe(paths.skills)
    expect(roots.userStagingRoot).toBe(paths.staging)
    expect(roots.userTrashRoot).toBe(paths.trash)
  }

  // E. create:true resolves every root as a real, canonical directory
  {
    const { workspace, home } = makeEnv()
    const p = projectPaths(workspace)
    const u = userPaths(home)
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: true })
    expect(roots.workspaceReal).toBe(p.wsReal)
    expect(roots.homeReal).toBe(u.homeReal)
    expect(roots.projectSkillsRoot).toBe(p.skills)
    expect(roots.projectStagingRoot).toBe(p.staging)
    expect(roots.projectTrashRoot).toBe(p.trash)
    expect(roots.userConfigRoot).toBe(u.base)
    expect(roots.userSkillsRoot).toBe(u.skills)
    expect(roots.userStagingRoot).toBe(u.staging)
    expect(roots.userTrashRoot).toBe(u.trash)
    for (const dir of [p.base, p.skills, p.staging, p.trash, u.base, u.skills, u.staging, u.trash]) {
      expect(existsSync(dir)).toBe(true)
      expect(lstatSync(dir).isDirectory()).toBe(true)
      expect(realpathSync.native(dir)).toBe(dir)
    }
  }
  // E2. workspace supplied through a symlink alias resolves to its canonical real path
  {
    const realWorkspace = tempDir("ws-real")
    const aliasParent = tempDir("alias")
    const aliasWorkspace = join(aliasParent, "ws-alias")
    symlinkSync(realWorkspace, aliasWorkspace, "dir")
    const home = tempDir("home")
    const roots = await resolveSkillRoots({ workspaceDirectory: aliasWorkspace, homeDir: home, create: true })
    const realWs = realpathSync.native(realWorkspace)
    expect(roots.workspaceReal).toBe(realWs)
    expect(roots.projectSkillsRoot).toBe(join(realWs, ".opencode", "skills"))
    expect(roots.projectStagingRoot).toBe(join(realWs, ".opencode", ".skill-staging"))
    expect(roots.projectTrashRoot).toBe(join(realWs, ".opencode", ".skill-trash"))
    expect(isSamePath(roots.projectSkillsRoot!, join(realWs, ".opencode", "skills"))).toBe(true)
  }
})

test("20. createScopes limits creation to the selected scope for resolve/import/trash and keeps fail-closed checks", async () => {
  // Direct resolveSkillRoots(create:true, createScopes:["project"]) creates only the project tree.
  {
    const { workspace, home } = makeEnv()
    const p = projectPaths(workspace)
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: true, createScopes: ["project"] })
    expect(roots.projectSkillsRoot).toBe(p.skills)
    expect(roots.projectStagingRoot).toBe(p.staging)
    expect(roots.projectTrashRoot).toBe(p.trash)
    expect(roots.userConfigRoot).toBeNull()
    expect(roots.userSkillsRoot).toBeNull()
    expect(roots.userStagingRoot).toBeNull()
    expect(roots.userTrashRoot).toBeNull()
    expect(existsSync(join(home, ".config"))).toBe(false)
    expect(readdirSync(home)).toEqual([])
  }
  // Direct resolveSkillRoots(create:true, createScopes:["user"]) creates only the user tree.
  {
    const { workspace, home } = makeEnv()
    const u = userPaths(home)
    const roots = await resolveSkillRoots({ workspaceDirectory: workspace, homeDir: home, create: true, createScopes: ["user"] })
    expect(roots.userConfigRoot).toBe(u.base)
    expect(roots.userSkillsRoot).toBe(u.skills)
    expect(roots.userStagingRoot).toBe(u.staging)
    expect(roots.userTrashRoot).toBe(u.trash)
    expect(roots.projectSkillsRoot).toBeNull()
    expect(roots.projectStagingRoot).toBeNull()
    expect(roots.projectTrashRoot).toBeNull()
    expect(existsSync(join(workspace, ".opencode"))).toBe(false)
    expect(readdirSync(workspace)).toEqual([])
  }
  // Project import and trash never create the user side.
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("project-only-skill", { "SKILL.md": "# Project only\n" })
    const imported = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(imported.ok).toBe(true)
    expect(existsSync(join(home, ".config"))).toBe(false)
    expect(readdirSync(home)).toEqual([])
    const trashed = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "project", dirName: "project-only-skill" })
    expect(trashed.ok).toBe(true)
    expect(existsSync(join(home, ".config"))).toBe(false)
    expect(readdirSync(home)).toEqual([])
  }
  // User import and trash never create the project side.
  {
    const { workspace, home } = makeEnv()
    const source = makeSourceDir("user-only-skill", { "SKILL.md": "# User only\n" })
    const imported = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "user" })
    expect(imported.ok).toBe(true)
    expect(existsSync(join(workspace, ".opencode"))).toBe(false)
    expect(readdirSync(workspace)).toEqual([])
    const trashed = await trashLocalSkill({ workspaceDirectory: workspace, homeDir: home, scope: "user", dirName: "user-only-skill" })
    expect(trashed.ok).toBe(true)
    expect(existsSync(join(workspace, ".opencode"))).toBe(false)
    expect(readdirSync(workspace)).toEqual([])
  }
  // A dangerous symlink on the unselected side still fails closed without touching it.
  {
    const { workspace, home } = makeEnv()
    const homeReal = realpathSync.native(home)
    mkdirSync(join(homeReal, ".config"), { recursive: true })
    const external = tempDir("external-other-scope")
    writeFileAt(external, "keep.txt", "keep")
    const entriesBefore = readdirSync(external).sort()
    symlinkSync(external, join(homeReal, ".config", "opencode"), "dir")
    const source = makeSourceDir("fail-closed-other-scope", { "SKILL.md": "# x\n" })
    const res = await importSkillFromDirectory({ workspaceDirectory: workspace, homeDir: home, sourceDir: source, scope: "project" })
    expect(res.ok).toBe(false)
    if (!res.ok) expect(res.error).toMatch(/symlink/i)
    expect(readFileSync(join(external, "keep.txt"), "utf8")).toBe("keep")
    expect(readdirSync(external).sort()).toEqual(entriesBefore)
    expect(lstatSync(join(homeReal, ".config", "opencode")).isSymbolicLink()).toBe(true)
  }
})
