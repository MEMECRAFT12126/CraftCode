import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { craftcodeDir } from "./config.js"
import { CheckpointStore, type RestoreResult } from "./checkpoints.js"

export interface StepSnapshot {
  readonly stepId: string
  readonly checkpointID: string
  readonly createdAt: number
  readonly files: readonly string[]
}

export interface StepSnapshotStore {
  beforeStep(stepId: string, files: readonly string[]): string
  listSteps(): readonly StepSnapshot[]
  rewind(stepId: string): RestoreResult
}

export function createStepSnapshotStore(root: string, max?: number): StepSnapshotStore {
  const dir = join(craftcodeDir(root), "steps")
  const checkpoints = new CheckpointStore(root, max ? { max } : undefined)
  mkdirSync(dir, { recursive: true })
  return {
    beforeStep(stepId, files) {
      const checkpoint = checkpoints.create({ label: `step:${stepId}`, files })
      writeFileSync(
        join(dir, `${stepId}.json`),
        `${JSON.stringify({ stepId, checkpointID: checkpoint.id, createdAt: checkpoint.createdAt, files }, null, 2)}\n`,
      )
      return checkpoint.id
    },
    listSteps() {
      if (!existsSync(dir)) return []
      return readdirSync(dir)
        .filter((file) => file.endsWith(".json"))
        .map((file) => JSON.parse(readFileSync(join(dir, file), "utf8")) as StepSnapshot)
        .sort((a, b) => b.createdAt - a.createdAt)
    },
    rewind(stepId) {
      const snapshot = this.listSteps().find((step) => step.stepId === stepId)
      if (!snapshot) throw new Error(`step snapshot not found: ${stepId}`)
      return checkpoints.restore(snapshot.checkpointID)
    },
  }
}