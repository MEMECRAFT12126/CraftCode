import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { recoverGatewayAfterUpdate } from "./gateway"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

test("retries an outdated gateway and accepts the updated remote pairing endpoint", async () => {
  const fixture = await createCliFixture("retry-once")
  const logs: string[] = []

  await recoverGatewayAfterUpdate({
    command: [process.execPath, fixture.script],
    version: "2.5.1",
    signal: new AbortController().signal,
    log: (_, message) => logs.push(message),
  })

  expect(await Bun.file(fixture.attempts).text()).toBe("2")
  expect(logs).toContain("gateway recovery attempt failed after desktop update")
  expect(logs).toContain("gateway is ready after desktop update")
})

test(
  "stops after three unsuccessful gateway checks",
  async () => {
    const fixture = await createCliFixture("always-stale")
    const logs: string[] = []

    await recoverGatewayAfterUpdate({
      command: [process.execPath, fixture.script],
      version: "2.5.1",
      signal: new AbortController().signal,
      log: (_, message) => logs.push(message),
    })

    expect(await Bun.file(fixture.attempts).text()).toBe("3")
    expect(logs.filter((message) => message === "gateway recovery attempt failed after desktop update")).toHaveLength(3)
    expect(logs).toContain("gateway did not recover after three attempts")
  },
  // The contract runs nine real CLI subprocesses and waits through two one-second retries.
  15_000,
)

async function createCliFixture(mode: "retry-once" | "always-stale") {
  const directory = await mkdtemp(path.join(tmpdir(), "craftcode-gateway-update-"))
  directories.push(directory)
  const attempts = path.join(directory, "attempts")
  const config = path.join(directory, "config.json")
  const script = path.join(directory, "fake-cli.mjs")

  await Promise.all([
    writeFile(attempts, "0"),
    writeFile(config, JSON.stringify({ attempts, mode })),
    writeFile(
      script,
      [
        'import { readFileSync, writeFileSync } from "node:fs"',
        'const config = JSON.parse(readFileSync(' + JSON.stringify(config) + ', "utf8"))',
        'const [group, command] = process.argv.slice(2)',
        'if (group === "service" && command === "start") {',
        '  const count = Number(readFileSync(config.attempts, "utf8")) + 1',
        '  writeFileSync(config.attempts, String(count))',
        '  process.stdout.write("started\\n")',
        '  process.exit(0)',
        '}',
        'if (group === "service" && command === "get") { process.stdout.write("true\\n"); process.exit(0) }',
        'if (group === "api" && command === "get") {',
        '  const count = Number(readFileSync(config.attempts, "utf8"))',
        '  const version = config.mode === "always-stale" || (config.mode === "retry-once" && count === 1) ? "old" : "2.5.1"',
        '  process.stdout.write(JSON.stringify({ version, urls: ["http://127.0.0.1:12345", "https://pair.example.test"] }))',
        '  process.exit(0)',
        '}',
        'process.exit(2)',
      ].join("\n"),
    ),
  ])

  return { attempts, script }
}
