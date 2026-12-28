import { AccountRequestError } from "./service"

const KEY_BY_CODE = new Map<string, string>([
  ["invalid_credentials", "settings.account.errorInvalidCredentials"],
  ["email_taken", "settings.account.errorEmailTaken"],
  ["rate_limited", "settings.account.errorRateLimited"],
  ["password_too_short", "settings.account.errorWeakPassword"],
  ["password_weak", "settings.account.errorWeakPassword"],
  ["password_too_long", "settings.account.errorPasswordTooLong"],
  ["invalid_email", "settings.account.errorInvalidEmail"],
  ["invalid_current_password", "settings.account.errorInvalidCurrentPassword"],
  ["password_unchanged", "settings.account.errorPasswordUnchanged"],
])

export function accountErrorMessageKey(cause: unknown): string {
  if (!(cause instanceof AccountRequestError)) return "settings.account.networkError"
  const key = cause.code ? KEY_BY_CODE.get(cause.code) : undefined

  if (key) return key

  if (cause.status === 401) return "settings.account.errorInvalidCredentials"

  if (cause.status === 409) return "settings.account.errorEmailTaken"

  if (cause.status === 429) return "settings.account.errorRateLimited"

  if (cause.status >= 500) return "settings.account.errorServer"

  return "settings.account.error"
}
