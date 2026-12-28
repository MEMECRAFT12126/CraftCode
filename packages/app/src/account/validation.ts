export const PASSWORD_MIN = 8

export const PASSWORD_MAX = 128

export type PasswordProblem = "missing" | "too_short" | "too_long" | "needs_letter" | "needs_number"

export function validateEmail(value: string): boolean {
  const email = value.trim()

  return email.length > 0 && email.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
}

export function passwordProblem(value: string): PasswordProblem | null {
  if (!value) return "missing"

  if (value.length < PASSWORD_MIN) return "too_short"

  if (value.length > PASSWORD_MAX) return "too_long"

  if (!/[A-Za-z]/.test(value)) return "needs_letter"

  if (!/[0-9]/.test(value)) return "needs_number"

  return null
}

export function passwordProblemKey(problem: PasswordProblem): string {
  if (problem === "too_short") return "settings.account.errorWeakPassword"

  if (problem === "too_long") return "settings.account.errorPasswordTooLong"

  if (problem === "needs_letter" || problem === "needs_number") return "settings.account.errorWeakPassword"

  return "settings.account.error"
}
