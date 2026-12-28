import { describe, expect, it } from "bun:test"
import { hashPassword, passwordProblem, verifyPassword } from "../src/password"

describe("password hashing", () => {
  it("round-trips a password", async () => {
    const stored = await hashPassword("correct horse battery staple")
    expect(await verifyPassword("correct horse battery staple", stored)).toBe(true)
  })

  it("rejects a wrong password", async () => {
    const stored = await hashPassword("correct horse battery staple")
    expect(await verifyPassword("wrong password", stored)).toBe(false)
  })

  it("uses a random salt so equal passwords hash differently", async () => {
    const a = await hashPassword("same-password")
    const b = await hashPassword("same-password")
    expect(a).not.toBe(b)
    expect(await verifyPassword("same-password", a)).toBe(true)
    expect(await verifyPassword("same-password", b)).toBe(true)
  })

  it("encodes the algorithm, iterations, salt and hash", async () => {
    const stored = await hashPassword("x")
    const parts = stored.split("$")
    expect(parts.length).toBe(4)
    expect(parts[0]).toBe("pbkdf2_sha256")
    expect(Number(parts[1])).toBeGreaterThan(0)
  })

  it("rejects malformed hashes", async () => {
    expect(await verifyPassword("x", "not-a-hash")).toBe(false)
    expect(await verifyPassword("x", "pbkdf2_sha256$abc$@@@$$$")).toBe(false)
  })
})

describe("password policy", () => {
  it("requires 8-128 characters with a letter and a number", () => {
    expect(passwordProblem("")).toBe("missing")
    expect(passwordProblem("short1")).toBe("too_short")
    expect(passwordProblem("onlyletters")).toBe("needs_number")
    expect(passwordProblem("12345678")).toBe("needs_letter")
    expect(passwordProblem("a".repeat(129) + "1")).toBe("too_long")
    expect(passwordProblem("craftcode1")).toBeNull()
    expect(passwordProblem("A1b2C3d4")).toBeNull()
  })
})