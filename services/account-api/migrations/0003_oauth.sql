-- CraftCode account API: OAuth identities and login flow state.
--
-- Adds email verification to users (OAuth-only users are verified by their
-- provider), a table linking (provider, provider_user_id) to a local user, and
-- short-lived state / pending-confirmation records used by the redirect flow.
--
-- Deliberately does NOT rebuild `users`: password_hash stays NOT NULL and
-- OAuth-only accounts get an unusable hash of a random secret, so password login
-- can never succeed for them while the schema and foreign keys stay untouched.

ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0;

CREATE TABLE oauth_accounts (
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, provider_user_id)
);

CREATE INDEX oauth_accounts_user ON oauth_accounts(user_id);

CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX oauth_states_expiry ON oauth_states(expires_at);

CREATE TABLE oauth_pending (
  nonce TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  email_verified INTEGER NOT NULL,
  target_user_id TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX oauth_pending_expiry ON oauth_pending(expires_at);
