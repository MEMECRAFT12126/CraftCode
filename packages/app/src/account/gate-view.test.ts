import { describe, expect, test } from "bun:test"
import { accountGateView } from "./gate-view"

describe("accountGateView", () => {
  test("shows the app as soon as the account is signed in, even before bootstrap settles", () => {
    expect(accountGateView("signedIn", false)).toBe("app")
  })

  test("keeps loading while the saved session is checked", () => {
    expect(accountGateView("anonymous", false)).toBe("loading")
    expect(accountGateView("loading", true)).toBe("loading")
  })

  test("asks for sign-in without a session", () => {
    expect(accountGateView("anonymous", true)).toBe("login")
    expect(accountGateView("error", true)).toBe("login")
  })

  test("maintenance pauses the app for everyone, signed in or not", () => {
    expect(accountGateView("signedIn", true, true)).toBe("maintenance")
    expect(accountGateView("anonymous", true, true)).toBe("maintenance")
    expect(accountGateView("error", false, true)).toBe("maintenance")
  })
})
