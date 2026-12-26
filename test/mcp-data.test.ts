import { expect, test } from "bun:test"
import {
  aggregateMcpCallCounts,
  extractInvokingMcpCallCounts,
  extractInvokingMcpServers,
  extractSubagentSessionIDs,
  extractUsedMcpCallCounts,
  extractUsedMcpServers,
  isMcpErrorStatus,
  mcpToolServerName,
  prioritizeMcpErrors,
} from "../src/mcp-data"

const realServers = ["ide_index", "ide_debugger", "pycharm", "websearch", "tts"]

test("MCP tool names match real flattened session_part fixtures and keep mcp__ compatibility", () => {
  expect(mcpToolServerName("ide_index_ide_find_symbol", realServers)).toBe("ide_index")
  expect(mcpToolServerName("ide_index_ide_file_structure", realServers)).toBe("ide_index")
  expect(mcpToolServerName("pycharm_get_python_environment", realServers)).toBe("pycharm")
  expect(mcpToolServerName("ide_debugger_start_debug_session", realServers)).toBe("ide_debugger")
  expect(mcpToolServerName("websearch_web_search_exa", realServers)).toBe("websearch")
  expect(mcpToolServerName("tts_speak", realServers)).toBe("tts")
  // Legacy namespace form remains supported.
  expect(mcpToolServerName("mcp__alpha__search", ["alpha"])).toBe("alpha")
  expect(mcpToolServerName("mcp__alpha__search")).toBe("alpha")
  // Non-MCP tool names and near misses are ignored.
  expect(mcpToolServerName("shell", realServers)).toBeUndefined()
  expect(mcpToolServerName("read", realServers)).toBeUndefined()
  expect(mcpToolServerName("skill", realServers)).toBeUndefined()
  expect(mcpToolServerName("ide_indexer_tool", realServers)).toBeUndefined()
  expect(mcpToolServerName("mcp__", realServers)).toBeUndefined()
  expect(mcpToolServerName("mcp__alpha", realServers)).toBeUndefined()
  expect(mcpToolServerName(undefined, realServers)).toBeUndefined()
})

test("MCP server names containing underscores use the longest matching prefix", () => {
  expect(mcpToolServerName("ide_index_ide_find_symbol", ["ide", "ide_index"])).toBe("ide_index")
  expect(mcpToolServerName("ide_index_extra_tool", ["ide_index", "ide_index_extra"])).toBe("ide_index_extra")
  expect(mcpToolServerName("ide_index_extra_tool", ["ide_index_extra", "ide_index"])).toBe("ide_index_extra")
})

test("Code Mode execute toolCalls track active nested MCP calls and ignore non-MCP tools", () => {
  const servers = [...realServers, "design_review", "design"]
  const messages = [
    {
      type: "assistant",
      content: [
        {
          type: "tool",
          name: "execute",
          state: {
            status: "running",
            metadata: {
              toolCalls: [
                { tool: "design_review.sketch_review", status: "running", input: { draft: 1 } },
                { tool: "design_review.list", status: "pending" },
                { tool: "design.tool", status: "streaming" },
                // Missing nested status falls back to the running execute part.
                { tool: "design_review.missing_status" },
                { tool: "design_review.completed_early", status: "completed" },
                { tool: "design_reviewer.tool", status: "running" },
                { tool: "search.query", status: "running" },
                { tool: "shell", status: "running" },
                { status: "running" },
                null,
              ],
              nested: { toolCalls: [{ tool: "design_review.nested_ignored", status: "running" }] },
            },
          },
        },
        { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "running" } },
        { type: "tool", name: "execute", state: { status: "running", metadata: {} } },
      ],
    },
  ]
  expect([...extractInvokingMcpServers(messages, servers)].sort()).toEqual([
    "design", "design_review", "ide_index",
  ])
  const counts = extractInvokingMcpCallCounts(messages, servers)
  expect(counts.get("design_review")).toBe(3)
  expect(counts.get("design")).toBe(1)
  expect(counts.get("ide_index")).toBe(1)
  // The nested completed entry is settled, not active.
  expect(extractUsedMcpServers(messages, servers).has("design_review")).toBe(true)
  expect(extractUsedMcpCallCounts(messages, servers).get("design_review")).toBe(1)
})

test("Code Mode execute toolCalls settle into used and fall back to the parent status", () => {
  const servers = [...realServers, "design_review", "design"]
  const messages = [
    {
      type: "assistant",
      content: [
        {
          type: "tool",
          name: "execute",
          state: {
            status: "completed",
            metadata: {
              toolCalls: [
                { tool: "design_review.sketch_review", status: "completed", input: { draft: 1 } },
                { tool: "design_review.error_tool", status: "error" },
                { tool: "design_review.failed_tool", status: "failed" },
                // Missing nested status falls back to the completed execute part.
                { tool: "design_review.missing_status" },
                { tool: "design_review.still_running", status: "running" },
                { tool: "design_reviewer.tool", status: "completed" },
                { tool: "search.query", status: "completed" },
                { tool: "shell", status: "completed" },
              ],
            },
          },
        },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
      ],
    },
  ]
  expect([...extractUsedMcpServers(messages, servers)].sort()).toEqual(["design_review", "pycharm"])
  expect(extractUsedMcpCallCounts(messages, servers).get("design_review")).toBe(4)
  expect([...extractInvokingMcpServers(messages, servers)]).toEqual(["design_review"])
})

test("Code Mode nested calls clear at compaction and do not double count flat calls", () => {
  const servers = [...realServers, "design_review"]
  const before = [
    {
      type: "assistant",
      content: [
        {
          type: "tool",
          name: "execute",
          state: {
            status: "completed",
            metadata: { toolCalls: [{ tool: "design_review.sketch_review", status: "completed" }] },
          },
        },
        {
          type: "tool",
          name: "execute",
          state: {
            status: "running",
            metadata: { toolCalls: [{ tool: "tts.speak", status: "running" }] },
          },
        },
        { type: "tool", name: "design_review_sketch_review", state: { status: "completed" } },
      ],
    },
  ]
  expect(extractUsedMcpCallCounts(before, servers).get("design_review")).toBe(2)
  expect([...extractInvokingMcpServers(before, servers)]).toEqual(["tts"])

  const compacted = [
    ...before,
    { type: "compaction", status: "completed" },
    {
      type: "assistant",
      content: [
        {
          type: "tool",
          name: "execute",
          state: {
            status: "completed",
            metadata: { toolCalls: [{ tool: "design_review.finalize", status: "completed" }] },
          },
        },
      ],
    },
  ]
  expect([...extractUsedMcpServers(compacted, servers)]).toEqual(["design_review"])
  expect(extractUsedMcpCallCounts(compacted, servers).get("design_review")).toBe(1)
  expect(extractInvokingMcpServers(compacted, servers).size).toBe(0)
})

test("extractInvokingMcpServers tracks active running/streaming/pending real tool parts", () => {
  const messages = [
    { type: "user", content: [{ type: "tool", name: "ide_index_ide_find_symbol", state: { status: "running" } }] },
    {
      type: "assistant",
      content: [
        { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "running" } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "pending" } },
        { type: "tool", name: "websearch_web_search_exa", state: { status: "streaming" } },
        { type: "tool", name: "ide_debugger_start_debug_session", state: { status: "completed" } },
        { type: "tool", name: "tts_speak", state: { status: "error" } },
        { type: "tool", name: "shell", state: { status: "running" } },
        { type: "tool", name: "skill", state: { status: "running", input: { id: "alpha" } } },
        { type: "tool", name: "mcp__alpha__search", state: { status: "streaming" } },
        { type: "text", text: "ide_index_ide_find_symbol" },
      ],
    },
  ]
  expect([...extractInvokingMcpServers(messages, [...realServers, "alpha"])].sort()).toEqual([
    "alpha", "ide_index", "pycharm", "websearch",
  ])
  expect(extractInvokingMcpServers([], realServers).size).toBe(0)
})

test("extractUsedMcpServers tracks settled real tool parts, ignores pending/unknown, and resets at compaction", () => {
  const messages = [
    { type: "user", content: [{ type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } }] },
    {
      type: "assistant",
      content: [
        { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "error" } },
        { type: "tool", name: "websearch_web_search_exa", state: { status: "pending" } },
        { type: "tool", name: "ide_debugger_start_debug_session", state: { status: "running" } },
        { type: "tool", name: "tts_speak", state: { status: "streaming" } },
        { type: "tool", name: "tts_speak_no_state" },
        { type: "tool", name: "tts_speak", state: { status: "unknown" } },
        { type: "tool", name: "shell", state: { status: "completed" } },
        { type: "tool", name: "read", state: { status: "completed" } },
        { type: "tool", name: "mcp__legacy__tool", state: { status: "completed" } },
        { type: "text", text: "ide_index_ide_find_symbol" },
      ],
    },
  ]
  expect([...extractUsedMcpServers(messages, [...realServers, "legacy"])].sort()).toEqual([
    "ide_index", "legacy", "pycharm",
  ])
  expect(extractUsedMcpServers([], realServers).size).toBe(0)

  const compacted = [
    ...messages,
    { type: "compaction", status: "completed" },
    { type: "assistant", content: [{ type: "tool", name: "tts_speak", state: { status: "completed" } }] },
  ]
  expect([...extractUsedMcpServers(compacted, realServers)].sort()).toEqual(["tts"])
  expect(extractInvokingMcpServers(compacted, realServers).size).toBe(0)
})

test("a server can have both an active call and settled history at once", () => {
  const mixed = [{
    type: "assistant",
    content: [
      { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "completed" } },
      { type: "tool", name: "ide_index_ide_file_structure", state: { status: "streaming" } },
    ],
  }]
  expect([...extractInvokingMcpServers(mixed, realServers)]).toEqual(["ide_index"])
  expect([...extractUsedMcpServers(mixed, realServers)]).toEqual(["ide_index"])
})

test("extractSubagentSessionIDs reads direct subagent metadata and content text fallback", () => {
  const messages = [
    {
      type: "assistant",
      content: [
        { type: "tool", name: "subagent", state: { status: "running", metadata: { sessionID: "ses_child_a" } } },
        {
          type: "tool",
          name: "subagent",
          state: {
            status: "completed",
            metadata: {},
            content: [
              { type: "text", text: "The subagent is working in the background (sessionID: ses_child_b)" },
              { type: "text", text: 'sessionID="ses_child_c"' },
              "sessionID=ses_child_d",
            ],
          },
        },
        { type: "todo", name: "subagent", state: { metadata: { sessionID: "ses_wrong_part" } } },
        { type: "tool", name: "shell", state: { metadata: { sessionID: "ses_not_subagent" } } },
        { type: "tool", name: "subagent", state: { metadata: {} } },
        { type: "tool", name: "subagent" },
        { type: "tool", name: "subagent", state: { content: [{ type: "text", text: "sessionID: not_a_session" }, null] } },
        { type: "text", text: "sessionID: ses_not_a_tool_fallback" },
      ],
    },
    null,
    "malformed",
  ]
  expect([...extractSubagentSessionIDs(messages)].sort()).toEqual([
    "ses_child_a", "ses_child_b", "ses_child_c", "ses_child_d",
  ])
  expect(extractSubagentSessionIDs([]).size).toBe(0)
})

test("per-session MCP counts aggregate independently across compaction boundaries", () => {
  const parent = [
    {
      type: "assistant",
      content: [
        { type: "tool", name: "ide_index_ide_find_symbol", state: { status: "running" } },
        { type: "tool", name: "websearch_web_search_exa", state: { status: "completed" } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
      ],
    },
  ]
  const childA = [
    {
      type: "assistant",
      content: [
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
        { type: "tool", name: "ide_index_ide_file_structure", state: { status: "streaming" } },
      ],
    },
    { type: "compaction", status: "completed" },
    {
      type: "assistant",
      content: [
        { type: "tool", name: "tts_speak", state: { status: "completed" } },
        { type: "tool", name: "websearch_web_search_exa", state: { status: "running" } },
      ],
    },
  ]
  const childB = [
    {
      type: "assistant",
      content: [
        { type: "tool", name: "websearch_web_search_exa", state: { status: "completed" } },
        { type: "tool", name: "pycharm_get_python_environment", state: { status: "completed" } },
      ],
    },
  ]
  const sessions = [parent, childA, childB]
  const sorted = (counts: Map<string, number>) => [...counts].sort(([a], [b]) => a.localeCompare(b))

  const used = aggregateMcpCallCounts(sessions.map((messages) => extractUsedMcpCallCounts(messages, realServers)))
  expect(sorted(used)).toEqual([["pycharm", 2], ["tts", 1], ["websearch", 2]])

  const invoking = aggregateMcpCallCounts(sessions.map((messages) => extractInvokingMcpCallCounts(messages, realServers)))
  expect(sorted(invoking)).toEqual([["ide_index", 1], ["websearch", 1]])

  // Naively concatenating would let childA's compaction erase the parent's own calls.
  const naive = extractUsedMcpCallCounts(sessions.flat(), realServers)
  expect(naive.get("pycharm")).toBe(1)
  expect(naive.get("websearch")).toBe(1)
  expect(extractInvokingMcpCallCounts(sessions.flat(), realServers).has("ide_index")).toBe(false)
})

test("isMcpErrorStatus treats failed and needs_auth as errors and all other statuses as non-errors", () => {
  expect(isMcpErrorStatus("failed")).toBe(true)
  expect(isMcpErrorStatus("needs_auth")).toBe(true)
  for (const status of ["connected", "disabled", "pending", "", undefined]) {
    expect(isMcpErrorStatus(status)).toBe(false)
  }
})

test("prioritizeMcpErrors stably pins failed/needs_auth first and restores original order after recovery", () => {
  const servers = [
    { name: "alpha", status: { status: "connected" } },
    { name: "ide_debugger", status: { status: "failed", error: "boom" } },
    { name: "gamma", status: { status: "connected" } },
    { name: "auth", status: { status: "needs_auth", error: "login" } },
    { name: "delta", status: { status: "disabled" } },
    { name: "epsilon", status: { status: "pending" } },
    { name: "bare" },
  ]
  const before = servers.map((server) => server.name)
  const pinned = prioritizeMcpErrors(servers)
  expect(pinned.map((server) => server.name)).toEqual([
    "ide_debugger", "auth", "alpha", "gamma", "delta", "epsilon", "bare",
  ])
  // Stable partition: inputs are untouched and a new array is returned.
  expect(servers.map((server) => server.name)).toEqual(before)
  expect(pinned).not.toBe(servers)

  const recovered = servers.map((server) => server.status?.status === "failed" || server.status?.status === "needs_auth"
    ? { ...server, status: { status: "connected" } }
    : server)
  expect(prioritizeMcpErrors(recovered).map((server) => server.name)).toEqual(before)
  expect(prioritizeMcpErrors([])).toEqual([])
})
