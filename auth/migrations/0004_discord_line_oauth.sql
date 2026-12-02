PRAGMA foreign_keys = ON;

CREATE TABLE identities_next (
  provider TEXT NOT NULL CHECK (provider IN ('email', 'google', 'kakao', 'naver', 'github', 'discord', 'line')),
  subject TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (provider, subject)
);
INSERT INTO identities_next(provider, subject, user_id) SELECT provider, subject, user_id FROM identities;
DROP TABLE identities;
ALTER TABLE identities_next RENAME TO identities;
CREATE INDEX identities_user ON identities(user_id);
