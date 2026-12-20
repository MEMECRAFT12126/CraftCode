import { describe, expect, test } from "bun:test"
import { applyRules, evaluate } from "./permissions.js"

const call = (tool: string, input: Record<string, unknown> = {}) => ({ tool, input })

describe("permission modes", () => {
  test("default asks for edits and commands", () => {
    expect(evaluate(call("write", { path: "a.ts" }), "default").action).toBe("ask")
    expect(evaluate(call("bash", { command: "ls" }), "default").action).toBe("ask")
    expect(evaluate(call("read", { path: "a.ts" }), "default").action).toBe("allow")
  })

  test("acceptEdits allows edits but asks for commands", () => {
    expect(evaluate(call("edit", { path: "a.ts" }), "acceptEdits").action).toBe("allow")
    expect(evaluate(call("bash", { command: "ls" }), "acceptEdits").action).toBe("ask")
  })

  test("plan denies edits and commands but allows reads", () => {
    expect(evaluate(call("write", { path: "a.ts" }), "plan").action).toBe("deny")
    expect(evaluate(call("bash", { command: "ls" }), "plan").action).toBe("deny")
    expect(evaluate(call("grep", { pattern: "x" }), "plan").action).toBe("allow")
  })

  test("bypass allows everything unless a rule denies", () => {
    expect(evaluate(call("bash", { command: "rm -rf /" }), "bypass").action).toBe("allow")
    const deny = [{ tool: "bash", action: "deny" as const, reason: "never" }]
    expect(applyRules(call("bash", {}), "bypass", deny).action).toBe("deny")
  })

  test("rules can scope by path and tool", () => {
    const rules = [{ tool: "write", paths: ["src/**"], action: "allow" as const }]
    expect(evaluate(call("write", { path: "src/a.ts" }), "default", rules).action).toBe("allow")
    expect(evaluate(call("write", { path: "tmp/a.ts" }), "default", rules).action).toBe("ask")
  })

  test("explicit deny beats bypass", () => {
    const rules = [{ tools: ["delete"], action: "deny" as const, reason: "protected" }]
    expect(applyRules(call("delete", { path: "a" }), "bypass", rules).action).toBe("deny")
  })
})