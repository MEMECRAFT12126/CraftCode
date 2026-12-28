import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { renderMermaidSvg } from "./markdown-mermaid"

beforeAll(() => GlobalRegistrator.register())

afterAll(() => GlobalRegistrator.unregister())

// Real output from the generation test: a login flow written by Nvidia via CraftCode.
const GENERATED = `sequenceDiagram
    autonumber
    actor U as Usuario
    participant N as Aplicacion Cliente
    participant A as Proveedor de Autorizacion
    participant T as Proveedor de Token
    participant R as API de Recursos

    U->>N: Solicita iniciar sesion
    N->>A: Redirige a authorize con client_id, redirect_uri y scope
    A->>U: Muestra pantalla de autenticacion y consentimiento
    U->>A: Introduce credenciales y autoriza

    alt Autorizacion concedida
        A-->>N: Redirige con authorization code
        N->>T: Envia code, client_id y client_secret
        T-->>N: Devuelve access_token y refresh_token
        N->>R: Llama a la API con el access_token
        R-->>N: Devuelve perfil del usuario
        N-->>U: Crea la sesion y muestra el panel
    else Autorizacion denegada
        A-->>N: Redirige con error access_denied
        N-->>U: Muestra mensaje de acceso cancelado
    end`

test("dibuja el diagrama de secuencia generado por la IA", async () => {
  const svg = await renderMermaidSvg(GENERATED)

  expect(svg).toContain("<svg")
  expect(svg).toContain("Usuario")
  expect(svg).toContain("access_token")
  expect(svg).toContain("Autorizacion concedida")
})
