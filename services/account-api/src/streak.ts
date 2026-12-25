export type Streak = {
  current: number
  longest: number
  checkedIn: boolean
  day: string
}

const DAY_MS = 86_400_000

function dayNumber(day: string): number {
  return Date.parse(`${day}T00:00:00Z`) / DAY_MS
}

function dayFromNumber(number: number): string {
  return new Date(number * DAY_MS).toISOString().slice(0, 10)
}

function formatDay(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date)
  const get = (type: "year" | "month" | "day") => parts.find((part) => part.type === type)?.value ?? ""
  return `${get("year")}-${get("month")}-${get("day")}`
}

export function todayIn(timezone: string | undefined, now = new Date()): string {
  const zone = timezone || "UTC"
  try {
    return formatDay(now, zone)
  } catch {
    return formatDay(now, "UTC")
  }
}

export function computeStreak(days: readonly string[], today: string): Streak {
  const valid = [...new Set(days.filter((day) => !Number.isNaN(dayNumber(day))))]
  const daysSet = new Set(valid)
  const todayNumber = dayNumber(today)
  const yesterday = todayNumber - 1
  const anchor = daysSet.has(today) ? todayNumber : daysSet.has(dayFromNumber(yesterday)) ? yesterday : null

  let current = 0
  if (anchor !== null) {
    current = 1
    let cursor = anchor - 1
    while (daysSet.has(dayFromNumber(cursor))) {
      current += 1
      cursor -= 1
    }
  }

  let longest = 0
  let run = 0
  let previous: number | null = null
  for (const day of [...valid].sort((a, b) => dayNumber(a) - dayNumber(b))) {
    const number = dayNumber(day)
    run = previous !== null && number === previous + 1 ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = number
  }

  return { current, longest, checkedIn: daysSet.has(today), day: today }
}