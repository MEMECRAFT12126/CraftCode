import type { ParityModeConfig, PermissionRule } from "./types.js"

export interface Mode {
  readonly name: string
  readonly description: string
  readonly prompt: string
  readonly tools?: readonly string[]
  readonly denyTools?: readonly string[]
  readonly permissions?: readonly PermissionRule[]
}

const BUILT_IN: readonly Mode[] = [
  {
    name: "build",
    description: "Implement changes with full tool access",
    prompt: "You are in build mode. Make the requested changes, verify them, and summarize the result.",
  },
  {
    name: "plan",
    description: "Read-only planning and analysis",
    prompt: "You are in plan mode. Analyze the codebase and produce a plan. Do not edit files or run commands.",
    denyTools: ["write", "edit", "patch", "apply_patch", "multi_edit", "edit_files", "bash", "shell", "exec", "task", "background_task"],
  },
  {
    name: "architect",
    description: "Read-only architecture and design analysis",
    prompt: "You are in architect mode. Analyze the system, propose an architecture, and identify trade-offs. Do not modify files.",
    tools: ["read", "glob", "grep", "web_search", "web_fetch", "git_status", "git_diff", "git_log", "git_show"],
    denyTools: ["write", "edit", "patch", "apply_patch", "multi_edit", "edit_files", "bash", "shell", "exec", "task", "background_task"],
  },
  {
    name: "debug",
    description: "Read-only diagnosis using logs, tests and diagnostics",
    prompt: "You are in debug mode. Inspect logs, run read-only diagnostics and isolate the cause. Do not modify files unless the user explicitly asks in a follow-up.",
    tools: ["read", "grep", "glob", "lsp", "diagnostics", "git_diff", "git_log", "web_search"],
    denyTools: ["write", "edit", "patch", "apply_patch", "multi_edit", "edit_files", "bash", "shell", "exec", "task", "background_task"],
  },
  {
    name: "ask",
    description: "Answer questions without changing the workspace",
    prompt: "You are in ask mode. Answer the user's question using repository context. Do not edit files or execute commands.",
    denyTools: ["write", "edit", "patch", "apply_patch", "multi_edit", "edit_files", "bash", "shell", "exec", "task", "background_task"],
  },
]

export function resolveModes(custom: readonly ParityModeConfig[] = []): readonly Mode[] {
  const byName = new Map(BUILT_IN.map((mode) => [mode.name, mode]))
  for (const mode of custom) {
    byName.set(mode.name, {
      name: mode.name,
      description: mode.description ?? `Custom mode ${mode.name}`,
      prompt: mode.prompt ?? `You are in ${mode.name} mode.`,
      tools: mode.tools,
      denyTools: mode.denyTools,
      permissions: mode.permissions,
    })
  }
  return [...byName.values()]
}

export function getMode(name: string, custom: readonly ParityModeConfig[] = []): Mode {
  return resolveModes(custom).find((mode) => mode.name === name) ?? BUILT_IN[0]!
}

export function modePrompt(mode: Mode): string {
  return `${mode.prompt}\n\nMode: ${mode.name}. ${mode.description}`
}

export function isReadOnlyMode(name: string): boolean {
  return name === "plan" || name === "architect" || name === "debug" || name === "ask"
}