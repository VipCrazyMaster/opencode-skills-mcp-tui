import type { SkillSummary } from "./skill-data"
import type { SkillSourceKind } from "./skill-source"

export type SidebarTab = "mcp" | "skill"

export type DialogPage = "mcp" | "skill" | "filter" | "settings"

export type McpStatusFilter = "all" | "connected" | "pending" | "failed" | "disabled" | "needs_auth"
export type SkillSourceFilter = "all" | "proj" | "user" | "plug" | "core" | "ext"

export interface ManagerFilters {
  mcpStatus: McpStatusFilter
  mcpName: string
  skillSource: SkillSourceFilter
  skillName: string
}

export const DEFAULT_MANAGER_FILTERS: ManagerFilters = {
  mcpStatus: "all",
  mcpName: "",
  skillSource: "all",
  skillName: "",
}

export interface SkillAdminRow extends SkillSummary {
  source: SkillSourceKind
  deletable: boolean
}
