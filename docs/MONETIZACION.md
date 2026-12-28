# CraftCode · Monetización e inversores

Fecha: 2026-12-28. Plan de ingresos para sostener CraftCode sin cerrar el plan Básico.

## 1. Líneas de ingreso

### Suscripciones (ingreso principal)
| Plan | Precio | Qué incluye |
| --- | --- | --- |
| Básico | 0 € | App de escritorio, 5 h/día con los modelos incluidos, sesiones en la nube, chat web, editor de vídeo, comunidad. |
| Pro | 9,99 €/mes | Hasta 12 h/día con modelos incluidos, modelos premium, voces avanzadas, exportar diagramas, soporte por correo. |
| Premium | 19,99 €/mes | Horas ilimitadas con modelos incluidos, varios dispositivos, acceso anticipado, soporte prioritario. |

Regla del límite diario: las **5 horas/día** aplican solo a los modelos que pone CraftCode.
Si el usuario conecta su propio proveedor (API key propia), no hay límite de CraftCode: paga
directamente a su proveedor. El contador debe vivir en `account-api` (tabla `daily_usage`)
y consultarse desde la app antes de usar un modelo incluido.

### Publicidad self-service (web + app)
Página `/promocion` con formulario público y revisión manual desde el panel de administración.

| Plan | Precio | Dónde aparece |
| --- | --- | --- |
| Web | 9 €/semana | Tarjeta en la página de Promoción. |
| App | 15 €/semana | Tarjeta dentro de la app de escritorio. |
| Web + App | 19 €/semana | Ambos, con posición preferente. |

- Endpoints: `GET /promotions?placement=web|app`, `POST /promotions`,
  `GET /admin/promotions`, `PUT /admin/promotions/:id` (`approved` / `rejected` / `pending`).
- Reglas: sin anuncios engañosos, apuestas ilegales ni contenido para adultos.
- Cobro: al aprobar, enviar enlace de pago (Stripe / Lemon Squeezy) y activar `status='approved'`
  con fecha de fin. Próximo paso técnico: campos `paid_until` y webhook de pago.

### Crowdfunding y patrocinios
- Campaña de lanzamiento con recompensas: rol especial en Discord, nombre en los créditos,
  funciones votadas por la comunidad, edición «Fundador» de por vida.
- Patrocinio de una función concreta (por ejemplo, «Editor de vídeo con voz» patrocinado por una marca).
- Plataformas sugeridas: Kickstarter / Indiegogo (internacional) o una página propia con pagos
  recurrentes (GitHub Sponsors, Ko-fi, Patreon). No prometer rentabilidades.

### Inversores y alianzas
Qué enseñar a un inversor:
- **Tracción**: usuarios activos diarios/semana, sesiones creadas, mensajes, retención D7/D30
  (ya hay base: cuentas, dispositivos, sesiones sincronizadas y ranking de Discord).
- **Ingresos recurrentes (MRR)**: suscripciones Pro/Premium + anuncios semanales.
- **Coste variable bajo**: los modelos gratuitos tienen límite diario; el usuario avanzado trae su
  propia clave. El coste por usuario se controla con el límite de 5 h/día.
- **Distribución**: web, app de escritorio, Discord y ranking público.
- **Diferenciador**: editor de vídeo con voz y sonido integrado, sesiones en la nube y chat web.

## 2. Qué falta para cobrar de verdad
1. Pasarela de pago (Stripe Checkout o Lemon Squeezy) y tabla `subscriptions` en `account-api`.
2. Contador `daily_usage` (user_id, day, seconds) + endpoint `/usage` y comprobación en la app.
3. Aplicar migración `0009_promotions.sql` en D1 y desplegar el Worker.
4. Página de gracias / estado de suscripción en el panel web.
5. Panel de administración de promociones en `admin.html` (aprobar/rechazar desde la web).

## 3. Aviso
Las cifras son una propuesta de precios de lanzamiento, no ingresos garantizados. Se deben
validar con usuarios reales antes de fijar precios definitivos.
