import { describe, expect, test } from "bun:test"
import {
  LICENSE_PREFIX,
  generateLicenseKey,
  generatePublicKey,
  generateSecretKey,
  isEmail,
  normalizeLicenseKey,
  randomString,
} from "../src/keys"

describe("CraftAuth keys", () => {
  test("generates public and secret keys with their prefixes", () => {
    const pk = generatePublicKey()
    const sk = generateSecretKey()
    expect(pk.startsWith("pk_live_")).toBe(true)
    expect(sk.startsWith("sk_live_")).toBe(true)
    expect(pk.length).toBe(8 + 28)
    expect(sk.length).toBe(8 + 40)
    expect(pk).not.toBe(generatePublicKey())
    expect(pk).not.toBe(sk)
  })

  test("generates license keys in CA-XXXX-XXXX-XXXX-XXXX format", () => {
    const key = generateLicenseKey()
    expect(key.startsWith(`${LICENSE_PREFIX}-`)).toBe(true)
    const groups = key.split("-")
    expect(groups).toHaveLength(5)
    expect(groups.slice(1).every((group) => group.length === 4)).toBe(true)
    expect(normalizeLicenseKey(key)).toBe(key)
  })

  test("normalizes license keys with different case, spacing or no dashes", () => {
    const key = generateLicenseKey()
    const compact = key.replace(/-/g, "")
    expect(normalizeLicenseKey(compact.toLowerCase())).toBe(key)
    expect(normalizeLicenseKey(` ${key.replace(/-/g, " ")} `)).toBe(key)
    expect(normalizeLicenseKey(compact.slice(2).toLowerCase())).toBe(key)
  })

  test("rejects invalid license keys", () => {
    expect(normalizeLicenseKey("")).toBeNull()
    expect(normalizeLicenseKey("CA-1234-5678-9012-3456")).toBeNull()
    expect(normalizeLicenseKey("no-es-clave")).toBeNull()
    expect(normalizeLicenseKey(12345)).toBeNull()
    expect(normalizeLicenseKey(null)).toBeNull()
  })

  test("randomString uses only the given alphabet", () => {
    const value = randomString(200, "ABC")
    expect(value).toHaveLength(200)
    expect([...value].every((char) => "ABC".includes(char))).toBe(true)
  })

  test("validates emails", () => {
    expect(isEmail("dev@craftcode.app")).toBe(true)
    expect(isEmail("no-email")).toBe(false)
    expect(isEmail("")).toBe(false)
  })
})
