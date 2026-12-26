const ACTIVE_TOOL_STATUSES = new Set(["running", "streaming", "pending"])
const SETTLED_TOOL_STATUSES = new Set(["completed", "error", "failed"])
const CODE_MODE_TOOL_NAME = "execute"

/** MCP server statuses that need user attention (failed or authentication required). */
export function isMcpErrorStatus(status: string | undefined): boolean {
  return status === "failed" || status === "needs_auth"
}

/**
 * Stable partition: error servers (failed/needs_auth) are pinned first while
 * keeping their original relative order, followed by all other servers in
 * their original order. Never mutates the input array.
 */
export function prioritizeMcpErrors<T extends { status?: { status?: string } }>(servers: readonly T[]): T[] {
  const errors: T[] = []
  const rest: T[] = []
  for (const server of servers) {
    if (isMcpErrorStatus(server.status?.status)) errors.push(server)
    else rest.push(server)
  }
  return [...errors, ...rest]
}

/**
 * Resolve a tool part name to an MCP server name.
 * Real sessions use the flattened `<serverName>_<toolName>` form, matched
 * against the location's MCP servers with the longest server name winning;
 * legacy/other `mcp__<serverName>__<toolName>` names remain supported.
 */
export function mcpToolServerName(name: unknown, serverNames: readonly string[] = []): string | undefined {
  if (typeof name !== "string" || name.length === 0) return undefined
  if (name.startsWith("mcp__")) {
    const parts = name.split("__")
    if (parts[0] === "mcp" && parts[1] && parts[2]) return parts[1]
  }
  let matched: string | undefined
  for (const server of serverNames) {
    if (!server || !name.startsWith(`${server}_`) || name.length === server.length + 1) continue
    if (matched === undefined || server.length > matched.length) matched = server
  }
  return matched
}

/**
 * Resolve a Code Mode `execute` nested tool call (`<serverName>.<toolName>`)
 * to an MCP server name. Non-MCP tools (no server dot prefix, or a name that
 * only shares a prefix without the dot separator) do not match.
 */
function codeModeMcpServerName(tool: unknown, serverNames: readonly string[]): string | undefined {
  if (typeof tool !== "string" || tool.length === 0) return undefined
  let matched: string | undefined
  for (const server of serverNames) {
    if (!server || !tool.startsWith(`${server}.`) || tool.length === server.length + 1) continue
    if (matched === undefined || server.length > matched.length) matched = server
  }
  return matched
}

function collectCodeModeMcpServers(
  metadata: unknown,
  parentStatus: string | undefined,
  active: boolean,
  serverNames: readonly string[],
  servers: Map<string, number>,
): void {
  if (!metadata || typeof metadata !== "object") return
  const toolCalls = (metadata as { toolCalls?: unknown }).toolCalls
  if (!Array.isArray(toolCalls)) return
  for (const entry of toolCalls) {
    if (!entry || typeof entry !== "object") continue
    const call = entry as { tool?: unknown; status?: unknown }
    const server = codeModeMcpServerName(call.tool, serverNames)
    if (!server) continue
    // Nested entries usually carry their own status; fall back to the parent
    // execute part's status so a running execute is not dropped mid-flight.
    const status = typeof call.status === "string" && call.status.length > 0 ? call.status : parentStatus
    if (!status) continue
    const matches = active ? ACTIVE_TOOL_STATUSES.has(status) : SETTLED_TOOL_STATUSES.has(status)
    if (!matches) continue
    servers.set(server, (servers.get(server) ?? 0) + 1)
  }
}

const SUBAGENT_TOOL_NAMES = new Set(["subagent", "task"])
const SUBAGENT_SESSION_ID_TEXT = /\bsessionID\s*[:=]\s*["']?(ses_[A-Za-z0-9_-]+)/g

function collectMcpServers(
  messages: readonly unknown[],
  active: boolean,
  serverNames: readonly string[],
): Map<string, number> {
  const servers = new Map<string, number>()
  const names = [...new Set(serverNames.filter((name) => typeof name === "string" && name.length > 0))]
    .sort((a, b) => b.length - a.length)
  for (const message of messages) {
    const m = message as { type?: unknown; status?: unknown; content?: unknown }
    if (m?.type === "compaction" && m.status === "completed") {
      servers.clear()
      continue
    }
    if (m?.type !== "assistant" || !Array.isArray(m.content)) continue
    for (const entry of m.content) {
      const part = entry as {
        type?: unknown
        name?: unknown
        state?: { status?: unknown; metadata?: unknown }
      }
      if (part?.type !== "tool" || !part.state) continue
      const status = typeof part.state.status === "string" ? part.state.status : undefined
      if (part.name === CODE_MODE_TOOL_NAME) {
        collectCodeModeMcpServers(part.state.metadata, status, active, names, servers)
        continue
      }
      if (!status) continue
      const matches = active ? ACTIVE_TOOL_STATUSES.has(status) : SETTLED_TOOL_STATUSES.has(status)
      if (!matches) continue
      const server = mcpToolServerName(part.name, names)
      if (server) servers.set(server, (servers.get(server) ?? 0) + 1)
    }
  }
  return servers
}

/** Server names with an active MCP tool call before the latest completed compaction. */
export function extractInvokingMcpServers(
  messages: readonly unknown[],
  serverNames: readonly string[] = [],
): Set<string> {
  return new Set(collectMcpServers(messages, true, serverNames).keys())
}

/** Active MCP call counts per server for one session; kept per session so compaction stays isolated. */
export function extractInvokingMcpCallCounts(
  messages: readonly unknown[],
  serverNames: readonly string[] = [],
): Map<string, number> {
  return collectMcpServers(messages, true, serverNames)
}

/** Server names with a settled MCP tool call before the latest completed compaction. */
export function extractUsedMcpServers(
  messages: readonly unknown[],
  serverNames: readonly string[] = [],
): Set<string> {
  return new Set(collectMcpServers(messages, false, serverNames).keys())
}

/** Settled MCP call counts per server; used to detect newly completed calls. */
export function extractUsedMcpCallCounts(
  messages: readonly unknown[],
  serverNames: readonly string[] = [],
): Map<string, number> {
  return collectMcpServers(messages, false, serverNames)
}

/**
 * Sum already-extracted per-session MCP call counts.
 * Callers must extract each session's messages separately so a compaction in
 * one session cannot clear another session's counts.
 */
export function aggregateMcpCallCounts(
  countsBySession: Iterable<Map<string, number> | readonly [string, number][]>,
): Map<string, number> {
  const total = new Map<string, number>()
  for (const counts of countsBySession) {
    if (!counts) continue
    const entries = counts instanceof Map ? counts.entries() : counts
    for (const [server, count] of entries) {
      if (typeof server !== "string" || !server || typeof count !== "number" || !(count > 0)) continue
      total.set(server, (total.get(server) ?? 0) + count)
    }
  }
  return total
}

/**
 * Direct subagent child session IDs referenced by one session's messages.
 * Supports runtime `state.metadata.sessionID` and the completed text fallback
 * (`sessionID: ses_...`), ignoring malformed entries.
 */
export function extractSubagentSessionIDs(messages: readonly unknown[]): Set<string> {
  const sessionIDs = new Set<string>()
  if (!Array.isArray(messages)) return sessionIDs
  for (const message of messages) {
    const m = message as { content?: unknown }
    if (!Array.isArray(m?.content)) continue
    for (const entry of m.content) {
      const part = entry as {
        type?: unknown
        name?: unknown
        state?: { metadata?: unknown; content?: unknown }
      }
      if (part?.type !== "tool" || !part.state) continue
      if (typeof part.name !== "string" || !SUBAGENT_TOOL_NAMES.has(part.name.toLowerCase())) continue
      const metadata = part.state.metadata
      if (metadata && typeof metadata === "object") {
        const sessionID = (metadata as { sessionID?: unknown }).sessionID
        if (typeof sessionID === "string" && sessionID.trim().length > 0) sessionIDs.add(sessionID.trim())
      }
      const content = part.state.content
      if (!Array.isArray(content)) continue
      for (const item of content) {
        const text = typeof item === "string" ? item : (item as { text?: unknown })?.text
        if (typeof text !== "string") continue
        for (const match of text.matchAll(SUBAGENT_SESSION_ID_TEXT)) {
          if (match[1]) sessionIDs.add(match[1])
        }
      }
    }
  }
  return sessionIDs
}
