const ACTIVE_TOOL_STATUSES = new Set(["running", "streaming", "pending"])
const SETTLED_TOOL_STATUSES = new Set(["completed", "error", "failed"])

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
        state?: { status?: unknown }
      }
      if (part?.type !== "tool" || !part.state) continue
      const status = typeof part.state.status === "string" ? part.state.status : undefined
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
