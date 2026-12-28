import { describe, expect, test } from "bun:test"
import { accountErrorMessageKey } from "./errors"
import { AccountRequestError } from "./service"
import { passwordProblem, validateEmail } from "./validation"

describe("account validation", () => {
  test("validates emails", () => {
    expect(validateEmail("user@example.com")).toBe(true)
    expect(validateEmail("  user@example.com  ")).toBe(true)
    expect(validateEmail("")).toBe(false)
    expect(validateEmail("user")).toBe(false)
    expect(validateEmail("user@")).toBe(false)
    expect(validateEmail(`${"a".repeat(310)}@example.com`)).toBe(false)
  })

  test("requires 8-128 characters with a letter and a number", () => {
    expect(passwordProblem("")).toBe("missing")
    expect(passwordProblem("short1")).toBe("too_short")
    expect(passwordProblem("onlyletters")).toBe("needs_number")
    expect(passwordProblem("12345678")).toBe("needs_letter")
    expect(passwordProblem(`${"a".repeat(128)}1`)).toBe("too_long")
    expect(passwordProblem("craftcode1")).toBeNull()
  })

  test("maps account API errors to translation keys", () => {
    expect(accountErrorMessageKey(new AccountRequestError(429, "rate_limited", "too_many_attempts"))).toBe(
      "settings.account.errorRateLimited",
    )
    expect(accountErrorMessageKey(new AccountRequestError(401, "invalid_credentials", "invalid"))).toBe(
      "settings.account.errorInvalidCredentials",
    )
    expect(accountErrorMessageKey(new AccountRequestError(409, "email_taken", "taken"))).toBe(
      "settings.account.errorEmailTaken",
    )
    expect(accountErrorMessageKey(new AccountRequestError(500, undefined, "boom"))).toBe("settings.account.errorServer")
    expect(accountErrorMessageKey(new TypeError("fetch failed"))).toBe("settings.account.networkError")
  })
})
