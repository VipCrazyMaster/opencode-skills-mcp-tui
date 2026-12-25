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
 * Differences from upstream: renders as the MCP content area of the merged
 * MCP/SKILL sidebar bar (`SkillsMcpBar`) with no inner header, fold toggle or
 * gear, shows an empty message when no server is configured, adds the
 * invoking braille animation, keeps a server-row click for dismissing the used
 * marker, and reconnects a failed or disabled server by clicking its
 * underlined status label.
 */

import { For, Show } from "solid-js"
import type { Accessor } from "solid-js"
import type { MouseEvent, ThemeMode } from "@opentui/core"
import type { McpServer } from "@opencode/client"
import type { ResolvedTheme } from "@opencode/theme/tui"
import { ActivityIndicator } from "./activity-spinner"

const statusLabel = (status: string) => {
  if (status === "connected") return "Connected"
  if (status === "pending") return "Connecting"
  if (status === "failed") return "Error"
  if (status === "disabled") return "Disabled"
  if (status === "needs_auth") return "Sign in"
  return status
}

export interface McpPanelProps {
  servers: Accessor<McpServer[]>
  /** Server names with an active (running/streaming) MCP tool call. */
  invoking: Accessor<ReadonlySet<string>>
  /** Server names with a settled (non-running/streaming) MCP tool call in history. */
  used: Accessor<ReadonlySet<string>>
  /** Used server names whose blue used-marker bullet was dismissed by clicking the row in this session. */
  dismissed: Accessor<ReadonlySet<string>>
  onServerClick: (server: McpServer) => void
  /** Called when the status label of an offline (failed or disabled) server is clicked to reconnect. */
  onServerRetry: (server: McpServer) => void
  theme: Accessor<ResolvedTheme>
  themeMode: Accessor<ThemeMode>
}

export function McpPanel(props: McpPanelProps) {
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff"
  const activeColor = () => props.theme().text.feedback.success.base ?? "#22c55e"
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

  return (
    <box flexDirection="column" width="100%">
      <Show
        when={props.servers().length > 0}
        fallback={
          <text id="mcp-panel.empty" width="100%" height={1} wrapMode="none" truncate fg={props.theme().text.muted}>
            No MCP servers configured
          </text>
        }
      >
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
  )
}
