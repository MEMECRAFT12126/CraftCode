import type { AccountState } from "./service"

export type AccountGateView = "app" | "loading" | "login" | "maintenance"

export function accountGateView(status: AccountState["status"], ready: boolean, maintenance = false): AccountGateView {
  if (maintenance) return "maintenance"

  if (status === "signedIn") return "app"

  if (!ready || status === "loading") return "loading"

  return "login"
}
