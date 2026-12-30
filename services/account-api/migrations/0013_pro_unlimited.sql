-- Plan Pro pasa a ser el plan máximo (ilimitado) y Premium se oculta.
-- Los usuarios que tenían Premium pasan a Pro para no perder el límite ilimitado.

UPDATE plans
SET daily_seconds = 0,
    description = 'Modelos incluidos sin límite de horas.',
    active = 1,
    updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE id = 'pro';

UPDATE user_plans
SET plan_id = 'pro',
    updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE plan_id = 'premium';

UPDATE plans
SET active = 0,
    description = 'Plan antiguo, oculto.',
    updated_at = CAST(strftime('%s', 'now') AS INTEGER) * 1000
WHERE id = 'premium';
