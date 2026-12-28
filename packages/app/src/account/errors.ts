import { AccountRequestError } from "./service"

const KEY_BY_CODE: Record<string, string> = {
  invalid_credentials: "settings.account.errorInvalidCredentials",
  email_taken: "settings.account.errorEmailTaken",
  rate_limited: "settings.account.errorRateLimited",
  password_too_short: "settings.account.errorWeakPassword",
  password_weak: "settings.account.errorWeakPassword",
  password_too_long: "settings.account.errorPasswordTooLong",
  invalid_email: "settings.account.errorInvalidEmail",
  invalid_current_password: "settings.account.errorInvalidCurrentPassword",
  password_unchanged: "settings.account.errorPasswordUnchanged",
}

export function accountErrorMessageKey(error: unknown): string {
  if (!(error instanceof AccountRequestError)) return "settings.account.networkError"
  if (error.code && KEY_BY_CODE[error.code]) return KEY_BY_CODE[error.code]!
  if (error.status === 401) return "settings.account.errorInvalidCredentials"
  if (error.status === 409) return "settings.account.errorEmailTaken"
  if (error.status === 429) return "settings.account.errorRateLimited"
  if (error.status >= 500) return "settings.account.errorServer"
  return "settings.account.error"
}
