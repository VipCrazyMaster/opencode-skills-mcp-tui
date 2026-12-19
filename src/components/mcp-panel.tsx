/** @jsxImportSource @opentui/solid */

/**
 * MCP sidebar block adapted from OpenCode's built-in `opencode.sidebar.mcp`
 * component (MIT License, Copyright (c) OpenCode contributors).
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 *
 * Differences from upstream: renders inside the skills plugin sidebar, uses an
 * independent `mcpView` storage key, adds the invoking braille animation,
 * keeps a server-row click for dismissing the used marker, reconnects a
 * failed or disabled server by clicking its underlined status label, and
 * opens the native MCP dialog from the gear icon beside the title.
 */

import { For, Show, createMemo } from "solid-js"
import type { Accessor } from "solid-js"
import type { MouseEvent, ThemeMode } from "@opentui/core"
import type { McpServer } from "@opencode/client"
import type { Plugin } from "@opencode/plugin/tui"
import type { ResolvedTheme } from "@opencode/theme/tui"
import { ActivityIndicator } from "./activity-spinner"

const COLLAPSIBLE_SERVER_COUNT = 2

const statusLabel = (status: string) => {
  if (status === "connected") return "Connected"
  if (status === "pending") return "Connecting"
  if (status === "failed") return "Error"
  if (status === "disabled") return "Disabled"
  if (status === "needs_auth") return "Sign in"
  return status
}

export interface McpPanelProps {
  ctx: Plugin.Context
  servers: Accessor<McpServer[]>
  /** Server names with an active (running/streaming) MCP tool call. */
  invoking: Accessor<ReadonlySet<string>>
  /** Server names with a settled (non-running/streaming) MCP tool call in history. */
  used: Accessor<ReadonlySet<string>>
  /** Used server names whose blue star was dismissed by clicking the row in this session. */
  dismissed: Accessor<ReadonlySet<string>>
  onServerClick: (server: McpServer) => void
  /** Called when the status label of an offline (failed or disabled) server is clicked to reconnect. */
  onServerRetry: (server: McpServer) => void
  /** Called when the gear icon beside the title is clicked to open the native MCP dialog. */
  onManageServers: () => void
  theme: Accessor<ResolvedTheme>
  themeMode: Accessor<ThemeMode>
}

export function McpPanel(props: McpPanelProps) {
  // Separate durable key (upstream's `view` is independent, so `mcpView` avoids collisions).
  const [view, mutateView] = props.ctx.storage.store<{ open: boolean }>("mcpView", {
    initial: { open: true },
  })
  const collapsible = () => props.servers().length > COLLAPSIBLE_SERVER_COUNT
  const open = () => !collapsible() || view.open
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff"
  const activeColor = () => props.theme().text.feedback.success.base ?? "#22c55e"
  const activeCount = createMemo(() => props.servers().filter((server) => server.status.status === "connected").length)
  const errorCount = createMemo(() =>
    props.servers().filter((server) => server.status.status === "failed" || server.status.status === "needs_auth").length)
  const collapsedSummary = () => {
    const errors = errorCount()
    return `(${activeCount()} active${errors > 0 ? `, ${errors} error${errors > 1 ? "s" : ""}` : ""})`
  }
  const dotColor = (server: McpServer) => {
    if (props.invoking().has(server.name)) return activeColor()
    switch (server.status.status) {
      case "failed": return props.theme().text.feedback.error.base
      case "needs_auth": return props.theme().text.feedback.warning.base
      case "disabled":
      case "pending": return props.theme().text.muted
      default: return normalColor()
    }
  }
  const nameColor = (server: McpServer) => {
    switch (server.status.status) {
      case "failed": return props.theme().text.feedback.error.base
      case "needs_auth": return props.theme().text.feedback.warning.base
      default: return normalColor()
    }
  }
  const statusColor = (status: string) => {
    if (status === "failed") return props.theme().text.feedback.error.base
    if (status === "needs_auth") return props.theme().text.feedback.warning.base
    return props.theme().text.muted
  }
  const toggle = () => {
    if (!collapsible()) return
    void mutateView((draft) => {
      draft.open = !draft.open
    }).catch((error) => console.error("Failed to persist MCP sidebar state", error))
  }

  return (
    <Show when={props.servers().length > 0}>
      <box flexDirection="column" paddingRight={1}>
        <box
          id="mcp-panel.header"
          width="100%"
          flexDirection="row"
          gap={1}
          onMouseDown={(event) => {
            if (!collapsible()) return
            event.preventDefault()
            event.stopPropagation()
            toggle()
          }}
        >
          <Show when={collapsible()}>
            <text flexShrink={0} fg={normalColor()}>{open() ? "▼" : "▶"}</text>
          </Show>
          <text flexShrink={0} fg={normalColor()}>
            <b>MCP</b>
          </text>
          <text
            id="mcp-panel.manage"
            flexShrink={0}
            fg={props.theme().text.muted}
            onMouseDown={(event) => {
              event.preventDefault()
              event.stopPropagation()
            }}
            onMouseUp={(event: MouseEvent) => {
              if (event.button !== 0) return
              event.preventDefault()
              event.stopPropagation()
              props.onManageServers()
            }}
          >
            ⚙
          </text>
          <Show when={collapsible() && !open()}>
            <text flexShrink={0} fg={props.theme().text.muted}>{collapsedSummary()}</text>
          </Show>
        </box>
        <Show when={open()}>
          <For each={props.servers()}>
            {(server) => {
              const invoking = () => props.invoking().has(server.name)
              const used = () => props.used().has(server.name) && !props.dismissed().has(server.name)
              const retryable = () => server.status.status === "failed" || server.status.status === "disabled"
              const retry = (event: MouseEvent) => {
                if (!retryable()) return
                event.preventDefault()
                event.stopPropagation()
                if (event.button !== 0) return
                props.onServerRetry(server)
              }
              return (
                <box
                  id={`mcp-panel.${server.name}`}
                  width="100%"
                  flexDirection="row"
                  gap={1}
                  minWidth={0}
                  onMouseUp={(event: MouseEvent) => {
                    if (event.button !== 0 && event.button !== 1 && event.button !== 2) return
                    event.preventDefault()
                    event.stopPropagation()
                    props.onServerClick(server)
                  }}
                >
                  <ActivityIndicator
                    active={invoking}
                    used={used}
                    color={() => invoking() ? activeColor() : dotColor(server)}
                  />
                  <text
                    flexGrow={1}
                    minWidth={0}
                    height={1}
                    flexShrink={1}
                    wrapMode="none"
                    truncate
                    fg={nameColor(server)}
                  >
                    <b>{server.name}</b>
                  </text>
                  <text
                    id={`mcp-panel.${server.name}.status`}
                    wrapMode="none"
                    flexShrink={0}
                    fg={statusColor(server.status.status)}
                    onMouseUp={retryable() ? retry : undefined}
                  >
                    <Show when={retryable()} fallback={statusLabel(server.status.status)}>
                      <u>{statusLabel(server.status.status)}</u>
                    </Show>
                  </text>
                </box>
              )
            }}
          </For>
        </Show>
      </box>
    </Show>
  )
}
