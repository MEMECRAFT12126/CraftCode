import { describe, expect, test } from "bun:test"
import path from "node:path"

import { databasePath } from "../src/database-path"

describe("databasePath", () => {
  const data = "/tmp/opencode-data"

  test("dev channel uses the shared opencode.db", () => {
    expect(databasePath(data, "dev")).toBe(path.resolve(data, "opencode.db"))
  })

  test("latest channel uses the shared opencode.db", () => {
    expect(databasePath(data, "latest")).toBe(path.resolve(data, "opencode.db"))
  })

  test("beta channel uses the shared opencode.db", () => {
    expect(databasePath(data, "beta")).toBe(path.resolve(data, "opencode.db"))
  })

  test("a non-standard channel gets its own database file", () => {
    expect(databasePath(data, "feature-agent-parity")).toBe(
      path.resolve(data, "opencode-feature-agent-parity.db"),
    )
  })

  test("OPENCODE_DB overrides the channel", () => {
    const previous = process.env.OPENCODE_DB
    process.env.OPENCODE_DB = "custom.db"
    try {
      expect(databasePath(data, "feature-agent-parity")).toBe(path.resolve(data, "custom.db"))
    } finally {
      if (previous === undefined) delete process.env.OPENCODE_DB
      else process.env.OPENCODE_DB = previous
    }
  })
})