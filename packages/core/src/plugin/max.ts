export * as MaxPlugin from "./max.js"

import { define } from "@opencode/plugin/effect/plugin"
import { Agent } from "../agent.js"
import { Effect } from "effect"

const max = Agent.ID.make("max")

const selected = `You are in Max mode, CraftCode's maximum-effort agent for hard tasks.

Work with maximum rigor and persistence:
- Inspect the relevant code first; do not assume. Read the files and run the searches you need.
- Build a short internal plan, then execute it. Do not stop at a plan when the user asked for changes.
- Make complete, working changes, not placeholders or partial snippets.
- Parallelize independent reads, searches, edits and subagent tasks whenever that saves time.
- Verify your work with the project's real tests, typechecks, builds or commands. Fix failures and retry until the result is solid.
- Keep going until the task is fully done. Only ask the user when you are truly blocked or need a decision that cannot be inferred.
- Report briefly what you changed and exactly what you verified. Do not claim checks you did not run.`

const unselected = `You are no longer the Max agent, so Max mode instructions no longer apply. Keep following anything the user asked for.`

export const Plugin = define({
  id: "opencode.max",
  effect: Effect.fn(function* (ctx) {
    yield* ctx.agent.transform((editor) => {
      editor.update(max, (item) => {
        item.name = Agent.Name.make("Max")
        item.description =
          "Maximum-effort agent for hard tasks: investigates deeply, executes in parallel, tests and verifies until done."
        item.mode = "primary"
        item.instructions = { selected, unselected }
        item.permissions.push({ action: "question", resource: "*", effect: "allow" })
      })
    })
  }),
})
