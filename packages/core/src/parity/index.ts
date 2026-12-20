import { join } from "node:path"
import { loadParityConfig } from "./config.js"
import { createMcpTools, type McpSession, type McpToolContext, type McpToolDefinition } from "./mcp.js"
import { parallelEditTool } from "./parallel-edit.js"
import { agentTool, resolveAgents, type SubagentDeps } from "./subagents.js"
import { webSearchTool } from "./websearch.js"
import { imageTool } from "./images.js"
import { gitTools } from "./git.js"
import { browserTools } from "./browser.js"
import { CheckpointStore } from "./checkpoints.js"
import { SessionCatalog } from "./sessions.js"
import { TaskQueue } from "./tasks.js"
import { MemoryBank } from "./memory.js"
import { Telemetry } from "./telemetry.js"
import { evaluate } from "./permissions.js"
import { resolveModes, type Mode } from "./modes.js"
import { OllamaClient } from "./ollama.js"
import type { ParityConfig, PermissionDecision } from "./types.js"

export interface ParityToolContext {
  readonly root: string
  readonly sessionID?: string
  readonly signal?: AbortSignal
  readonly approve?: (tool: string, input: unknown) => Promise<boolean>
}

export interface ParityTool {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly execute: (input: unknown, context: ParityToolContext) => Promise<unknown>
}

export interface ParityRuntimeOptions {
  readonly config?: ParityConfig
  readonly approve?: (tool: string, input: unknown) => Promise<boolean>
  readonly subagentInvoke?: SubagentDeps["invoke"]
  readonly ollama?: ConstructorParameters<typeof OllamaClient>[0]
}

export interface ParityRuntime {
  readonly config: ParityConfig
  readonly tools: readonly ParityTool[]
  readonly modes: readonly Mode[]
  readonly checkpoints: CheckpointStore
  readonly sessions: SessionCatalog
  readonly tasks: TaskQueue
  readonly memory: MemoryBank
  readonly telemetry: Telemetry
  readonly ollama: OllamaClient
  readonly permissions: {
    readonly check: (tool: string, input: Record<string, unknown>, mode?: string) => PermissionDecision
  }
  readonly close: () => Promise<void>
}

async function mcpTools(config: ParityConfig, approve: (tool: string, input: unknown) => Promise<boolean>): Promise<McpSession> {
  return createMcpTools(config.mcp ?? { servers: {}, tools: {} }, { approve })
}

function toParityTools(definitions: readonly McpToolDefinition[], root: string): readonly ParityTool[] {
  return definitions.map((definition) => ({
    name: definition.name,
    description: definition.description,
    inputSchema: definition.inputSchema,
    execute: async (input: unknown, context: ParityToolContext) => {
      const approve = context.approve ?? (async () => true)
      const mcpContext: McpToolContext = { approve }
      return definition.execute(input, mcpContext)
    },
  }))
}

export async function createParity(root: string, options: ParityRuntimeOptions = {}): Promise<ParityRuntime> {
  const config = options.config ?? loadParityConfig(root)
  const approve =
    options.approve ??
    (async (tool: string, input: unknown) => {
      void tool
      void input
      return false
    })
  const mcp = await mcpTools(config, approve)
  const modes = resolveModes(config.modes)
  const agents = resolveAgents(config.agents)
  const subagentInvoke =
    options.subagentInvoke ??
    (async () => {
      throw new Error("subagent invocation is not configured for this runtime")
    })
  const deps: SubagentDeps = {
    invoke: subagentInvoke,
    parentSessionID: undefined,
  }
  const tools: ParityTool[] = [
    ...toParityTools(mcp.tools, root),
    {
      name: parallelEditTool.name,
      description: parallelEditTool.description,
      inputSchema: parallelEditTool.inputSchema,
      execute: async (input, context) =>
        parallelEditTool.execute(input as { edits: { path: string; content: string; expectedHash?: string }[] }, { root: context.root }),
    },
    {
      name: "agent",
      description: "Run a named subagent (@review, @test, @docs, @general or a configured agent).",
      inputSchema: {
        type: "object",
        properties: { agent: { type: "string" }, prompt: { type: "string" } },
        required: ["agent", "prompt"],
        additionalProperties: false,
      },
      execute: async (input, context) =>
        agentTool(agents, deps).execute(input as { agent: string; prompt: string }, { root: context.root }),
    },
    {
      name: webSearchTool.name,
      description: webSearchTool.description,
      inputSchema: webSearchTool.inputSchema,
      execute: async (input) => webSearchTool.execute(input as Parameters<typeof webSearchTool.execute>[0]),
    },
    {
      name: imageTool.name,
      description: imageTool.description,
      inputSchema: imageTool.inputSchema,
      execute: async (input) => imageTool.execute(input as Parameters<typeof imageTool.execute>[0]),
    },
    ...Object.entries(gitTools).map(([name, tool]) => ({
      name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      execute: ((input: unknown, context: ParityToolContext) =>
        (tool.execute as (input: unknown, context: { root: string }) => Promise<unknown>)(input, { root: context.root })) as ParityTool["execute"],
    })),
    ...browserTools({}).map((tool) => ({
      ...tool,
      execute: ((input: unknown, context: ParityToolContext) => tool.execute(input, context)) as ParityTool["execute"],
    })),
  ]
  const sessions = new SessionCatalog(join(root, ".craftcode", "craftcode.db"))
  const tasks = new TaskQueue(join(root, ".craftcode", "tasks.db"))
  const memory = new MemoryBank(root)
  const telemetry = new Telemetry(config.telemetry)
  const ollama = new OllamaClient(config.ollama)
  const rules = config.permissions ?? []
  return {
    config,
    tools,
    modes,
    checkpoints: new CheckpointStore(root),
    sessions,
    tasks,
    memory,
    telemetry,
    ollama,
    permissions: {
      check: (tool, input, mode = "default") => evaluate({ tool, input }, mode, rules),
    },
    close: async () => {
      await mcp.close()
      sessions.close()
      tasks.close()
    },
  }
}

export { loadParityConfig, loadMcpConfig, writeJsonFile } from "./config.js"
export { createCheckpoint, restoreCheckpoint, listCheckpoints } from "./checkpoints.js"
export { SessionCatalog } from "./sessions.js"
export { TaskQueue } from "./tasks.js"
export { MemoryBank } from "./memory.js"
export { evaluate } from "./permissions.js"
export { getMode, resolveModes } from "./modes.js"
export { runSubagent } from "./subagents.js"
export { OllamaClient } from "./ollama.js"
export { Telemetry } from "./telemetry.js"
export type { ParityConfig, PermissionMode, SessionRecord, TaskRecord, CheckpointRecord } from "./types.js"