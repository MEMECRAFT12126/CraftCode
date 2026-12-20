# Agent Parity

CraftCode adds agent-parity features on `feature/agent-parity` without changing `main`. The implementation lives in `packages/core/src/parity` and is exposed through the `craftcode parity` CLI command and a typed runtime (`createParity`) for the TUI, desktop and SDK.

The design is incremental: each feature is a tested module, config-driven, and safe to enable independently. MCP, hooks, subagents and mode rules are opt-in through `.craftcode/`.

## Features

### Phase 1 — critical

1. **MCP client (stdio + SSE)** — `.craftcode/mcp.json` supports command/args/env/cwd servers and URL/SSE servers. Tools are namespaced `mcp__<server>__<tool>`, exposed to the agent, and approval is configurable per tool (`allow`, `ask`, `deny`).
2. **Checkpoints / rewind** — a full workspace snapshot (or explicit files) is stored before edits, including files that did not exist. `parity checkpoints list` and `parity checkpoints rewind <id>` restore or remove added files. The same primitives back per-step snapshots.
3. **Persistent sessions** — SQLite catalog at `.craftcode/craftcode.db` with transcript JSONL, summaries, metadata and parent links. `parity sessions list|resume|delete`.
4. **Custom slash commands** — `.craftcode/commands/*.md` with frontmatter and `$ARGUMENTS`, `$1`…`$9`, `${N}` expansion.
5. **Tool approval modes** — `default`, `acceptEdits`, `plan`, `bypass`, plus per-tool/path rules and per-mode allow/deny lists. Read-only modes (`plan`, `architect`, `debug`, `ask`) deny edits and commands.
6. **Automatic context compaction** — token estimation, threshold/reserve budget, first-user-goal preservation, recent-message retention, and a pluggable summarizer. `autoCompact` decides when to run.
7. **Multi-platform builds** — CI runs on Linux x64/arm64 and macOS arm64/x64, builds core/CLI/desktop, and packages desktop artifacts.
8. **LSP diagnostics** — stdio LSP client with Content-Length framing, document synchronization, diagnostics cache and post-edit analysis. `analyzeAfterEdits` returns formatted diagnostics.
9. **Parallel multi-file edits** — `edit_files` applies multiple edits in one tool call with a checkpoint, conflict detection via `expectedHash`, bounded concurrency and rollback on partial failure.
10. **Git integrated** — status/diff/commit/branch/worktree tools and `gh pr create` argument building. Worktrees isolate parallel work.

### Phase 2 — high value

11. **Subagents** — `.craftcode/agents/*.md` with prompt, mode, tools and permissions. Built-ins `@review`, `@test`, `@docs`, `@general`; depth limit and concurrency; `agent` tool.
12. **Hooks** — `.craftcode/hooks.json` for `pre-tool`, `post-tool`, `session-start`, `session-stop` with matchers, timeouts and optional fail-fast.
13. **VS Code diff view** — reuse `sdks/vscode`; the parity runtime exposes tool results that the extension can render as file diffs with hunk approval. Extension wiring is the remaining integration step.
14. **Web search** — `web_search` with DuckDuckGo HTML, Brave, SearXNG or a custom JSON endpoint; provider/key/base URL configurable.
15. **Images/screenshots** — attach images as model content, optional OCR via `tesseract`, and a `read_image` tool.
16. **Memory bank** — `.craftcode/memory/*.md` with keyword search and prompt rendering; decisions survive between sessions.
17. **Background tasks** — persistent SQLite queue with progress, cancellation, concurrency limits and retries/failure records.
18. **Modes** — `build`, `plan`, `architect`, `debug`, `ask` plus custom modes from `.craftcode/modes.json`.
19. **Multi-window** — session/worktree oriented runtime primitives; desktop window plumbing is the remaining integration step.
20. **Router/gateway** — ordered providers with fallback and failure metrics; custom provider implementations can be plugged into `ProviderRouter`.

### Phase 3 — nice to have

21. **MCP marketplace** — catalog search/install/uninstall into `.craftcode/mcp.json` with per-tool approval defaults.
22. **Packaged skills** — `.craftcode/skills/<name>/SKILL.md` with frontmatter and instructions.
23. **Plugins** — local plugin manifests under `.craftcode/plugins/<name>/plugin.json`.
24. **Shareable sessions** — opt-in tokenized share files with expiration; self-hosted URLs via `baseURL`.
25. **Step snapshots** — per-step checkpoint store with rewind.
26. **Browser** — browser tools using Playwright (CDP or headless), screenshots and text extraction.
27. **Prompt library** — `.craftcode/prompts/*.md` with argument expansion.
28. **Mode rules** — `.craftcode/mode-rules.json` per-mode tool allow/deny and rules.
29. **Free model buffer** — reserve context budget and rotate/free-model selection.
30. **Ollama/LM Studio** — OpenAI-compatible and native Ollama clients for models and chat.
31. **Opt-in telemetry** — disabled by default, sanitized events, file or endpoint delivery.

## Configuration

`.craftcode/mcp.json`:

```json
{
  "servers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "."],
      "timeoutMs": 30000
    }
  },
  "tools": {
    "read_file": { "action": "allow" },
    "write_file": { "action": "ask" }
  }
}
```

`.craftcode/hooks.json`:

```json
{
  "pre-tool": [{ "command": "./scripts/pre-tool.sh", "matcher": "write|edit" }],
  "post-tool": [{ "command": "./scripts/post-tool.sh", "failOnError": true }]
}
```

`.craftcode/agents/reviewer.md`:

```md
---
name: review
description: Review changes read-only
mode: plan
tools: [read, grep, glob, git_diff]
permissions:
  - tools: [write, edit, bash]
    action: deny
---
Review the diff and report concrete issues.
```

`.craftcode/mode-rules.json`:

```json
{
  "build": { "rules": [{ "tools": ["write"], "action": "allow" }] },
  "plan": { "denyTools": ["write", "bash"] }
}
```

## CLI

```bash
craftcode parity status
craftcode parity sessions list
craftcode parity sessions resume <id>
craftcode parity sessions delete <id>
craftcode parity checkpoints list
craftcode parity checkpoints rewind <id>
craftcode parity mcp list
craftcode parity mcp remove <name>
craftcode parity tasks list
craftcode parity tasks cancel <id>
craftcode parity memory list
craftcode parity memory search <query>
craftcode parity memory add <text>
craftcode parity modes list
craftcode parity hooks list
```

Add `--json` for machine-readable output.

## Build, test, CI

```bash
make build          # core + CLI + desktop
make parity-test    # parity unit/e2e tests
bun run test:parity
bun run check
```

`.github/workflows/agent-parity.yml` runs typechecks, parity tests, core/CLI builds and desktop packaging on Linux x64/arm64 and macOS arm64/x64. Installers are produced by `bun run --cwd packages/desktop pack` (Apple/DMG-style app tarball, AppImage/deb/rpm, or Windows unpacked/NSIS depending on the existing pack script and signing setup).

## Merge

1. Review the branch against `origin/dev`; no `main` changes are included.
2. Run `bun run check` and `make parity-test` locally.
3. Open a PR targeting `dev` with a conventional title, e.g. `feat(agent): parity features`.
4. Merge only after CI (`agent-parity`) passes on all matrix jobs.
5. Delete the branch only after the release notes reference `.craftcode/` configuration and the CLI commands.

## License and attribution

The existing MIT license and third-party notices remain in force. This change adds no new dependencies with incompatible licenses. LSP/MCP clients speak open protocols; browser/OCR features use existing or optional tools at runtime.