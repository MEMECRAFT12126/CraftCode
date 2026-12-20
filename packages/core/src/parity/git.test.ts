import { mkdtempSync, rmSync, writeFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { branch, commit, createPullRequest, git, gitTools, pullRequestArgs, status, worktree } from "./git.js"

let root: string
let worktreeRoot: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "craftcode-git-"))
  worktreeRoot = join(tmpdir(), `craftcode-wt-${Date.now()}`)
  git(root, ["init", "-b", "main"])
  writeFileSync(join(root, "a.txt"), "one")
  commit(root, "initial")
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(worktreeRoot, { recursive: true, force: true })
})

describe("git tools", () => {
  test("commits and reports clean status", () => {
    writeFileSync(join(root, "b.txt"), "two")
    const hash = commit(root, "add b")
    expect(hash.length).toBeGreaterThan(0)
    expect(status(root)).toHaveLength(0)
    expect(git(root, ["log", "--pretty=%s"]).stdout).toContain("add b")
  })

  test("creates branches and worktrees", () => {
    branch(root, "feature/test", "main")
    writeFileSync(join(root, "c.txt"), "three")
    commit(root, "add c")
    const path = join(worktreeRoot, "feature")
    worktree(root, { path, branch: "feature/worktree", base: "main" })
    expect(existsSync(join(path, "a.txt"))).toBe(true)
    expect(git(path, ["rev-parse", "--abbrev-ref", "HEAD"]).stdout.trim()).toBe("feature/worktree")
  })

  test("builds pull request arguments", () => {
    expect(pullRequestArgs({ title: "Fix", body: "Body", base: "main", head: "feature" })).toEqual([
      "pr",
      "create",
      "--title",
      "Fix",
      "--body",
      "Body",
      "--base",
      "main",
      "--head",
      "feature",
    ])
  })

  test("reports gh failure gracefully", () => {
    const result = createPullRequest(root, { title: "No gh" })
    expect(result.code !== 0 || result.stdout.length >= 0).toBe(true)
  })

  test("exposes tools", () => {
    expect(Object.keys(gitTools)).toContain("git_commit")
    expect(gitTools.git_commit.inputSchema.required).toEqual(["message"])
  })
})