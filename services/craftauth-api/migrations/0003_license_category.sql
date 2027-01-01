-- Clasificación de licencias (estándar, prueba, pro, empresa, lifetime, suscripción…).
ALTER TABLE licenses ADD COLUMN category TEXT NOT NULL DEFAULT 'standard';

CREATE INDEX IF NOT EXISTS licenses_category ON licenses(category);
