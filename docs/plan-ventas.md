# Plan de automatización de ventas de CraftCode

Objetivo: que una persona compre un plan en la web y reciba su cuenta premium al instante, sin intervención manual.

## Estado actual (base ya disponible)

- `services/account-api` tiene los planes (`plans`), las cuentas con su plan (`user_plans`) y el panel de administración para asignarlos a mano (`PUT /admin/accounts/:id`).
- La app recibe su plan en `GET /auth/me` y el límite diario en `GET /usage`.
- `ADMIN_EMAILS` da acceso total al dueño, sin límites de plan.

## Flujo automático propuesto

1. **Compra**: la persona entra en `/planes`, elige Pro o Premium y pulsa «Comprar».
2. **Pago**: se abre la pasarela (Stripe Checkout o Lemon Squeezy). El precio sale de `plans.price_cents` para no duplicar datos.
3. **Webhook**: la pasarela llama a un endpoint nuevo `POST /billing/webhook` en `account-api`, firmado y verificado con el secreto de la pasarela.
4. **Alta o inicio de sesión**: si la persona compró con un correo que ya existe en `users`, se le asigna el plan. Si no existe, se crea la cuenta con una contraseña temporal y se envía un correo para cambiarla.
5. **Entrega inmediata**: el webhook escribe en `user_plans` (`plan_id`, `expires_at = ahora + 30 días`). La app ve el plan nuevo en la siguiente consulta de `/auth/me` y en `/usage`.
6. **Renovación**: en cada cobro mensual se amplía `expires_at`. Si la suscripción se cancela o falla el pago, al vencer `expires_at` la cuenta vuelve sola al plan Básico (ya implementado en `planForUser`).
7. **Facturación**: la pasarela envía el recibo. `account-api` guarda `provider`, `customer_id`, `subscription_id` y el último evento para conciliar.

## Datos nuevos necesarios (migración `0013_billing.sql`)

- Tabla `billing_customers`: `user_id`, `provider`, `customer_id`, `subscription_id`, `status`, `current_period_end`.
- Tabla `billing_events`: `id`, `provider`, `event_id` (único, para no procesar dos veces), `payload`, `created_at`.

## Seguridad

- Verificar la firma del webhook y rechazar eventos repetidos con `event_id`.
- No confiar en el precio que manda el navegador: usar `price_cents` de `plans` y el `price_id` de la pasarela.
- Nunca exponer claves de la pasarela en la web (solo en `account-api` como secreto de Cloudflare Workers).
- Registrar cada cambio de plan en una tabla de auditoría.

## Puesta en marcha

1. Elegir pasarela y crear los productos con los precios de `plans`.
2. Añadir `BILLING_PROVIDER`, `BILLING_SECRET_KEY` y `BILLING_WEBHOOK_SECRET` a los secretos del Worker.
3. Publicar `/billing/webhook` y probar con los eventos de prueba de la pasarela.
4. Probar una compra real de un plan barato y comprobar `user_plans`, `/auth/me` y `/usage`.
5. Activar el botón «Comprar» en `/planes` solo cuando el webhook funcione en producción.

## Lo que no se implementa todavía

Este documento es solo el plan. No hay pasarela conectada, ni endpoint de facturación, ni botón de compra activo.
