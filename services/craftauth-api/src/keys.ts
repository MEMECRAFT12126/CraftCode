// Generación y normalización de credenciales de CraftAuth.
// - Proyecto: clave pública `pk_live_...` (se puede incrustar en el cliente) y clave secreta
//   `sk_live_...` (solo servidor; se guarda como hash SHA-256 y se muestra una vez).
// - Licencia: `CA-XXXX-XXXX-XXXX-XXXX` con alfabeto sin caracteres ambiguos (0/O, 1/I/L).

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
const KEY_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
export const LICENSE_PREFIX = "CA"

function randomIndexes(length: number, size: number): Uint32Array {
  const indexes = new Uint32Array(length)
  const limit = 256 - (256 % size)
  let filled = 0
  while (filled < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length - filled + 8))
    for (const byte of bytes) {
      if (byte >= limit) continue
      indexes[filled++] = byte % size
      if (filled === length) break
    }
  }
  return indexes
}

export function randomString(length: number, alphabet: string): string {
  let out = ""
  for (const index of randomIndexes(length, alphabet.length)) out += alphabet[index]
  return out
}

export function randomId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`
}

export function generatePublicKey(): string {
  return `pk_live_${randomString(28, KEY_ALPHABET)}`
}

export function generateSecretKey(): string {
  return `sk_live_${randomString(40, KEY_ALPHABET)}`
}

export function generateLicenseKey(): string {
  const raw = randomString(16, ALPHABET)
  const groups = [raw.slice(0, 4), raw.slice(4, 8), raw.slice(8, 12), raw.slice(12, 16)]
  return `${LICENSE_PREFIX}-${groups.join("-")}`
}

/**
 * Acepta la clave con o sin prefijo, mayúsculas o minúsculas, espacios o guiones libres.
 * Devuelve la forma canónica `CA-XXXX-XXXX-XXXX-XXXX` o null si no es válida.
 */
export function normalizeLicenseKey(value: unknown): string | null {
  if (typeof value !== "string") return null
  let compact = value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "")
  if (compact.startsWith(LICENSE_PREFIX) && compact.length === LICENSE_PREFIX.length + 16) {
    compact = compact.slice(LICENSE_PREFIX.length)
  }
  if (compact.length !== 16) return null
  for (const char of compact) {
    if (!ALPHABET.includes(char)) return null
  }
  const groups = [compact.slice(0, 4), compact.slice(4, 8), compact.slice(8, 12), compact.slice(12, 16)]
  return `${LICENSE_PREFIX}-${groups.join("-")}`
}

export function isEmail(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= 320 &&
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(value)
  )
}
