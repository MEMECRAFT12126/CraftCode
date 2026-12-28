import { describe, expect, it } from "bun:test"
import { addVerifiedRole } from "../src/oauth"

describe("addVerifiedRole", () => {
  it("adds the verified role and keeps existing roles", () => {
    expect(addVerifiedRole(["111", "222"], "999")).toEqual(["111", "222", "999"])
  })

  it("does not duplicate the verified role", () => {
    expect(addVerifiedRole(["111", "999"], "999")).toBeNull()
  })

  it("adds the role to a member with no roles", () => {
    expect(addVerifiedRole([], "999")).toEqual(["999"])
  })
})
