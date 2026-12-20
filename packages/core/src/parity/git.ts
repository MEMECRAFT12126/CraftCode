import { spawnSync } from "node:child_process"
import { resolve } from "node:path"

export interface GitResult {
  readonly stdout: string
  readonly stderr: string
  readonly code: number
}

export interface GitOptions {
  readonly cwd?: string
  readonly allowFailure?: boolean
}

export function git(root: string, args: readonly string[], options: GitOptions = {}): GitResult {
  const result = spawnSync("git", args, {
    cwd: options.cwd ?? root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  })
  const output = {
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    code: result.status ?? 1,
  }
  if (output.code !== 0 && !options.allowFailure) {
    throw new Error(`git ${args.join(" ")} failed (${output.code}): ${output.stderr || output.stdout}`)
  }
  return output
}

export interface StatusEntry {
  readonly status: string
  readonly path: string
}

export function status(root: string): readonly StatusEntry[] {
  return git(root, ["status", "--porcelain"]).stdout
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => ({ status: line.slice(0, 2), path: line.slice(3) }))
}

export function commit(root: string, message: string, files: readonly string[] = []): string {
  if (files.length > 0) git(root, ["add", "--", ...files])
  else git(root, ["add", "-A"])
  git(root, ["-c", "user.name=CraftCode", "-c", "user.email=craftcode@localhost", "commit", "-m", message])
  return git(root, ["log", "-1", "--pretty=%H"]).stdout.trim()
}

export function branch(root: string, name: string, base?: string): string {
  git(root, base ? ["checkout", "-b", name, base] : ["checkout", "-b", name])
  return name
}

export interface WorktreeOptions {
  readonly path: string
  readonly branch?: string
  readonly base?: string
}

export function worktree(root: string, options: WorktreeOptions): string {
  const branch = options.branch ?? `craftcode/${Date.now().toString(36)}`
  git(root, ["worktree", "add", "-b", branch, options.path, ...(options.base ? [options.base] : [])])
  return options.path
}

export interface PullRequestInput {
  readonly title: string
  readonly body?: string
  readonly base?: string
  readonly head?: string
}

export function pullRequestArgs(input: PullRequestInput): readonly string[] {
  return [
    "pr",
    "create",
    "--title",
    input.title,
    ...(input.body ? ["--body", input.body] : []),
    ...(input.base ? ["--base", input.base] : []),
    ...(input.head ? ["--head", input.head] : []),
  ]
}

export function createPullRequest(root: string, input: PullRequestInput): GitResult {
  return git(root, ["gh", ...pullRequestArgs(input)], { allowFailure: true })
}

export function diff(root: string, args: readonly string[] = []): string {
  return git(root, ["diff", "--no-ext-diff", ...args]).stdout
}

export function recentCommits(root: string, limit = 10): readonly { hash: string; subject: string }[] {
  return git(root, ["log", `-n${String(limit)}`, "--pretty=%H%x09%s"])
    .stdout.split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const [hash, ...rest] = line.split("\t")
      return { hash: hash ?? "", subject: rest.join("\t") }
    })
}

export const gitTools = {
  git_status: {
    description: "Show working tree status",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async (_input: unknown, context: { root: string }) => status(context.root),
  },
  git_diff: {
    description: "Show workspace diffs",
    inputSchema: {
      type: "object",
      properties: { staged: { type: "boolean" }, path: { type: "string" } },
      additionalProperties: false,
    },
    execute: async (input: { staged?: boolean; path?: string }, context: { root: string }) =>
      diff(context.root, [...(input.staged ? ["--staged"] : []), ...(input.path ? [input.path] : [])]),
  },
  git_commit: {
    description: "Commit staged or all changes with a message",
    inputSchema: {
      type: "object",
      properties: { message: { type: "string" }, files: { type: "array", items: { type: "string" } } },
      required: ["message"],
      additionalProperties: false,
    },
    execute: async (input: { message: string; files?: string[] }, context: { root: string }) =>
      commit(context.root, input.message, input.files ?? []),
  },
  git_branch: {
    description: "Create and check out a branch",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string" }, base: { type: "string" } },
      required: ["name"],
      additionalProperties: false,
    },
    execute: async (input: { name: string; base?: string }, context: { root: string }) => branch(context.root, input.name, input.base),
  },
  git_worktree: {
    description: "Create a git worktree for a parallel task",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string" }, branch: { type: "string" }, base: { type: "string" } },
      required: ["path"],
      additionalProperties: false,
    },
    execute: async (input: { path: string; branch?: string; base?: string }, context: { root: string }) =>
      worktree(context.root, { path: resolve(context.root, input.path), branch: input.branch, base: input.base }),
  },
  git_pr: {
    description: "Open a pull request with gh",
    inputSchema: {
      type: "object",
      properties: { title: { type: "string" }, body: { type: "string" }, base: { type: "string" }, head: { type: "string" } },
      required: ["title"],
      additionalProperties: false,
    },
    execute: async (input: Parameters<typeof createPullRequest>[1], context: { root: string }) => createPullRequest(context.root, input),
  },
}