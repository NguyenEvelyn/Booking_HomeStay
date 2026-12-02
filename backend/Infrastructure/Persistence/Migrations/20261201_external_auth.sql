CREATE TABLE IF NOT EXISTS external_identities (
  provider TEXT NOT NULL CHECK (provider IN ('Google', 'Facebook')),
  subject TEXT NOT NULL,
  user_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject),
  UNIQUE (user_id, provider)
);

CREATE TABLE IF NOT EXISTS external_auth_grants (
  grant_hash TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('Google', 'Facebook')),
  subject TEXT NOT NULL,
  email TEXT,
  full_name TEXT NOT NULL,
  email_verified BOOLEAN NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  otp_hash TEXT,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  link_user_id BIGINT
);
CREATE INDEX IF NOT EXISTS ix_external_auth_grants_expires_at ON external_auth_grants(expires_at);
