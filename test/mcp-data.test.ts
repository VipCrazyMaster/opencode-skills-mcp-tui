import { expect, test } from "bun:test"
import { extractInvokingMcpServers, extractUsedMcpServers, mcpToolServerName } from "../src/mcp-data"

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
