PRAGMA foreign_keys = ON;

CREATE TABLE identities_next (
  provider TEXT NOT NULL CHECK (provider IN ('email', 'google', 'kakao', 'naver', 'github')),
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject)
);
INSERT INTO identities_next(provider, subject, user_id) SELECT provider, subject, user_id FROM identities;
DROP TABLE identities;
ALTER TABLE identities_next RENAME TO identities;
CREATE INDEX identities_user ON identities(user_id);

ALTER TABLE oauth_flows ADD COLUMN provider TEXT NOT NULL DEFAULT 'google';
ALTER TABLE pending_google ADD COLUMN provider TEXT NOT NULL DEFAULT 'google';

CREATE TABLE passkeys (
  credential_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key_jwk TEXT NOT NULL,
  alg INTEGER NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT NOT NULL DEFAULT '[]',
  device_name TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
CREATE INDEX passkeys_user ON passkeys(user_id);

CREATE TABLE webauthn_challenges (
  hash TEXT PRIMARY KEY,
  browser_hash TEXT NOT NULL,
  user_id TEXT,
  kind TEXT NOT NULL CHECK (kind IN ('register', 'login')),
  sso_request TEXT,
  return_url TEXT,
  expires_at INTEGER NOT NULL
);
CREATE INDEX webauthn_challenges_expiry ON webauthn_challenges(expires_at);
