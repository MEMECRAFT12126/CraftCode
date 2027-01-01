// CraftAuth SDK para JavaScript (navegador moderno, Node.js 18+, Bun, Deno).
// No tiene dependencias: usa fetch.
//
// - Clave pública (pk_live_...): para apps y webs. Solo permite las llamadas de cliente.
// - Clave secreta (sk_live_...): solo para tu servidor. Permite crear licencias y usuarios.
//
// Ejemplo:
//   const auth = new CraftAuth({ apiKey: "pk_live_..." });
//   const { token } = await auth.login({ email: "ana@correo.com", password: "Password123" });

export class CraftAuthError extends Error {
  constructor(message, { status = 0, code = "", body = null } = {}) {
    super(message)
    this.name = "CraftAuthError"
    this.status = status
    this.code = code
    this.body = body
  }
}

export class CraftAuth {
  /**
   * @param {object} options
   * @param {string} [options.apiUrl] URL base de CraftAuth.
   * @param {string} options.apiKey Clave pública pk_live_... (o la secreta si es un servidor).
   * @param {string} [options.secretKey] Clave secreta sk_live_... para las funciones de servidor.
   * @param {typeof fetch} [options.fetch] Implementación de fetch (opcional).
   */
  constructor({ apiUrl = "https://craftauth-api-production.bddjf00.workers.dev", apiKey, secretKey = "", fetch: fetchImpl } = {}) {
    if (!apiUrl || typeof apiUrl !== "string") throw new Error("apiUrl es obligatorio")
    if (!apiKey || typeof apiKey !== "string") throw new Error("apiKey es obligatorio (pk_live_... o sk_live_...)")
    this.apiUrl = apiUrl.replace(/\/+$/, "")
    this.apiKey = apiKey
    this.secretKey = secretKey || (apiKey.startsWith("sk_") ? apiKey : "")
    this.fetch = fetchImpl ?? globalThis.fetch
    if (typeof this.fetch !== "function") throw new Error("fetch no está disponible en este entorno")
  }

  async request(path, { method = "GET", body, token, key = this.apiKey } = {}) {
    const headers = { accept: "application/json" }
    if (body !== undefined) headers["content-type"] = "application/json"
    if (key) headers["x-api-key"] = key
    if (token) headers.authorization = `Bearer ${token}`

    let response
    try {
      response = await this.fetch(`${this.apiUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    } catch (cause) {
      throw new CraftAuthError("No se pudo conectar con CraftAuth. Revisa tu conexión.", { code: "network_error", body: cause })
    }
    if (response.status === 204) return null
    const data = await response.json().catch(() => null)
    if (!response.ok) {
      const message = (data && typeof data.error === "string" && data.error) || `CraftAuth respondió HTTP ${response.status}`
      throw new CraftAuthError(message, { status: response.status, code: data?.code ?? "", body: data })
    }
    return data
  }

  requireSecret() {
    if (!this.secretKey) {
      throw new CraftAuthError("Esta operación necesita la clave secreta sk_live_... (secretKey).", { code: "secret_key_required" })
    }
    return this.secretKey
  }

  // ---------- Cliente (pk_live_... o sk_live_...) ----------

  /** Comprueba la conexión con la API y devuelve el proyecto. */
  ping() {
    return this.request("/v1/client/ping")
  }

  /** Crea un usuario final y devuelve { user, token, token_type, expires_at }. */
  register({ email, password, name }) {
    const body = { email, password }
    if (name) body.name = name
    return this.request("/v1/client/register", { method: "POST", body })
  }

  /** Inicia sesión de un usuario final y devuelve { user, token, token_type, expires_at }. */
  login({ email, password }) {
    return this.request("/v1/client/login", { method: "POST", body: { email, password } })
  }

  /** Devuelve { user } para el token cau_... indicado. */
  me(token) {
    return this.request("/v1/client/me", { token })
  }

  /** Cierra la sesión del token cau_... indicado. */
  logout(token) {
    return this.request("/v1/client/logout", { method: "POST", token })
  }

  /** Valida una licencia sin activarla: { valid, license, activated, activation } o { valid: false, reason }. */
  validateLicense({ licenseKey, deviceId } = {}) {
    const body = { license_key: licenseKey }
    if (deviceId) body.device_id = deviceId
    return this.request("/v1/client/license/validate", { method: "POST", body })
  }

  /** Activa una licencia en un dispositivo: { valid, license, activation }. */
  activateLicense({ licenseKey, deviceId, deviceName } = {}) {
    const body = { license_key: licenseKey }
    if (deviceId) body.device_id = deviceId
    if (deviceName) body.device_name = deviceName
    return this.request("/v1/client/license/activate", { method: "POST", body })
  }

  /** Libera una activación de un dispositivo: { ok, deactivated }. */
  deactivateLicense({ licenseKey, deviceId } = {}) {
    const body = { license_key: licenseKey }
    if (deviceId) body.device_id = deviceId
    return this.request("/v1/client/license/deactivate", { method: "POST", body })
  }

  // ---------- Servidor (sk_live_...) ----------

  /** Devuelve { project } con contadores de licencias y usuarios. */
  project() {
    return this.request("/v1/server/project", { key: this.requireSecret() })
  }

  /** Lista las licencias del proyecto: { licenses: [...] }. */
  listLicenses() {
    return this.request("/v1/server/licenses", { key: this.requireSecret() })
  }

  /** Crea una o varias licencias: { licenses: [...] }. Categorías: standard, trial, pro, enterprise, lifetime, subscription, education, internal, beta. */
  createLicenses({ plan = "standard", category = "standard", maxActivations = 1, expiresAt, note, count = 1 } = {}) {
    const body = { plan, category, max_activations: maxActivations, count }
    if (expiresAt !== undefined && expiresAt !== null) body.expires_at = expiresAt
    if (note) body.note = note
    return this.request("/v1/server/licenses", { method: "POST", body, key: this.requireSecret() })
  }

  /**
   * Modifica una licencia. Campos admitidos en `patch`:
   * status ("active" | "revoked"), plan, maxActivations, expiresAt (ms o null), note (o null).
   */
  updateLicense(licenseId, patch = {}) {
    const body = {}
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) continue
      if (key === "maxActivations") body.max_activations = value
      else if (key === "expiresAt") body.expires_at = value
      else if (key === "status" || key === "plan" || key === "category" || key === "note") body[key] = value
    }
    return this.request(`/v1/server/licenses/${encodeURIComponent(licenseId)}`, {
      method: "PATCH",
      body,
      key: this.requireSecret(),
    })
  }

  /** Revoca una licencia (deja de ser válida). */
  revokeLicense(licenseId) {
    return this.updateLicense(licenseId, { status: "revoked" })
  }

  /** Vuelve a activar una licencia revocada (si no está caducada). */
  reactivateLicense(licenseId) {
    return this.updateLicense(licenseId, { status: "active" })
  }

  /** Libera todas las activaciones de una licencia: { ok, deactivated }. */
  resetLicense(licenseId) {
    return this.request(`/v1/server/licenses/${encodeURIComponent(licenseId)}/reset`, {
      method: "POST",
      key: this.requireSecret(),
    })
  }

  /** Lista las activaciones de una licencia: { activations: [...] }. */
  listActivations(licenseId) {
    return this.request(`/v1/server/licenses/${encodeURIComponent(licenseId)}/activations`, {
      key: this.requireSecret(),
    })
  }

  /** Elimina una licencia y sus activaciones. */
  deleteLicense(licenseId) {
    return this.request(`/v1/server/licenses/${encodeURIComponent(licenseId)}`, {
      method: "DELETE",
      key: this.requireSecret(),
    })
  }

  /** Lista los usuarios finales del proyecto: { users: [...] }. */
  listUsers() {
    return this.request("/v1/server/users", { key: this.requireSecret() })
  }

  /** Crea un usuario final con correo y contraseña: { user }. */
  createUser({ email, password, name } = {}) {
    const body = { email, password }
    if (name) body.name = name
    return this.request("/v1/server/users", { method: "POST", body, key: this.requireSecret() })
  }

  /** Bloquea o desbloquea a un usuario final: { user }. */
  setUserBanned(userId, banned) {
    return this.request(`/v1/server/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: { banned: Boolean(banned) },
      key: this.requireSecret(),
    })
  }

  /** Cambia el nombre de un usuario final: { user }. */
  renameUser(userId, name) {
    return this.request(`/v1/server/users/${encodeURIComponent(userId)}`, {
      method: "PATCH",
      body: { name },
      key: this.requireSecret(),
    })
  }

  /** Elimina un usuario final y cierra todas sus sesiones. */
  deleteUser(userId) {
    return this.request(`/v1/server/users/${encodeURIComponent(userId)}`, {
      method: "DELETE",
      key: this.requireSecret(),
    })
  }
}

export default CraftAuth
