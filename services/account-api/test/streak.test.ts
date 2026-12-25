import { afterEach, describe, expect, it, setSystemTime } from "bun:test"
import { computeStreak, todayIn } from "../src/streak"

const day = (offset: number) => new Date(Date.UTC(2026, 11, 24 + offset)).toISOString().slice(0, 10)

afterEach(() => setSystemTime())

describe("todayIn", () => {
  it("uses the local date in the requested timezone", () => {
    setSystemTime(new Date("2026-12-24T23:30:00Z"))
    expect(todayIn("UTC")).toBe("2026-12-24")
    expect(todayIn("America/New_York")).toBe("2026-12-24")
    expect(todayIn("Asia/Tokyo")).toBe("2026-12-25")
  })

  it("falls back to UTC for an invalid timezone", () => {
    setSystemTime(new Date("2026-12-24T23:30:00Z"))
    expect(todayIn("Not/AZone")).toBe("2026-12-24")
  })
})

describe("computeStreak", () => {
  it("returns an empty streak without days", () => {
    expect(computeStreak([], "2026-12-24")).toEqual({ current: 0, longest: 0, checkedIn: false, day: "2026-12-24" })
  })

  it("counts a single day", () => {
    expect(computeStreak([day(0)], day(0))).toEqual({ current: 1, longest: 1, checkedIn: true, day: day(0) })
  })

  it("counts consecutive days and tolerates duplicates and unsorted input", () => {
    expect(computeStreak([day(0), day(-2), day(-1), day(-1)], day(0))).toEqual({
      current: 3,
      longest: 3,
      checkedIn: true,
      day: day(0),
    })
  })

  it("resets after a gap while keeping the longest streak", () => {
    expect(computeStreak([day(-4), day(-3), day(-2), day(0)], day(0))).toEqual({
      current: 1,
      longest: 3,
      checkedIn: true,
      day: day(0),
    })
  })

  it("keeps the streak alive today but not checked in when yesterday was active", () => {
    expect(computeStreak([day(-2), day(-1)], day(0))).toEqual({
      current: 2,
      longest: 2,
      checkedIn: false,
      day: day(0),
    })
  })

  it("resets when the gap is more than one day", () => {
    expect(computeStreak([day(-3), day(0)], day(0))).toEqual({
      current: 1,
      longest: 1,
      checkedIn: true,
      day: day(0),
    })
  })
})