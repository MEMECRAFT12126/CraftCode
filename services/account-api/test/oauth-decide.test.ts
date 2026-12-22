import { describe, expect, it } from "bun:test"
import { decideLink, type OAuthProfile } from "../src/oauth"

const profile = (emailVerified: boolean): OAuthProfile => ({
  subject: "google-sub-123",
  email: "user@example.com",
  emailVerified,
})

describe("decideLink", () => {
  it("creates an OAuth-only account for a new email when the provider verified it", () => {
    expect(decideLink(profile(true), null)).toBe("create")
  })

  it("auto-links when provider and existing user both verified the email", () => {
    expect(decideLink(profile(true), { id: "u1", email_verified: 1 })).toBe("auto-link")
  })

  it("requires confirmation when the provider did not verify the email", () => {
    expect(decideLink(profile(false), null)).toBe("confirm")
    expect(decideLink(profile(false), { id: "u1", email_verified: 1 })).toBe("confirm")
  })

  it("requires confirmation when the existing user's email is not verified", () => {
    expect(decideLink(profile(true), { id: "u1", email_verified: 0 })).toBe("confirm")
  })
})
