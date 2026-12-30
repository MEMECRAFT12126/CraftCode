// Reglas del límite diario de CraftCode: los modelos incluidos (proveedor integrado "opencode", también Auto Free)
// consumen hasta 5 h de trabajo al día. Cualquier proveedor propio del usuario no tiene límite.
// Módulo sin dependencias de UI ni de localStorage para que el compositor pueda consultarlo sin cargar la cuenta.

export const INCLUDED_PROVIDER_ID = "opencode"

export const INCLUDED_DAILY_SECONDS = 5 * 60 * 60

export type QuotaModelRef = { readonly providerID: string; readonly modelID: string }

export function isIncludedModelRef(ref: QuotaModelRef | undefined | null): boolean {
  return !!ref && ref.providerID === INCLUDED_PROVIDER_ID
}

export type QuotaSnapshot = { signedIn: boolean; remainingSeconds: number | null; unlimited?: boolean }

let snapshot: QuotaSnapshot = { signedIn: false, remainingSeconds: null, unlimited: false }

/** La sincroniza el rastreador (UsageTracker) con el estado real de la cuenta. */
export function updateQuotaSnapshot(next: QuotaSnapshot) {
  snapshot = next
}

/** Solo bloquea si la cuenta está iniciada, el límite se conoce y se agotó, y el modelo es de los incluidos. */
export function quotaExhaustedFor(ref: QuotaModelRef | undefined | null): boolean {
  if (!snapshot.signedIn || snapshot.unlimited === true || snapshot.remainingSeconds === null) return false

  return snapshot.remainingSeconds <= 0 && isIncludedModelRef(ref)
}

export function formatQuotaTime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds))

  if (seconds < 60) return "< 1 min"

  const minutes = Math.ceil(seconds / 60)
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60

  if (hours <= 0) return `${rest} min`

  if (rest === 0) return `${hours} h`

  return `${hours} h ${rest} min`
}
