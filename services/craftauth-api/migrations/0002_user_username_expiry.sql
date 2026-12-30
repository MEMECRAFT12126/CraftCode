-- Usuarios con usuario, contraseña y fecha de expiración.
-- El correo deja de ser obligatorio para entrar: el usuario final inicia sesión con su nombre
-- de usuario (o con su correo, si lo tiene) y una contraseña cualquiera.
-- expires_at NULL significa que la cuenta no caduca.
ALTER TABLE end_users ADD COLUMN username TEXT;
ALTER TABLE end_users ADD COLUMN expires_at INTEGER;

-- Los usuarios que ya existían usan su correo como nombre de usuario.
UPDATE end_users SET username = lower(email) WHERE username IS NULL OR username = '';

CREATE UNIQUE INDEX IF NOT EXISTS end_users_project_username ON end_users(project_id, username);
