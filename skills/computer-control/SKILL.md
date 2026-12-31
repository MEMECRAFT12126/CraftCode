---
name: computer-control
description: "Control oficial del ordenador de CraftCode. Úsala cuando el usuario pida mover el ratón, hacer clic, escribir con el teclado, abrir una web o una app, buscar algo en el navegador, hacer scroll o tomar una captura de pantalla para ver qué hay en la pantalla. También maneja CraftCoder Web: la página donde CraftCode navega la web de CraftCode con un cursor visible. Ejemplos: «abre YouTube y busca X», «entra a mi correo y resume los últimos correos», «abre la web y pulsa Descargar»."
---

# Computer Control — ratón, teclado y capturas

Controla el equipo del usuario como lo haría una persona: mira la pantalla con una captura, mueve el ratón, hace clic, escribe y vuelve a mirar para comprobar el resultado. Trabaja en Windows (ratón y teclado usan la API de Windows; las capturas funcionan también con Pillow o PowerShell).

## Regla de oro

**Mira antes de actuar y comprueba después.** Haz siempre una captura al empezar para saber dónde está todo, y otra al terminar para confirmar que la acción salió bien. Si una acción no cambió la pantalla, corrige el rumbo.

## Modo rápido (importante)

El tiempo se va en cada respuesta del modelo, no en el ratón. Cada llamada al tool `computer` cuesta una respuesta del modelo. Por eso:

1. **Agrupa pasos con `batch`.** Una sola llamada al tool `computer` con `action: "batch"` ejecuta varios pasos seguidos y devuelve **una sola captura** al final. Así haces en 1 llamada lo que antes eran 6: enfocar, escribir, pulsar Enter, esperar y capturar.
2. **No captures de más.** Haz una captura al empezar y otra al final de cada grupo de pasos. No captures entre paso y paso si no necesitas ver el resultado.
3. **Usa atajos y URLs directas.** En el navegador, `ctrl+l` enfoca la barra de direcciones: escribe la URL directamente en vez de buscar en Google. En Gmail puedes abrir búsquedas con `https://mail.google.com/mail/u/0/#search/<consulta>` (por ejemplo `is:unread`, `is:important`, `category:updates`, `from:alguien`).
4. **No recorras listas largas.** No pases página por página un buzón de cientos de correos: usa búsquedas de Gmail y limita la revisión a lo que el usuario pidió. Con 10–20 llamadas al tool debe bastar para revisar y responder el correo.
5. **Si el usuario ya pidió responder o enviar, hazlo.** Su petición explícita («responde los importantes», «envía esto») es la autorización. No termines solo con borradores o capturas sin enviar: responde y comprueba con una captura que el correo salió. No respondas a remitentes automáticos (`noreply`, `notifications@github.com`), alertas de seguridad ni correos sospechosos de phishing; solo informa de ellos.

Ejemplo de `batch` en el tool `computer` (una llamada):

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

Pasos de `batch`: `move`, `click`, `drag`, `scroll`, `type`, `key`, `wait` (con `ms`) y `screenshot` (una sola captura al final del lote).

### Responder un correo en Gmail (flujo corto)

1. Búsqueda directa: `batch` con `ctrl+l` + URL `#search/<consulta>` + `enter` + `wait 2500` + `screenshot`.
2. Abrir el hilo: `click` en la fila + `wait 1200` + `screenshot`.
3. Leer, y si hay que responder: `batch` con `key r`, `wait 1200`, `type "<respuesta>"`, `wait 400`, `screenshot`.
4. Enviar: `batch` con `key ctrl+enter` (o clic en Enviar), `wait 1500`, `screenshot` para confirmar que aparece «Enviado» o el mensaje en el hilo.

Si un cuadro de diálogo tapa la pantalla, ciérralo una vez (Esc o clic en Cancelar) y sigue; no repitas el clic a ciegas.

## Script

`scripts/computer_control.py` (Python 3, sin dependencias obligatorias; usa `Pillow` si está instalado para capturas y, si no, PowerShell).

| Acción | Comando |
| --- | --- |
| Ver la pantalla | `python scripts/computer_control.py screenshot [ruta.png]` |
| Tamaño de pantalla | `python scripts/computer_control.py screen` |
| Mover el ratón | `python scripts/computer_control.py move 640 360` |
| Hacer clic | `python scripts/computer_control.py click 640 360 [--button right] [--double]` |
| Escribir texto | `python scripts/computer_control.py type "hola mundo"` |
| Pulsar teclas | `python scripts/computer_control.py key enter` · `key ctrl+l` · `key alt+tab` |
| Hacer scroll | `python scripts/computer_control.py scroll -5` (positivo = arriba) |
| Abrir una URL | `python scripts/computer_control.py open https://www.youtube.com` |
| Esperar | `python scripts/computer_control.py wait 1.5` |
| Manejar CraftCoder Web | `python scripts/computer_control.py web open planes` |

Rutas por defecto: las capturas se guardan en la carpeta actual como `craftcode-screen-<hora>.png` si no das una ruta. Usa una ruta dentro de la carpeta temporal del proyecto o del usuario.

## Cómo navegar de verdad

1. **Ver.** `screenshot`. Lee la imagen con tus herramientas de visión: fíjate en la barra de direcciones del navegador, botones, campos y resultados.
2. **Abrir.** `open https://www.youtube.com` (o la URL que pida el usuario). Espera 2–3 s con `wait` y vuelve a capturar.
3. **Buscar.** Haz clic en el campo de búsqueda con `click X Y`, escribe con `type "consulta"` y pulsa `key enter`. Vuelve a capturar y lee los resultados.
4. **Responder o resumir.** Si el usuario pide un resumen de su correo, abre el correo en el navegador, lee las capturas y resume. Si pide responder, redacta en el cuadro de texto con `type` y confirma con el botón Enviar/Escribir; verifica con otra captura antes de decir que se envió.

Si el navegador no está abierto, `open` lo abre en el predeterminado. Para cambiar de ventana usa `key alt+tab`. En Chrome/Edge, `key ctrl+l` enfoca la barra de direcciones.

## CraftCoder Web (web de CraftCode con cursor visible)

CraftCoder Web es la página `/craftcoder` de la web de CraftCode. Muestra la web real dentro de un marco y un **cursor visible** que se mueve a cada elemento que toca CraftCode, con su clic. El agente la controla por el puente local:

1. Arranca el puente en una terminal: `bun services/craftcode-website/scripts/craftcoder-bridge.mjs` (escucha en `http://127.0.0.1:8788`).
2. Abre `http://127.0.0.1:4173/craftcoder` en el navegador (o la URL publicada). La página se conecta sola al puente.
3. Desde el chat o la terminal ejecuta acciones:

```bash
python scripts/computer_control.py web open planes
python scripts/computer_control.py web search "Pro"
python scripts/computer_control.py web click "Descargar"
python scripts/computer_control.py web click "Empezar con Pro"
python scripts/computer_control.py web read
python scripts/computer_control.py web scroll down
python scripts/computer_control.py web back
```

Cada acción mueve el cursor visible hasta el objetivo, lo pulsa si toca y devuelve el resultado (por ejemplo, el texto leído de la página). Si el puente no está conectado, el script lo dice; abre CraftCoder Web y vuelve a intentarlo.

## Límites y seguridad

- No escribas ni pegues tokens, contraseñas ni códigos de verificación en ninguna web. Si el usuario los dicta, recuérdale que los guarde en **Configuración → Secretos**.
- No envíes correos, compras ni mensajes sin que el usuario lo pida explícitamente. Si lo pide, confirma con una captura antes de dar el envío por hecho.
- No cierres sesiones ni cambies contraseñas del usuario.
- Si el foco del ratón o del teclado no está en la ventana correcta, corrige con `key alt+tab` o `open` y vuelve a capturar.
