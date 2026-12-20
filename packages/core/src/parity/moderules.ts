import { existsSync } from "node:fs"
import { join } from "node:path"
import { craftcodeDir, readJsonIfExists } from "./config.js"
import type { PermissionRule, ToolCall } from "./types.js"
import { evaluate } from "./permissions.js"

export interface ModeRules {
  readonly mode: string
  readonly rules: readonly PermissionRule[]
  readonly tools?: readonly string[]
  readonly denyTools?: readonly string[]
}

export interface ModeRulesConfig {
  readonly [mode: string]: Omit<ModeRules, "mode">
}

export function loadModeRules(root: string): ModeRulesConfig {
  const path = join(craftcodeDir(root), "mode-rules.json")
  if (!existsSync(path)) return {}
  const parsed = readJsonIfExists<ModeRulesConfig>(path, {})
  for (const [mode, value] of Object.entries(parsed)) {
    if (!value || (!Array.isArray(value.rules) && !value.denyTools && !value.tools)) {
      throw new Error(`${path}: mode "${mode}" needs rules or tool restrictions`)
    }
  }
  return parsed
}

export function rulesForMode(config: ModeRulesConfig, mode: string, base: readonly PermissionRule[] = []): readonly PermissionRule[] {
  const override = config[mode]
  return [...base, ...(override?.rules ?? [])]
}

export function evaluateMode(
  call: ToolCall,
  mode: string,
  base: readonly PermissionRule[],
  config: ModeRulesConfig,
): ReturnType<typeof evaluate> {
  const override = config[mode]
  const rules = rulesForMode(config, mode, base)
  if (override?.denyTools?.includes(call.tool)) {
    return { action: "deny", reason: `${mode} mode tool restriction`, matched: mode }
  }
  if (override?.tools && !override.tools.includes(call.tool)) {
    return { action: "deny", reason: `${mode} mode does not allow this tool`, matched: mode }
  }
  return evaluate(call, mode, rules)
}