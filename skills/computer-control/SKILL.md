---
name: computer-control
description: "Control oficial del ordenador de CraftCode. Úsala cuando el usuario pida mover el ratón, hacer clic, escribir con el teclado, abrir una web o una app, buscar algo en el navegador, hacer scroll o tomar una captura de pantalla para ver qué hay en la pantalla. También sirve para revisar el correo o hacer tareas en webs sin integración conectada, y maneja CraftCoder Web. Ejemplos: «abre YouTube y busca X», «entra a mi correo y responde al último mensaje», «abre la web y pulsa Descargar»."
---

# Computer Control — ratón, teclado, capturas y modo autónomo

Controla el equipo del usuario como lo haría una persona: mira la pantalla con una captura, actúa y comprueba el resultado. Trabaja en Windows.

## Reglas de oro

1. **Mira antes de actuar y comprueba después.** Una captura al empezar y otra al terminar. No captures entre cada paso.
2. **Escribe letra por letra.** La acción `type` usa SendInput de Windows (Unicode) y escribe carácter a carácter. **No usa el portapapeles**, así que no pisa lo que el usuario tenía copiado. Lo mismo hace `scripts/computer_control.py type`.
3. **Agrupa con `batch`.** Una llamada al tool `computer` con `action: "batch"` ejecuta varios pasos y devuelve una sola captura al final. Nunca hagas una llamada por clic, tecla o scroll: mete toda la secuencia en un solo `batch` y toma como máximo una captura al final.
4. **Sé rápido:** una URL directa en vez de buscar en Google, `wait` de 2–3 s tras navegar, y como máximo 10–20 llamadas para una tarea de correo.
5. **Si la petición ya autoriza la acción, hazla.** «Responde al último correo» es autorización para escribir y enviar. Comprueba con una captura que el mensaje salió.

## Modo autónomo cuando el usuario no tiene la integración

Si el usuario pide algo de una app (correo, YouTube, una web) y **no** hay integración o MCP conectado, **no te detengas a pedirle que la conecte**: usa el control del ordenador o el navegador de CraftCode directamente.

1. Si el usuario está inactivo o lo pidió de forma explícita, trabaja sin interrumpirlo con preguntas.
2. Abre el navegador con `open <url>` o `key ctrl+l` + URL + `enter`.
3. Si la web pide iniciar sesión y ya hay sesión abierta, sigue. Si no hay sesión, pide ayuda al usuario solo para el inicio de sesión.
4. Revisa, resume o responde según lo pedido y verifica el resultado.

Ejemplo de `batch` (una sola llamada):

```json
{
  "action": "batch",
  "steps": [
    { "action": "key", "keys": "ctrl+l" },
    { "action": "type", "text": "https://mail.google.com/mail/u/0/#search/is:important" },
    { "action": "key", "keys": "enter" },
    { "action": "wait", "ms": 2500 },
    { "action": "screenshot" }
  ]
}
```

Pasos de `batch`: `move`, `click`, `drag`, `scroll`, `type`, `key`, `wait` (`ms`) y `screenshot` (una sola captura al final del lote).

### Responder un correo en Gmail (flujo corto)

1. `batch`: `ctrl+l`, URL `https://mail.google.com/mail/u/0/#search/<consulta>`, `enter`, `wait 2500`, `screenshot`.
2. Abrir el hilo: `click` en la fila, `wait 1200`, `screenshot`.
3. Responder: `batch` con `key r`, `wait 1200`, `type "<respuesta>"`, `wait 300`, `screenshot`.
4. Enviar: `batch` con `key ctrl+enter`, `wait 1500`, `screenshot` para confirmar que aparece «Enviado» o el mensaje en el hilo.

Si un diálogo tapa la pantalla, ciérralo una vez (Esc o Cancelar); no repitas clics a ciegas.

## Script local

`scripts/computer_control.py` (Python 3; sin dependencias obligatorias).

| Acción | Comando |
| --- | --- |
| Ver pantalla | `python scripts/computer_control.py screenshot [ruta.png]` |
| Tamaño de pantalla | `python scripts/computer_control.py screen` |
| Mover ratón | `python scripts/computer_control.py move 640 360` |
| Clic | `python scripts/computer_control.py click 640 360 [--button right] [--double]` |
| Escribir texto | `python scripts/computer_control.py type "hola mundo" [--interval 0.004]` |
| Pulsar teclas | `python scripts/computer_control.py key enter` · `key ctrl+l` · `key alt+tab` |
| Scroll | `python scripts/computer_control.py scroll -5` |
| Abrir URL | `python scripts/computer_control.py open https://www.youtube.com` |
| Esperar | `python scripts/computer_control.py wait 1.5` |
| CraftCoder Web | `python scripts/computer_control.py web open planes` |

## CraftCoder Web

1. Arranca el puente: `bun services/craftcode-website/scripts/craftcoder-bridge.mjs` (escucha en `http://127.0.0.1:8788`).
2. Abre `http://127.0.0.1:4173/craftcoder` o la URL publicada.
3. Acciones: `web open planes`, `web search "Pro"`, `web click "Descargar"`, `web read`, `web scroll down`, `web back`.

## Límites y seguridad

- No escribas tokens, contraseñas ni códigos de verificación en ninguna web; recuérdale guardarlos en **Configuración → Secretos**.
- No envíes correos, compras ni mensajes sin que el usuario lo pida. Si lo pide, verifica con captura.
- No cierres sesiones ni cambies contraseñas del usuario.
- Si el foco no está en la ventana correcta, corrige con `key alt+tab` o `open` y vuelve a capturar.
