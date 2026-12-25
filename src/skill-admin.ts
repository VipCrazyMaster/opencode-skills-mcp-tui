// Safe whitelist-only skill file operations (import from local directory, move to
// trash). This module intentionally has zero @opencode/* runtime dependencies and
// only uses Node built-ins so it can be unit-tested against temporary directories.
import { randomBytes } from "node:crypto"
import { constants } from "node:fs"
import type { Dirent, Stats } from "node:fs"
import {
  copyFile as nodeCopyFile,
  lstat as nodeLstat,
  mkdir as nodeMkdir,
  readdir as nodeReaddir,
  realpath as nodeRealpath,
  rename as nodeRename,
  rm as nodeRm,
  stat as nodeStat,
} from "node:fs/promises"
import { homedir } from "node:os"
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path"

export type SkillAdminScope = "project" | "user"

export type AdminActionResult =
  | { ok: true; name: string; targetDir: string; skillMdPath: string; trashPath?: string; message: string; warning?: true }
  | { ok: false; error: string }

export const SKILL_IMPORT_LIMITS = {
  maxFiles: 500,
  maxEntries: 1500,
  maxTotalBytes: 5 * 1024 * 1024,
  maxFileBytes: 4 * 1024 * 1024,
  maxDepth: 12,
} as const

const INTERNAL_ROOT_ERROR = "Internal error: skill directory root could not be resolved"
const MAX_TRASH_NAME_ATTEMPTS = 1000
const STAGING_DIR_NAME_PATTERN = /^[0-9a-f]{16}$/

export interface AdminFs {
  lstat(target: string): Promise<Stats>
  stat(target: string): Promise<Stats>
  realpath(target: string): Promise<string>
  mkdir(target: string, options: { mode?: number; recursive?: boolean }): Promise<void>
  readdir(target: string): Promise<Dirent[]>
  copyFile(source: string, destination: string, mode?: number): Promise<void>
  rename(oldPath: string, newPath: string): Promise<void>
  rm(target: string, options: { recursive?: boolean; force?: boolean }): Promise<void>
}

/** Injectable dependencies for tests; never required in production. */
export interface AdminDeps {
  homeDir?: string
  fs?: Partial<AdminFs>
  now?: () => Date
}

export interface ResolvedRoots {
  workspaceReal: string
  homeReal: string
  projectSkillsRoot: string | null
  projectStagingRoot: string | null
  projectTrashRoot: string | null
  userConfigRoot: string | null
  userSkillsRoot: string | null
  userStagingRoot: string | null
  userTrashRoot: string | null
}

export interface ImportSkillOptions {
  workspaceDirectory: string
  sourceDir: string
  scope: SkillAdminScope
  homeDir?: string
  deps?: AdminDeps
}

export interface TrashSkillOptions {
  workspaceDirectory: string
  scope: SkillAdminScope
  dirName: string
  homeDir?: string
  deps?: AdminDeps
}

class AdminError extends Error {}

const defaultFs: AdminFs = {
  lstat: (target) => nodeLstat(target),
  stat: (target) => nodeStat(target),
  realpath: (target) => nodeRealpath(target),
  mkdir: async (target, options) => {
    if (options.recursive) await nodeMkdir(target, { mode: options.mode, recursive: true })
    else await nodeMkdir(target, { mode: options.mode })
  },
  readdir: async (target) => (await nodeReaddir(target, { withFileTypes: true })) as Dirent[],
  copyFile: async (source, destination, mode) => {
    await nodeCopyFile(source, destination, mode)
  },
  rename: async (oldPath, newPath) => {
    await nodeRename(oldPath, newPath)
  },
  rm: async (target, options) => {
    await nodeRm(target, { recursive: options.recursive, force: options.force })
  },
}

function getFs(deps?: AdminDeps): AdminFs {
  const overrides = deps?.fs
  if (!overrides) return defaultFs
  return {
    lstat: overrides.lstat ?? defaultFs.lstat,
    stat: overrides.stat ?? defaultFs.stat,
    realpath: overrides.realpath ?? defaultFs.realpath,
    mkdir: overrides.mkdir ?? defaultFs.mkdir,
    readdir: overrides.readdir ?? defaultFs.readdir,
    copyFile: overrides.copyFile ?? defaultFs.copyFile,
    rename: overrides.rename ?? defaultFs.rename,
    rm: overrides.rm ?? defaultFs.rm,
  }
}

function errorCode(error: unknown): string | undefined {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code
    return typeof code === "string" ? code : undefined
  }
  return undefined
}

function toFriendlyError(error: unknown): string {
  if (error instanceof AdminError) return error.message
  if (error instanceof Error) {
    const code = errorCode(error)
    if (code && !error.message.includes(code)) return `${error.message} (${code})`
    return error.message
  }
  return String(error)
}

function fail(error: string): AdminActionResult {
  return { ok: false, error }
}

function resolveHomeInput(homeDir: string | undefined, deps?: AdminDeps): string {
  return homeDir ?? deps?.homeDir ?? homedir()
}

function normCase(value: string): string {
  return process.platform === "win32" ? value.toLowerCase() : value
}

/** Exported for tests: compares resolved paths with win32 case folding. */
export function isSamePath(a: string, b: string): boolean {
  return normCase(resolve(a)) === normCase(resolve(b))
}

/** Exported for tests: true only when `child` is strictly below `parent`. */
export function isStrictlyInside(child: string, parent: string): boolean {
  const rel = relative(normCase(resolve(parent)), normCase(resolve(child)))
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

export function validateSkillDirName(name: string): string | null {
  if (typeof name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(name)) {
    return `Invalid skill directory name: ${JSON.stringify(name)}`
  }
  if (name.includes("..")) return `Invalid skill directory name (contains ".."): ${name}`
  if (name.endsWith(".")) return `Invalid skill directory name (trailing dot): ${name}`
  const windowsBase = name.split(".")[0].toUpperCase()
  if (
    windowsBase === "CON" ||
    windowsBase === "PRN" ||
    windowsBase === "AUX" ||
    windowsBase === "NUL" ||
    /^COM[1-9]$/.test(windowsBase) ||
    /^LPT[1-9]$/.test(windowsBase)
  ) {
    return `Invalid skill directory name (reserved on Windows): ${name}`
  }
  return null
}

async function lstatOrNull(fsOps: AdminFs, target: string): Promise<Stats | null> {
  try {
    return await fsOps.lstat(target)
  } catch (error) {
    if (errorCode(error) === "ENOENT") return null
    throw error
  }
}

interface EnsureDirOptions {
  mode: number
  forbidSymlink: boolean
  create: boolean
  allowParentSymlinkEscape?: boolean
}

// Non-recursive mkdir + lstat symlink refusal + realpath/stat directory check +
// strict containment. Returns null (without creating anything) when `create` is
// false and the directory does not exist.
async function ensureRealDirUnder(fsOps: AdminFs, parentReal: string, name: string, opts: EnsureDirOptions): Promise<string | null> {
  const parentAbs = resolve(parentReal)
  const candidate = join(parentAbs, name)
  if (!isSamePath(dirname(candidate), parentAbs)) {
    throw new AdminError(`Refusing invalid directory name under ${parentAbs}: ${name}`)
  }
  let info = await lstatOrNull(fsOps, candidate)
  if (!info) {
    if (!opts.create) return null
    try {
      await fsOps.mkdir(candidate, { mode: opts.mode, recursive: false })
    } catch (error) {
      if (errorCode(error) !== "EEXIST") throw error
    }
    info = await fsOps.lstat(candidate)
  }
  if (info.isSymbolicLink()) {
    if (opts.forbidSymlink) throw new AdminError(`Refusing symlink directory: ${candidate}`)
  } else if (!info.isDirectory()) {
    throw new AdminError(`Not a directory: ${candidate}`)
  }
  const real = await fsOps.realpath(candidate)
  const realInfo = await fsOps.stat(real)
  if (!realInfo.isDirectory()) throw new AdminError(`Not a directory: ${real}`)
  if (!isStrictlyInside(real, parentAbs)) {
    throw new AdminError(`Refusing directory outside parent: ${real}`)
  }
  if (!opts.allowParentSymlinkEscape && !isSamePath(dirname(real), parentAbs)) {
    throw new AdminError(`Refusing directory that is not a direct child of parent: ${real}`)
  }
  return real
}

async function resolveRealDirectory(fsOps: AdminFs, input: string, label: string): Promise<string> {
  let real: string
  try {
    real = await fsOps.realpath(input)
  } catch (error) {
    throw new AdminError(`${label} could not be resolved: ${toFriendlyError(error)}`)
  }
  let info: Stats
  try {
    info = await fsOps.stat(real)
  } catch (error) {
    throw new AdminError(`${label} could not be inspected: ${toFriendlyError(error)}`)
  }
  if (!info.isDirectory()) throw new AdminError(`${label} is not a directory: ${input}`)
  return real
}

export async function resolveSkillRoots(opts: {
  workspaceDirectory: string
  homeDir?: string
  create?: boolean
  /** When `create` is true, limits which scope sides may create missing directories. */
  createScopes?: Array<"project" | "user">
  deps?: AdminDeps
}): Promise<ResolvedRoots> {
  try {
    const fsOps = getFs(opts.deps)
    const create = opts.create === true
    const createsScope = (scope: "project" | "user") =>
      create && (opts.createScopes === undefined || opts.createScopes.includes(scope))
    const createProject = createsScope("project")
    const createUser = createsScope("user")
    if (typeof opts.workspaceDirectory !== "string" || !isAbsolute(opts.workspaceDirectory)) {
      throw new AdminError("Workspace directory must be an absolute path")
    }
    const workspaceReal = await resolveRealDirectory(fsOps, opts.workspaceDirectory, "Workspace directory")
    const homeReal = await resolveRealDirectory(fsOps, resolveHomeInput(opts.homeDir, opts.deps), "Home directory")

    const roots: ResolvedRoots = {
      workspaceReal,
      homeReal,
      projectSkillsRoot: null,
      projectStagingRoot: null,
      projectTrashRoot: null,
      userConfigRoot: null,
      userSkillsRoot: null,
      userStagingRoot: null,
      userTrashRoot: null,
    }

    // Project side: independent short-circuit. Every layer refuses symlinks and
    // must stay strictly inside the real workspace.
    const projectBase = await ensureRealDirUnder(fsOps, workspaceReal, ".opencode", {
      mode: 0o755,
      forbidSymlink: true,
      create: createProject,
      allowParentSymlinkEscape: false,
    })
    if (projectBase !== null) {
      const projectSkills = await ensureRealDirUnder(fsOps, projectBase, "skills", {
        mode: 0o755,
        forbidSymlink: true,
        create: createProject,
        allowParentSymlinkEscape: false,
      })
      if (projectSkills !== null) {
        if (!isStrictlyInside(projectSkills, workspaceReal)) {
          throw new AdminError(`Refusing project skills root outside workspace: ${projectSkills}`)
        }
        roots.projectSkillsRoot = projectSkills
      }
      const projectStaging = await ensureRealDirUnder(fsOps, projectBase, ".skill-staging", {
        mode: 0o755,
        forbidSymlink: true,
        create: createProject,
        allowParentSymlinkEscape: false,
      })
      if (projectStaging !== null) {
        if (!isStrictlyInside(projectStaging, workspaceReal)) {
          throw new AdminError(`Refusing project staging root outside workspace: ${projectStaging}`)
        }
        roots.projectStagingRoot = projectStaging
      }
      const projectTrash = await ensureRealDirUnder(fsOps, projectBase, ".skill-trash", {
        mode: 0o755,
        forbidSymlink: true,
        create: createProject,
        allowParentSymlinkEscape: false,
      })
      if (projectTrash !== null) {
        if (!isStrictlyInside(projectTrash, workspaceReal)) {
          throw new AdminError(`Refusing project trash root outside workspace: ${projectTrash}`)
        }
        roots.projectTrashRoot = projectTrash
      }
    }

    // User side: independent short-circuit. `~/.config` may be a symlink that
    // stays inside homeReal; everything below it refuses symlinks.
    const configHomeReal = await ensureRealDirUnder(fsOps, homeReal, ".config", {
      mode: 0o755,
      forbidSymlink: false,
      create: createUser,
      allowParentSymlinkEscape: true,
    })
    if (configHomeReal !== null) {
      const userConfigReal = await ensureRealDirUnder(fsOps, configHomeReal, "opencode", {
        mode: 0o755,
        forbidSymlink: true,
        create: createUser,
        allowParentSymlinkEscape: true,
      })
      if (userConfigReal !== null) {
        if (!isStrictlyInside(userConfigReal, homeReal)) {
          throw new AdminError(`Refusing user config root outside home directory: ${userConfigReal}`)
        }
        roots.userConfigRoot = userConfigReal
        const userSkills = await ensureRealDirUnder(fsOps, userConfigReal, "skills", {
          mode: 0o755,
          forbidSymlink: true,
          create: createUser,
          allowParentSymlinkEscape: false,
        })
        if (userSkills !== null) {
          if (!isStrictlyInside(userSkills, homeReal)) {
            throw new AdminError(`Refusing user skills root outside home directory: ${userSkills}`)
          }
          roots.userSkillsRoot = userSkills
        }
        const userStaging = await ensureRealDirUnder(fsOps, userConfigReal, ".skill-staging", {
          mode: 0o755,
          forbidSymlink: true,
          create: createUser,
          allowParentSymlinkEscape: false,
        })
        if (userStaging !== null) {
          if (!isStrictlyInside(userStaging, homeReal)) {
            throw new AdminError(`Refusing user staging root outside home directory: ${userStaging}`)
          }
          roots.userStagingRoot = userStaging
        }
        const userTrash = await ensureRealDirUnder(fsOps, userConfigReal, ".skill-trash", {
          mode: 0o755,
          forbidSymlink: true,
          create: createUser,
          allowParentSymlinkEscape: false,
        })
        if (userTrash !== null) {
          if (!isStrictlyInside(userTrash, homeReal)) {
            throw new AdminError(`Refusing user trash root outside home directory: ${userTrash}`)
          }
          roots.userTrashRoot = userTrash
        }
      }
    }

    return roots
  } catch (error) {
    throw new Error(toFriendlyError(error))
  }
}

// Process-local serial queue: concurrent imports/trash operations touching the
// same skills root run one at a time and the map entry cleans itself up.
const writeQueues = new Map<string, Promise<void>>()

function enqueueWrite<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve()
  const result = previous.then(task, task)
  const settled = result.then(
    () => undefined,
    () => undefined,
  )
  writeQueues.set(key, settled)
  void settled.then(() => {
    if (writeQueues.get(key) === settled) writeQueues.delete(key)
  })
  return result
}

interface ManifestFile {
  rel: string
  abs: string
  size: number
  dev: number
  ino: number
}

interface ManifestDirectory {
  dir: string
  depth: number
}

async function scanSourceTree(fsOps: AdminFs, sourceReal: string): Promise<ManifestFile[]> {
  const files: ManifestFile[] = []
  const pending: ManifestDirectory[] = [{ dir: sourceReal, depth: 0 }]
  let entryCount = 0
  let totalBytes = 0

  while (pending.length > 0) {
    const current = pending.shift()!
    const entries = await fsOps.readdir(current.dir)
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      entryCount += 1
      if (entryCount > SKILL_IMPORT_LIMITS.maxEntries) {
        throw new AdminError(`Import source exceeds maximum entry count (${SKILL_IMPORT_LIMITS.maxEntries})`)
      }
      const abs = join(current.dir, entry.name)
      const rel = relative(sourceReal, abs)
      if (!isStrictlyInside(abs, sourceReal)) {
        throw new AdminError(`Refusing import source entry outside source directory: ${abs}`)
      }
      const info = await fsOps.lstat(abs)
      if (info.isSymbolicLink()) {
        throw new AdminError(`Import source contains a symbolic link: ${rel}`)
      }
      if (info.isDirectory()) {
        const depth = current.depth + 1
        if (depth > SKILL_IMPORT_LIMITS.maxDepth) {
          throw new AdminError(`Import source exceeds maximum directory depth (${SKILL_IMPORT_LIMITS.maxDepth})`)
        }
        pending.push({ dir: abs, depth })
        continue
      }
      if (!info.isFile()) {
        throw new AdminError(`Import source contains an unsupported entry type: ${rel}`)
      }
      if (files.length + 1 > SKILL_IMPORT_LIMITS.maxFiles) {
        throw new AdminError(`Import source exceeds maximum file count (${SKILL_IMPORT_LIMITS.maxFiles})`)
      }
      if (info.size > SKILL_IMPORT_LIMITS.maxFileBytes) {
        throw new AdminError(`Import source file exceeds maximum file size (${SKILL_IMPORT_LIMITS.maxFileBytes} bytes): ${rel}`)
      }
      totalBytes += info.size
      if (totalBytes > SKILL_IMPORT_LIMITS.maxTotalBytes) {
        throw new AdminError(`Import source exceeds maximum total size (${SKILL_IMPORT_LIMITS.maxTotalBytes} bytes)`)
      }
      files.push({ rel, abs, size: info.size, dev: info.dev, ino: info.ino })
    }
  }

  if (!files.some((file) => file.rel === "SKILL.md")) {
    throw new AdminError("Import source must contain a SKILL.md file at its root")
  }
  return files
}

interface StagingGuard {
  stagingDir: string
  stagingRootReal: string
  scope: SkillAdminScope
  roots: ResolvedRoots
}

// The ONLY place in this module allowed to call rm. Ownership must be provable:
// direct child of the current operation's staging root, correct scope, 16-hex
// random basename, and not a symlink at cleanup time.
function isOwnedStagingDir(guard: StagingGuard): boolean {
  const stagingDirAbs = resolve(guard.stagingDir)
  const stagingRootAbs = resolve(guard.stagingRootReal)
  if (!isSamePath(dirname(stagingDirAbs), stagingRootAbs)) return false
  const scopeRoot = guard.scope === "project" ? guard.roots.projectStagingRoot : guard.roots.userStagingRoot
  if (!scopeRoot || !isSamePath(stagingRootAbs, scopeRoot)) return false
  if (guard.scope === "project" && !isStrictlyInside(stagingRootAbs, guard.roots.workspaceReal)) return false
  if (guard.scope === "user" && !isStrictlyInside(stagingRootAbs, guard.roots.homeReal)) return false
  if (!STAGING_DIR_NAME_PATTERN.test(basename(stagingDirAbs))) return false
  return true
}

async function removeStagingSafely(fsOps: AdminFs, guard: StagingGuard): Promise<string | null> {
  try {
    if (!isOwnedStagingDir(guard)) {
      return `staging cleanup refused: ownership check failed for ${guard.stagingDir}`
    }
    const info = await lstatOrNull(fsOps, guard.stagingDir)
    if (!info) return null
    if (info.isSymbolicLink()) {
      return `staging cleanup skipped: refusing symlink at ${guard.stagingDir}`
    }
    await fsOps.rm(guard.stagingDir, { recursive: true, force: true })
    return null
  } catch (error) {
    return `staging cleanup failed at ${guard.stagingDir}: ${toFriendlyError(error)}`
  }
}

function formatTrashTimestamp(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
}

export async function importSkillFromDirectory(opts: ImportSkillOptions): Promise<AdminActionResult> {
  try {
    const fsOps = getFs(opts.deps)
    if (opts.scope !== "project" && opts.scope !== "user") {
      return fail(`Invalid skill scope: ${String(opts.scope)}`)
    }
    if (typeof opts.sourceDir !== "string") return fail("Source directory must be a string")

    // Validate source path syntax before touching the filesystem so rejected
    // inputs never create any directories.
    const rawSource = opts.sourceDir.trim()
    if (rawSource.length === 0) return fail("Source directory must not be empty")
    if (rawSource.length > 1024) return fail("Source directory path is too long (maximum 1024 characters)")
    if (/[\u0000-\u001f]/.test(rawSource)) return fail("Source directory path contains control characters")
    const tildeExact = rawSource === "~"
    const tildeInside = rawSource.startsWith("~/")
    if (!tildeExact && !tildeInside && !isAbsolute(rawSource)) {
      return fail("Source directory must be an absolute path or start with ~/")
    }
    if (typeof opts.workspaceDirectory !== "string" || !isAbsolute(opts.workspaceDirectory)) {
      return fail("Workspace directory must be an absolute path")
    }

    // Expand `~` / `~/...` against the (injected) real home directory.
    let absoluteSource: string
    if (tildeExact || tildeInside) {
      const homeReal = await resolveRealDirectory(fsOps, resolveHomeInput(opts.homeDir, opts.deps), "Home directory")
      absoluteSource = tildeExact ? homeReal : join(homeReal, rawSource.slice(2))
    } else {
      absoluteSource = rawSource
    }

    let sourceReal: string
    try {
      sourceReal = await fsOps.realpath(absoluteSource)
    } catch (error) {
      return fail(`Source directory could not be resolved: ${toFriendlyError(error)}`)
    }
    let sourceInfo: Stats
    try {
      sourceInfo = await fsOps.stat(sourceReal)
    } catch (error) {
      return fail(`Source directory could not be inspected: ${toFriendlyError(error)}`)
    }
    if (!sourceInfo.isDirectory()) return fail(`Source directory is not a directory: ${absoluteSource}`)

    const name = basename(sourceReal)
    const nameError = validateSkillDirName(name)
    if (nameError) return fail(nameError)

    const roots = await resolveSkillRoots({
      workspaceDirectory: opts.workspaceDirectory,
      homeDir: opts.homeDir ?? opts.deps?.homeDir,
      create: true,
      createScopes: [opts.scope],
      deps: opts.deps,
    })
    const skillsRootReal = opts.scope === "project" ? roots.projectSkillsRoot : roots.userSkillsRoot
    const stagingRootReal = opts.scope === "project" ? roots.projectStagingRoot : roots.userStagingRoot
    if (!skillsRootReal || !stagingRootReal) return fail(INTERNAL_ROOT_ERROR)
    if (
      isSamePath(stagingRootReal, skillsRootReal) ||
      isStrictlyInside(stagingRootReal, skillsRootReal) ||
      isStrictlyInside(skillsRootReal, stagingRootReal)
    ) {
      return fail("Internal error: staging directory overlaps skills directory")
    }

    const destAbs = join(skillsRootReal, name)
    if (!isSamePath(dirname(destAbs), skillsRootReal)) {
      return fail("Internal error: skill destination is not a direct child of the skills root")
    }

    const queueKey = `${opts.scope}:${skillsRootReal}`
    return await enqueueWrite(queueKey, async () => {
      let stagingCreated = false
      let placed = false
      let stagingGuard: StagingGuard | null = null
      try {
        const existing = await lstatOrNull(fsOps, destAbs)
        if (existing) throw new AdminError(`Skill already exists at ${destAbs}`)

        const manifest = await scanSourceTree(fsOps, sourceReal)
        const orderedFiles = [
          ...manifest.filter((file) => file.rel !== "SKILL.md"),
          ...manifest.filter((file) => file.rel === "SKILL.md"),
        ]

        const stagingDir = join(stagingRootReal, randomBytes(8).toString("hex"))
        if (!isSamePath(dirname(stagingDir), stagingRootReal) || !isStrictlyInside(stagingDir, stagingRootReal)) {
          throw new AdminError(`Refusing staging directory outside staging root: ${stagingDir}`)
        }
        stagingGuard = { stagingDir, stagingRootReal, scope: opts.scope, roots }
        await fsOps.mkdir(stagingDir, { mode: 0o700, recursive: false })
        stagingCreated = true

        let copiedBytes = 0
        for (const file of orderedFiles) {
          // TOCTOU re-check right before copying: the source tree was scanned
          // earlier, so verify the entry is still the same non-symlink file.
          // A local concurrent mutation between this re-check and copyFile still
          // remains a residual risk (documented in README).
          const check = await fsOps.lstat(file.abs)
          if (check.isSymbolicLink()) {
            throw new AdminError(`Import source contains a symbolic link: ${file.rel}`)
          }
          if (!check.isFile()) {
            throw new AdminError(`Import source entry is no longer a regular file: ${file.rel}`)
          }
          if (check.dev !== file.dev || check.ino !== file.ino) {
            throw new AdminError(`Import source changed while copying: ${file.rel}`)
          }
          if (check.size > SKILL_IMPORT_LIMITS.maxFileBytes) {
            throw new AdminError(`Import source file exceeds maximum file size (${SKILL_IMPORT_LIMITS.maxFileBytes} bytes): ${file.rel}`)
          }
          copiedBytes += check.size
          if (copiedBytes > SKILL_IMPORT_LIMITS.maxTotalBytes) {
            throw new AdminError(`Import source exceeds maximum total size (${SKILL_IMPORT_LIMITS.maxTotalBytes} bytes)`)
          }
          const destination = join(stagingDir, file.rel)
          if (!isStrictlyInside(destination, stagingDir)) {
            throw new AdminError(`Refusing staging destination outside staging directory: ${destination}`)
          }
          const destinationParent = dirname(destination)
          if (!isSamePath(destinationParent, stagingDir)) {
            await fsOps.mkdir(destinationParent, { mode: 0o700, recursive: true })
          }
          try {
            await fsOps.copyFile(file.abs, destination, constants.COPYFILE_EXCL)
          } catch (error) {
            if (errorCode(error) === "EEXIST") {
              throw new AdminError(`Refusing to overwrite existing file in staging (EEXIST): ${destination}`)
            }
            throw error
          }
        }

        // Re-check destination does not exist (including a dangling symlink)
        // right before the atomic rename.
        const existingAgain = await lstatOrNull(fsOps, destAbs)
        if (existingAgain) throw new AdminError(`Skill already exists at ${destAbs}`)

        try {
          await fsOps.rename(stagingDir, destAbs)
        } catch (error) {
          const code = errorCode(error)
          if (code === "EEXIST" || code === "ENOTEMPTY") {
            throw new AdminError(`Skill already exists at ${destAbs}`)
          }
          if (code === "EXDEV") {
            throw new AdminError(`Cannot move skill into place across filesystems (EXDEV): ${destAbs}`)
          }
          throw error
        }
        placed = true

        return {
          ok: true as const,
          name,
          targetDir: destAbs,
          skillMdPath: join(destAbs, "SKILL.md"),
          message: `Imported skill "${name}" into ${destAbs}`,
        }
      } catch (error) {
        let message = toFriendlyError(error)
        if (stagingCreated && !placed && stagingGuard) {
          const cleanupNote = await removeStagingSafely(fsOps, stagingGuard)
          if (cleanupNote) message = `${message}; ${cleanupNote}`
        }
        return fail(message)
      }
    })
  } catch (error) {
    return fail(toFriendlyError(error))
  }
}

export async function trashLocalSkill(opts: TrashSkillOptions): Promise<AdminActionResult> {
  try {
    const fsOps = getFs(opts.deps)
    if (opts.scope !== "project" && opts.scope !== "user") {
      return fail(`Invalid skill scope: ${String(opts.scope)}`)
    }
    if (typeof opts.dirName !== "string") return fail("Skill directory name must be a string")
    const nameError = validateSkillDirName(opts.dirName)
    if (nameError) return fail(nameError)
    if (typeof opts.workspaceDirectory !== "string" || !isAbsolute(opts.workspaceDirectory)) {
      return fail("Workspace directory must be an absolute path")
    }

    const roots = await resolveSkillRoots({
      workspaceDirectory: opts.workspaceDirectory,
      homeDir: opts.homeDir ?? opts.deps?.homeDir,
      create: true,
      createScopes: [opts.scope],
      deps: opts.deps,
    })
    const skillsRootReal = opts.scope === "project" ? roots.projectSkillsRoot : roots.userSkillsRoot
    const trashRootReal = opts.scope === "project" ? roots.projectTrashRoot : roots.userTrashRoot
    if (!skillsRootReal || !trashRootReal) return fail(INTERNAL_ROOT_ERROR)
    if (
      isSamePath(trashRootReal, skillsRootReal) ||
      isStrictlyInside(trashRootReal, skillsRootReal) ||
      isStrictlyInside(skillsRootReal, trashRootReal)
    ) {
      return fail("Internal error: trash directory overlaps skills directory")
    }
    if (opts.scope === "project" && !isStrictlyInside(trashRootReal, roots.workspaceReal)) {
      return fail("Internal error: trash directory is outside workspace")
    }
    if (opts.scope === "user" && !isStrictlyInside(trashRootReal, roots.homeReal)) {
      return fail("Internal error: trash directory is outside home directory")
    }

    const queueKey = `${opts.scope}:${skillsRootReal}`
    return await enqueueWrite(queueKey, async () => {
      try {
        const target = join(skillsRootReal, opts.dirName)
        if (!isSamePath(dirname(target), skillsRootReal)) {
          throw new AdminError("Internal error: skill target is not a direct child of the skills root")
        }
        const entry = await lstatOrNull(fsOps, target)
        if (!entry) throw new AdminError(`Skill directory not found: ${target}`)
        if (entry.isSymbolicLink()) throw new AdminError(`Refusing to trash a symbolic link: ${target}`)
        if (!entry.isDirectory()) throw new AdminError(`Not a directory: ${target}`)

        const targetReal = await fsOps.realpath(target)
        const targetInfo = await fsOps.stat(targetReal)
        if (!targetInfo.isDirectory()) throw new AdminError(`Not a directory: ${targetReal}`)
        if (!isSamePath(dirname(targetReal), skillsRootReal) || !isStrictlyInside(targetReal, skillsRootReal)) {
          throw new AdminError(`Refusing to trash directory outside skills root: ${targetReal}`)
        }

        const skillMdPath = join(targetReal, "SKILL.md")
        const mdInfo = await lstatOrNull(fsOps, skillMdPath)
        if (!mdInfo) throw new AdminError(`Skill directory is missing SKILL.md: ${targetReal}`)
        if (mdInfo.isSymbolicLink()) throw new AdminError(`Refusing to trash skill whose SKILL.md is a symbolic link: ${skillMdPath}`)
        if (!mdInfo.isFile()) throw new AdminError(`Refusing to trash skill whose SKILL.md is not a regular file: ${skillMdPath}`)

        const now = opts.deps?.now ? opts.deps.now() : new Date()
        const baseName = `${formatTrashTimestamp(now)}-${opts.dirName}`
        let trashDest: string | null = null
        for (let attempt = 0; attempt < MAX_TRASH_NAME_ATTEMPTS; attempt += 1) {
          const candidateName = attempt === 0 ? baseName : `${baseName}-${attempt}`
          const candidate = join(trashRootReal, candidateName)
          if (!isSamePath(dirname(candidate), trashRootReal) || !isStrictlyInside(candidate, trashRootReal)) {
            throw new AdminError(`Refusing trash destination outside trash root: ${candidate}`)
          }
          const taken = await lstatOrNull(fsOps, candidate)
          if (!taken) {
            trashDest = candidate
            break
          }
        }
        if (!trashDest) throw new AdminError(`Could not allocate a trash directory name for ${opts.dirName}`)

        try {
          await fsOps.rename(targetReal, trashDest)
        } catch (error) {
          const code = errorCode(error)
          if (code === "EXDEV") {
            throw new AdminError(`Cannot move skill to trash across filesystems (EXDEV); source left in place: ${targetReal}`)
          }
          if (code === "EEXIST" || code === "ENOTEMPTY") {
            throw new AdminError(`Trash destination already exists: ${trashDest}`)
          }
          throw error
        }

        // Plan §3.7.3 contingency (not applied by default): if the host turned out
        // to scan `.skill-trash`, the SKILL.md inside the trash folder would be
        // renamed to SKILL.md.trashed here, with rollback on failure. The trash
        // directory is outside `skills/` and expected to be unscanned.
        return {
          ok: true as const,
          name: opts.dirName,
          targetDir: target,
          skillMdPath: join(target, "SKILL.md"),
          trashPath: trashDest,
          message: `Moved skill "${opts.dirName}" to trash at ${trashDest}. Move the folder back into ${skillsRootReal} to restore it.`,
        }
      } catch (error) {
        return fail(toFriendlyError(error))
      }
    })
  } catch (error) {
    return fail(toFriendlyError(error))
  }
}
