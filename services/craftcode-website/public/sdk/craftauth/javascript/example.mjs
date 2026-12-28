// Ejemplo de uso del SDK de JavaScript de CraftAuth.
// Cambia la URL, las claves y los datos por los de tu proyecto.
//
//   node example.mjs

import { CraftAuth, CraftAuthError } from "./craftauth.mjs"

const API_URL = "https://craftauth-api-production.bddjf00.workers.dev"
const PUBLIC_KEY = "pk_live_TU_CLAVE_PUBLICA"
const SECRET_KEY = "sk_live_TU_CLAVE_SECRETA" // Solo en tu servidor. Nunca la pongas en una app o web pública.

// ---------- En la app (cliente) ----------
const auth = new CraftAuth({ apiUrl: API_URL, apiKey: PUBLIC_KEY })

try {
  console.log("Conexión:", await auth.ping())

  // Licencia: validar y activar en este dispositivo
  const validation = await auth.validateLicense({ licenseKey: "CA-XXXX-XXXX-XXXX-XXXX", deviceId: "mi-equipo" })
  console.log("Licencia válida:", validation.valid, validation.reason ?? validation.license?.plan)

  const activation = await auth.activateLicense({
    licenseKey: "CA-XXXX-XXXX-XXXX-XXXX",
    deviceId: "mi-equipo",
    deviceName: "PC de casa",
  })
  console.log("Activación:", activation.valid, activation.license?.activations)

  // Usuarios: registrar e iniciar sesión
  const session = await auth.login({ email: "ana@correo.com", password: "Password123" })
  console.log("Sesión de", session.user.email, "token:", session.token.slice(0, 8) + "…")
  console.log("Usuario actual:", await auth.me(session.token))
  await auth.logout(session.token)
} catch (error) {
  if (error instanceof CraftAuthError) console.error("CraftAuth:", error.status, error.code, error.message)
  else throw error
}

// ---------- En tu servidor (solo con la clave secreta) ----------
const server = new CraftAuth({ apiUrl: API_URL, apiKey: SECRET_KEY })

try {
  const created = await server.createLicenses({ plan: "pro", maxActivations: 2, count: 1, note: "Cliente ejemplo" })
  console.log("Licencia creada:", created.licenses[0].key)

  const user = await server.createUser({ email: "nuevo@correo.com", password: "Password123", name: "Nuevo" })
  console.log("Usuario creado:", user.user.id, user.user.email)
} catch (error) {
  if (error instanceof CraftAuthError) console.error("CraftAuth (servidor):", error.status, error.code, error.message)
  else throw error
}
