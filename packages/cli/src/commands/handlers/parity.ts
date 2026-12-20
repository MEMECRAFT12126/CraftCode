import { Effect, Option } from "effect"
import { EOL } from "node:os"
import { join } from "node:path"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { errorMessage } from "../../util/error"
import {
  loadMcpConfig,
  loadParityConfig,
  writeJsonFile,
} from "../../../../core/src/parity/index"
import type { ParityMcpConfig } from "../../../../core/src/parity/types"
import { SessionCatalog } from "../../../../core/src/parity/index"
import { TaskQueue } from "../../../../core/src/parity/index"
import { MemoryBank } from "../../../../core/src/parity/index"
import { listCheckpoints, restoreCheckpoint } from "../../../../core/src/parity/index"
import { resolveModes } from "../../../../core/src/parity/index"

const DB_DIR = () => join(process.cwd(), ".craftcode")
const value = (input: { value?: Option.Option<string> }) =>
  input.value ? Option.getOrElse(input.value, () => undefined) : undefined

function print(value: unknown, json?: boolean) {
  if (json) process.stdout.write(`${JSON.stringify(value, null, 2)}${EOL}`)
  else process.stdout.write(`${value}${EOL}`)
}

const handler = Effect.fn("cli.parity")(function* (input: Runtime.Input<typeof Commands.commands.parity>) {
  const [group, action, arg] = input.command.split(/\s+/)
  const json = input.json
  const root = process.cwd()
  if (group === "status") {
    const config = loadParityConfig(root)
    const summary = {
      mcpServers: Object.keys(config.mcp?.servers ?? {}).length,
      mcpToolRules: Object.keys(config.mcp?.tools ?? {}).length,
      hooks: Object.values(config.hooks ?? {}).reduce((total, hooks) => total + hooks.length, 0),
      agents: config.agents?.length ?? 0,
      modes: config.modes?.length ?? 0,
      permissions: config.permissions?.length ?? 0,
    }
    print(json ? summary : Object.entries(summary).map(([key, value]) => `${key}: ${value}`).join("\n"), json)
    return
  }

  if (group === "sessions") {
    const catalog = new SessionCatalog(join(DB_DIR(), "craftcode.db"))
    try {
      if (action === "list") {
        const sessions = catalog.list({ directory: root, limit: 100 })
        print(
          json
            ? sessions
            : sessions.length === 0
              ? "No sessions in this workspace."
              : sessions
                  .map((session) =>
                    [
                      session.id,
                      session.title.replace(/[\r\n\t]/g, " "),
                      String(session.messageCount),
                      new Date(session.updatedAt).toISOString(),
                    ].join("\t"),
                  )
                  .join("\n"),
          json,
        )
        return
      }
      const id = action === "resume" ? value(input) ?? arg : action === "delete" ? value(input) ?? arg : undefined
      if (!id) throw new Error(`usage: parity sessions ${action} <id>`)
      if (action === "resume") {
        const resumed = catalog.resume(id)
        print(`Session: ${resumed.session.title} (${resumed.session.model}, ${resumed.session.mode})`)
        if (resumed.messages.length === 0) print("No transcript yet. Start the session to record messages.")
        else for (const message of resumed.messages) print(`${message.role}: ${message.content}`)
        return
      }
      if (!catalog.delete(id)) throw new Error(`session not found: ${id}`)
      print(`Deleted session ${id}`)
      return
    } finally {
      catalog.close()
    }
  }

  if (group === "checkpoints") {
    if (action === "list") {
      const checkpoints = listCheckpoints(root)
      print(
        json
          ? checkpoints
          : checkpoints.length === 0
            ? "No checkpoints."
            : checkpoints
                .map((checkpoint) =>
                  [checkpoint.id, checkpoint.label, checkpoint.files.length, new Date(checkpoint.createdAt).toISOString()].join("\t"),
                )
                .join("\n"),
        json,
      )
      return
    }
    const id = value(input) ?? arg
    if (!id) throw new Error("usage: parity checkpoints rewind <id>")
    const result = restoreCheckpoint(root, id)
    print(`Restored: ${result.restored.join(", ") || "(none)"}${result.removed.length > 0 ? `\nRemoved: ${result.removed.join(", ")}` : ""}`)
    return
  }

  if (group === "mcp") {
    const config = loadMcpConfig(root)
    if (action === "list") {
      print(
        json
          ? config
          : Object.entries(config.servers ?? {}).map(([name, server]) =>
              "command" in server
                ? `${name}\tcommand: ${server.command} ${(server.args ?? []).join(" ")}`
                : `${name}\turl: ${server.url}`,
            ).join("\n") || "No MCP servers configured.",
        json,
      )
      return
    }
    if (action === "remove") {
      const name = value(input) ?? arg
      if (!name) throw new Error("usage: parity mcp remove <name>")
      const next: ParityMcpConfig = {
        ...config,
        servers: Object.fromEntries(Object.entries(config.servers ?? {}).filter(([key]) => key !== name)),
        tools: Object.fromEntries(Object.entries(config.tools ?? {}).filter(([key]) => !key.startsWith(`${name}.`))),
      }
      writeJsonFile(join(DB_DIR(), "mcp.json"), next)
      print(`Removed MCP server ${name}`)
    }
    return
  }

  if (group === "tasks") {
    const tasks = new TaskQueue(join(DB_DIR(), "tasks.db"))
    try {
      if (action === "list") {
        const list = tasks.list()
        print(
          json
            ? list
            : list.length === 0
              ? "No tasks."
              : list.map((task) => [task.id, task.status, String(task.progress), task.prompt].join("\t")).join("\n"),
          json,
        )
        return
      }
      if (action === "cancel") {
        const id = value(input) ?? arg
        if (!id) throw new Error("usage: parity tasks cancel <id>")
        if (!tasks.cancel(id)) throw new Error(`cannot cancel task: ${id}`)
        print(`Cancelled ${id}`)
      }
    } finally {
      tasks.close()
    }
    return
  }

  if (group === "memory") {
    const memory = new MemoryBank(root)
    if (action === "list") {
      const entries = memory.list()
      print(json ? entries : entries.map((entry) => `${entry.createdAt}\t${entry.title}`).join("\n") || "No memory entries.", json)
      return
    }
    if (action === "search") {
      const query = value(input) ?? arg ?? ""
      print(json ? memory.search(query) : memory.search(query).map((entry) => `${entry.title}\t${entry.content}`).join("\n\n") || "No matches.", json)
      return
    }
    if (action === "add") {
      const content = value(input) ?? arg ?? ""
      if (!content) throw new Error("usage: parity memory add <text>")
      const entry = memory.append({ title: content.slice(0, 80), content })
      print(`Saved memory ${entry.id}`)
      return
    }
    return
  }

  if (group === "modes") {
    const config = loadParityConfig(root)
    const modes = resolveModes(config.modes)
    print(json ? modes : modes.map((mode) => `${mode.name}\t${mode.description}`).join("\n"), json)
    return
  }

  if (group === "hooks") {
    const config = loadParityConfig(root)
    const hooks = Object.entries(config.hooks ?? {}).flatMap(([event, entries]) =>
      entries.map((hook) => ({ event, command: hook.command, matcher: hook.matcher })),
    )
    print(json ? hooks : hooks.map((hook) => `${hook.event}\t${hook.command}`).join("\n") || "No hooks configured.", json)
    return
  }

  throw new Error(
    "unknown parity command; try: status | sessions list|resume|delete | checkpoints list|rewind <id> | mcp list|remove <name> | tasks list|cancel <id> | memory list|search|add <text> | modes list | hooks list",
  )
})

export default Runtime.handler(Commands.commands.parity, (input) =>
  handler(input).pipe(
    Effect.catch((error) =>
      Effect.sync(() => {
        process.stderr.write(`${errorMessage(error)}${EOL}`)
        process.exitCode = 1
      }),
    ),
  ),
)