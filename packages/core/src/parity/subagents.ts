import type { ParityAgentConfig } from "./types.js"
import { evaluate } from "./permissions.js"

export interface SubagentDeps {
  readonly invoke: (
    prompt: string,
    options: { readonly agent: ParityAgentConfig; readonly depth: number; readonly parentSessionID?: string },
  ) => Promise<string>
  readonly maxDepth?: number
  readonly parentSessionID?: string
  readonly canRun?: (agent: ParityAgentConfig, prompt: string) => boolean
}

export interface SubagentResult {
  readonly name: string
  readonly output: string
  readonly depth: number
}

const BUILT_INS: readonly ParityAgentConfig[] = [
  {
    name: "review",
    description: "Review changes for correctness, security and maintainability",
    mode: "plan",
    tools: ["read", "glob", "grep", "git_diff", "git_log", "web_search"],
    permissions: [{ tools: ["write", "edit", "bash", "shell", "exec"], action: "deny", reason: "review is read-only" }],
    prompt: "You are @review. Inspect the diff and relevant code. Report concrete issues with file and line references, ranked by severity. Do not modify files.",
  },
  {
    name: "test",
    description: "Create and run tests",
    mode: "build",
    tools: ["read", "write", "edit", "bash", "glob", "grep"],
    prompt: "You are @test. Inspect the code, add or run focused tests, and report results. Do not make unrelated changes.",
  },
  {
    name: "docs",
    description: "Write and update documentation",
    mode: "build",
    tools: ["read", "write", "edit", "glob", "grep"],
    prompt: "You are @docs. Update documentation to match the code. Keep changes factual and consistent with the existing style.",
  },
  {
    name: "general",
    description: "General purpose agent with full tool access",
    mode: "build",
    prompt: "You are @general. Complete the assigned task using the available tools and report a concise summary.",
  },
]

export function resolveAgents(custom: readonly ParityAgentConfig[] = []): readonly ParityAgentConfig[] {
  const byName = new Map(BUILT_INS.map((agent) => [agent.name, agent]))
  for (const agent of custom) byName.set(agent.name, agent)
  return [...byName.values()]
}

export function getAgent(name: string, custom: readonly ParityAgentConfig[] = []): ParityAgentConfig | undefined {
  return resolveAgents(custom).find((agent) => agent.name === name)
}

export async function runSubagent(
  agent: ParityAgentConfig,
  prompt: string,
  deps: SubagentDeps,
  depth = 0,
): Promise<SubagentResult> {
  const maxDepth = deps.maxDepth ?? 2
  if (depth > maxDepth) throw new Error(`subagent depth limit exceeded: ${agent.name}`)
  if (deps.canRun && !deps.canRun(agent, prompt)) throw new Error(`agent not allowed to run: ${agent.name}`)
  const output = await deps.invoke(prompt, {
    agent,
    depth,
    parentSessionID: deps.parentSessionID,
  })
  return { name: agent.name, output, depth }
}

export async function runSubagents(
  requests: readonly { agent: ParityAgentConfig; prompt: string }[],
  deps: SubagentDeps,
  concurrency = 2,
): Promise<SubagentResult[]> {
  const results: SubagentResult[] = []
  let next = 0
  const workers = Array.from({ length: Math.max(1, Math.min(concurrency, requests.length)) }, async () => {
    while (next < requests.length) {
      const request = requests[next++]
      if (!request) continue
      results.push(await runSubagent(request.agent, request.prompt, deps))
    }
  })
  await Promise.all(workers)
  return results
}

export function agentTool(
  agents: readonly ParityAgentConfig[],
  deps: SubagentDeps,
): {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  execute: (input: { agent: string; prompt: string }, context: { root?: string }) => Promise<unknown>
} {
  return {
    name: "agent",
    description: "Run a named subagent (@review, @test, @docs, @general or a configured agent).",
    inputSchema: {
      type: "object",
      properties: {
        agent: { type: "string" },
        prompt: { type: "string" },
      },
      required: ["agent", "prompt"],
      additionalProperties: false,
    },
    execute: async (input, _context) => {
      const agent = agents.find((item) => item.name === input.agent)
      if (!agent) throw new Error(`unknown agent: ${input.agent}`)
      const rules = agent.permissions ?? []
      const decision = evaluate({ tool: "agent", input: { prompt: input.prompt } }, "default", rules)
      if (decision.action === "deny") throw new Error(decision.reason)
      const result = await runSubagent(agent, input.prompt, deps)
      return `${result.name}:\n${result.output}`
    },
  }
}