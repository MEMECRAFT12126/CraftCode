import { describe, expect, test } from "bun:test"
import { agentTool, resolveAgents, runSubagent, runSubagents } from "./subagents.js"

describe("subagents", () => {
  test("resolves built-ins and custom overrides", () => {
    const agents = resolveAgents([{ name: "review", prompt: "Custom review" }])
    expect(agents.map((agent) => agent.name)).toEqual(["review", "test", "docs", "general"])
    expect(agents[0]!.prompt).toBe("Custom review")
  })

  test("runs a subagent with the configured prompt", async () => {
    const calls: string[] = []
    const result = await runSubagent(
      resolveAgents()[0]!,
      "inspect diff",
      {
        invoke: async (prompt, options) => {
          calls.push(`${options.agent.name}:${prompt}:${options.depth}`)
          return "found one issue"
        },
      },
    )
    expect(result.output).toBe("found one issue")
    expect(result.name).toBe("review")
    expect(calls).toEqual(["review:inspect diff:0"])
  })

  test("enforces depth limits and permission gates", async () => {
    await expect(
      runSubagent(resolveAgents()[0]!, "x", {
        invoke: async () => "ok",
        maxDepth: 0,
      }, 1),
    ).rejects.toThrow("depth limit")
    await expect(
      runSubagent(resolveAgents()[0]!, "x", {
        invoke: async () => "ok",
        canRun: () => false,
      }),
    ).rejects.toThrow("not allowed")
  })

  test("runs multiple subagents", async () => {
    const results = await runSubagents(
      [
        { agent: resolveAgents()[0]!, prompt: "one" },
        { agent: resolveAgents()[2]!, prompt: "two" },
      ],
      { invoke: async (_prompt, options) => options.agent.name },
    )
    expect(results.map((result) => result.name).sort()).toEqual(["docs", "review"])
  })

  test("exposes an agent tool", async () => {
    const tool = agentTool(resolveAgents(), { invoke: async (_prompt, options) => `ran ${options.agent.name}` })
    expect(tool.name).toBe("agent")
    expect(await tool.execute({ agent: "test", prompt: "write tests" }, { root: process.cwd() })).toContain("ran test")
    await expect(tool.execute({ agent: "missing", prompt: "x" }, { root: process.cwd() })).rejects.toThrow("unknown agent")
  })
})