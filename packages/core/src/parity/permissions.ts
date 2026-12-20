import type { PermissionDecision, PermissionMode, PermissionRule, ToolCall } from "./types.js"

const EDIT_TOOLS = new Set(["write", "edit", "patch", "apply_patch", "multi_edit", "edit_files", "delete", "move"])
const EXEC_TOOLS = new Set(["bash", "shell", "exec", "task", "background_task"])
const READ_TOOLS = new Set([
  "read",
  "glob",
  "grep",
  "ls",
  "find",
  "web_search",
  "web_fetch",
  "browser",
  "lsp",
  "diagnostics",
  "git_status",
  "git_diff",
  "git_log",
  "git_show",
  "git_branch",
  "git_worktree",
])

export const editTools = EDIT_TOOLS
export const execTools = EXEC_TOOLS

export function isEditTool(tool: string): boolean {
  return EDIT_TOOLS.has(tool)
}

export function isExecTool(tool: string): boolean {
  return EXEC_TOOLS.has(tool)
}

function paths(input: Record<string, unknown>): string[] {
  const result: string[] = []
  for (const key of ["path", "filePath", "file_path", "filename", "pattern"]) {
    const value = input[key]
    if (typeof value === "string") result.push(value)
  }
  return result
}

function matchesPath(path: string, rule: string): boolean {
  if (rule === "**") return true
  if (rule.includes("*")) {
    const pattern = rule
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "\u0000")
      .replace(/\*/g, "[^/]*")
      .replace(/\u0000/g, ".*")
    return new RegExp(`^${pattern}$`).test(path)
  }
  return path === rule || path.startsWith(`${rule}/`)
}

function matchesAny(value: string, rules: readonly string[] | undefined): boolean {
  if (!rules || rules.length === 0) return false
  return rules.some((rule) => matchesPath(value, rule))
}

const READ_ONLY = new Set(["plan", "architect", "debug", "ask"])

export function evaluate(
  call: ToolCall,
  mode: PermissionMode | string,
  rules: readonly PermissionRule[] = [],
): PermissionDecision {
  for (const rule of rules) {
    if (rule.tools && !rule.tools.includes(call.tool)) continue
    if (rule.paths) {
      const candidates = paths(call.input)
      if (candidates.length > 0 && !candidates.some((path) => matchesAny(path, rule.paths))) continue
    }
    return { action: rule.action, reason: rule.reason ?? `matched ${rule.action} rule`, matched: rule.action }
  }
  if (mode === "bypass") return { action: "allow", reason: "bypass mode" }
  if (READ_ONLY.has(mode)) {
    if (isEditTool(call.tool) || isExecTool(call.tool)) {
      return { action: "deny", reason: `${mode} mode is read-only`, matched: mode }
    }
    return { action: "allow", reason: `${mode} mode read-only` }
  }
  if (mode === "acceptEdits") {
    if (isEditTool(call.tool)) return { action: "allow", reason: "acceptEdits auto-approves edits" }
    if (isExecTool(call.tool)) return { action: "ask", reason: "acceptEdits requires approval for commands" }
    return { action: "allow", reason: "acceptEdits" }
  }
  if (READ_TOOLS.has(call.tool)) return { action: "allow", reason: "read-only tool" }
  if (isEditTool(call.tool)) return { action: "ask", reason: "file modification requires approval" }
  if (isExecTool(call.tool)) return { action: "ask", reason: "command execution requires approval" }
  return { action: "ask", reason: "tool requires approval" }
}

export function applyRules(
  call: ToolCall,
  mode: PermissionMode,
  rules: readonly PermissionRule[],
): PermissionDecision {
  const decision = evaluate(call, mode, rules)
  const explicitDeny = rules.find(
    (rule) =>
      rule.action === "deny" &&
      (!rule.tools || rule.tools.includes(call.tool)) &&
      (!rule.paths || paths(call.input).some((path) => matchesAny(path, rule.paths))),
  )
  if (explicitDeny) return { action: "deny", reason: explicitDeny.reason ?? "explicit deny", matched: "deny" }
  return decision
}

export function allowedTools(
  mode: PermissionMode,
  rules: readonly PermissionRule[] = [],
): Set<string> | undefined {
  if (mode === "bypass") return undefined
  if (mode === "plan") {
    const denied = new Set<string>()
    for (const rule of rules) {
      if (rule.action !== "deny" || !rule.tools) continue
      for (const tool of rule.tools) denied.add(tool)
    }
    for (const tool of EDIT_TOOLS) denied.add(tool)
    for (const tool of EXEC_TOOLS) denied.add(tool)
    return denied
  }
  return undefined
}