import { spawn } from "node:child_process"
import type { ParityHooksConfig, ParityHook } from "./types.js"

export interface HookContext {
  readonly event: string
  readonly tool?: string
  readonly input?: unknown
  readonly output?: unknown
  readonly sessionID?: string
  readonly cwd?: string
  readonly env?: Record<string, string>
}

export interface HookResult {
  readonly hook: ParityHook
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
  readonly ok: boolean
}

function matches(hook: ParityHook, context: HookContext): boolean {
  if (!hook.matcher) return true
  const value = context.tool ?? context.event
  try {
    return new RegExp(hook.matcher).test(value)
  } catch {
    return value === hook.matcher
  }
}

export async function runHook(
  hook: ParityHook,
  context: HookContext,
  cwd: string,
): Promise<HookResult> {
  const env: Record<string, string> = {
    ...process.env,
    ...context.env,
    CRAFTCODE_EVENT: context.event,
    CRAFTCODE_CWD: context.cwd ?? cwd,
    CRAFTCODE_INPUT: context.input === undefined ? "" : JSON.stringify(context.input),
    CRAFTCODE_OUTPUT: context.output === undefined ? "" : JSON.stringify(context.output),
  }
  if (context.tool) env.CRAFTCODE_TOOL = context.tool
  if (context.sessionID) env.CRAFTCODE_SESSION_ID = context.sessionID
  const child = spawn(hook.command, {
    cwd: context.cwd ?? cwd,
    shell: true,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  })
  let stdout = ""
  let stderr = ""
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString()
  })
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString()
  })
  const code = await new Promise<number | null>((resolve) => {
    const timer = setTimeout(
      () => child.kill(),
      hook.timeoutMs ?? 30_000,
    )
    child.once("exit", (exitCode) => {
      clearTimeout(timer)
      resolve(exitCode)
    })
  })
  return { hook, code, stdout, stderr, ok: code === 0 }
}

export async function dispatchHooks(
  hooks: ParityHooksConfig,
  event: string,
  context: Omit<HookContext, "event">,
  cwd: string,
): Promise<readonly HookResult[]> {
  const results: HookResult[] = []
  for (const hook of hooks[event] ?? []) {
    if (!matches(hook, { event, ...context })) continue
    const result = await runHook(hook, { event, ...context }, cwd)
    results.push(result)
    if (hook.failOnError && !result.ok) {
      throw new Error(`hook failed (${event}): ${hook.command}\n${result.stderr}`)
    }
  }
  return results
}