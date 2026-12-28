import { test, expect } from "@playwright/test"

const EMAIL = `craftcode-ui-${Date.now()}@example.com`
const PASSWORD = "secret123"

test("registro, sesión persistente y cierre de sesión en el panel web", async ({ page }) => {
  const errors: string[] = []
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text())
  })
  page.on("pageerror", (err) => errors.push(err.message()))

  await page.goto("/dashboard.html", { waitUntil: "networkidle" })

  // Modo registro visible y campo de confirmar aparece
  await page.click("#toggle-register")
  await expect(page.locator("#login-submit")).toHaveText("Crear cuenta")
  await expect(page.locator("#confirm-field")).toBeVisible()

  await page.fill("#email", EMAIL)
  await page.fill("#password", PASSWORD)
  await page.fill("#password-confirm", PASSWORD)
  await page.click("#login-submit")

  // Vista de app tras registro
  await expect(page.locator("#app-view")).toBeVisible()
  await expect(page.locator("#login-view")).toBeHidden()
  await expect(page.locator("#user-email")).toHaveText(EMAIL)
  await expect(page.locator("#devices-list .empty")).toBeVisible()
  await expect(page.locator("#sessions-list .empty")).toBeVisible()

  // La racha diaria se registra al entrar y se muestra en el panel
  await expect(page.locator("#streak-panel")).toBeVisible()
  await expect(page.locator("#streak-current")).toHaveText("1 día")
  await expect(page.locator("#streak-status")).toHaveText("Hoy ya cuenta")

  // El botón de eliminar todas las sesiones funciona (cuenta nueva: 0 sesiones)
  page.once("dialog", (dialog) => dialog.accept())
  await page.click("#delete-all-sessions")
  await expect(page.locator("#status-message")).toHaveText("Sesiones eliminadas: 0.")
  await expect(page.locator("#sessions-list .empty")).toBeVisible()

  // Recarga mantiene la sesión
  await page.reload({ waitUntil: "networkidle" })
  await expect(page.locator("#app-view")).toBeVisible()
  await expect(page.locator("#user-email")).toHaveText(EMAIL)

  // Cierre y nuevo ingreso
  await page.click("#logout-button")
  await expect(page.locator("#login-view")).toBeVisible()
  await page.fill("#email", EMAIL)
  await page.fill("#password", PASSWORD)
  await page.click("#login-submit")
  await expect(page.locator("#app-view")).toBeVisible()
  await expect(page.locator("#user-email")).toHaveText(EMAIL)

  expect(errors).toEqual([])
})
