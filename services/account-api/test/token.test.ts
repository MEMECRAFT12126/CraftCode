import { describe, expect, it } from "bun:test"
import { generateToken, hashToken } from "../src/token"

describe("session tokens", () => {
  it("generates URL-safe tokens", () => {
    const token = generateToken()
    expect(token.length).toBe(43)
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/)
  })

  it("generates distinct tokens", () => {
    expect(generateToken()).not.toBe(generateToken())
  })

  it("hashes deterministically and differently per token", async () => {
    const a = await hashToken("token-a")
    const b = await hashToken("token-b")
    expect(a).toBe(await hashToken("token-a"))
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
  })
})