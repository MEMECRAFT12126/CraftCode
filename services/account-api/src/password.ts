// Password hashing with PBKDF2-SHA256 via Web Crypto (available in Workers and Bun).
// The stored format is `pbkdf2_sha256$<iterations>$<salt>$<hash>`, all base64url, so the
// gateway (Bun) and the Worker (Workers runtime) produce and verify identical hashes.

const ALGORITHM = "pbkdf2_sha256"
const ITERATIONS = 100_000
const KEY_LENGTH = 32
const SALT_LENGTH = 16

function toBase64Url(bytes: Uint8Array): string {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/")
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=")
  const binary = atob(padded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    baseKey,
    KEY_LENGTH * 8,
  )
  return new Uint8Array(bits)
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0)
  return diff === 0
}

export type PasswordProblem = "missing" | "too_short" | "too_long" | "needs_letter" | "needs_number"

/** Registration and password changes require 8-128 characters with at least one letter and one digit. */
export function passwordProblem(password: string): PasswordProblem | null {
  if (!password) return "missing"
  if (password.length < 8) return "too_short"
  if (password.length > 128) return "too_long"
  if (!/[A-Za-z]/.test(password)) return "needs_letter"
  if (!/[0-9]/.test(password)) return "needs_number"
  return null
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH))
  const key = await deriveKey(password, salt, ITERATIONS)
  return `${ALGORITHM}$${ITERATIONS}$${toBase64Url(salt)}$${toBase64Url(key)}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$")
  if (parts.length !== 4) return false
  const [algorithm, iterations, salt, hash] = parts
  if (algorithm !== ALGORITHM) return false
  const parsedIterations = Number(iterations)
  if (!Number.isFinite(parsedIterations) || parsedIterations <= 0) return false
  const key = await deriveKey(password, fromBase64Url(salt), parsedIterations)
  return timingSafeEqual(key, fromBase64Url(hash))
}