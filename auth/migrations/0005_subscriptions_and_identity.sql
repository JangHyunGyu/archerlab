PRAGMA foreign_keys = ON;

ALTER TABLE users ADD COLUMN adult_verified_at INTEGER;
ALTER TABLE users ADD COLUMN adult_verified_until INTEGER;
ALTER TABLE users ADD COLUMN adult_verify_method TEXT;
ALTER TABLE users ADD COLUMN adult_ci_hash TEXT;

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  sku TEXT NOT NULL REFERENCES products(sku),
  provider TEXT NOT NULL,
  channel_key TEXT NOT NULL DEFAULT '',
  billing_key_enc TEXT NOT NULL,
  card_name TEXT NOT NULL DEFAULT '',
  card_last4 TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL CHECK (currency IN ('KRW', 'USD')),
  amount INTEGER NOT NULL CHECK (amount > 0),
  credit_grant INTEGER NOT NULL CHECK (credit_grant >= 0),
  status TEXT NOT NULL CHECK (status IN ('active', 'past_due', 'cancelled', 'expired')),
  current_period_start INTEGER NOT NULL,
  current_period_end INTEGER NOT NULL,
  next_billing_at INTEGER,
  cancel_at_period_end INTEGER NOT NULL DEFAULT 0 CHECK (cancel_at_period_end IN (0, 1)),
  retry_count INTEGER NOT NULL DEFAULT 0,
  last_order_id TEXT,
  last_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  cancelled_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_subscriptions_user ON subscriptions(user_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_subscriptions_due ON subscriptions(status, cancel_at_period_end, next_billing_at);

CREATE TABLE IF NOT EXISTS identity_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'rejected', 'expired')),
  is_adult INTEGER NOT NULL DEFAULT 0 CHECK (is_adult IN (0, 1)),
  ci_hash TEXT,
  created_at INTEGER NOT NULL,
  verified_at INTEGER,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_identity_verifications_user ON identity_verifications(user_id, created_at DESC);

UPDATE products SET active = 0, updated_at = 1765094400 WHERE sku = 'credits_1000';

INSERT INTO products (
  sku, service_key, kind, title_ko, title_en, description_ko, description_en,
  currency, amount, credit_grant, feature_key, duration_days, active, sort_order, created_at, updated_at
) VALUES
  ('sub_starter_krw', 'shared', 'subscription', 'Starter 월간 멤버십', 'Starter Monthly',
   '매월 6,800 크레딧 지급(매월 리셋) + 페르소나 4번 슬롯 무료', '6,800 Credits/month (monthly reset) + Persona Slot 4 unlocked',
   'KRW', 4900, 6800, 'starter', 30, 1, 1, 1765094400, 1765094400),
  ('sub_plus_krw', 'shared', 'subscription', 'Plus 월간 멤버십', 'Plus Monthly',
   '매월 15,000 크레딧 지급(매월 리셋) + 전 서비스 Pro 번들 + 페르소나 4번 슬롯', '15,000 Credits/month (monthly reset) + All-Service Pro Bundle + Persona Slot 4',
   'KRW', 9900, 15000, 'plus', 30, 1, 2, 1765094400, 1765094400),
  ('sub_pro_krw', 'shared', 'subscription', 'Pro 월간 멤버십', 'Pro Monthly',
   '매월 32,000 크레딧 지급(매월 리셋) + 전 서비스 Pro 번들 + 페르소나 4·5번 슬롯', '32,000 Credits/month (monthly reset) + All-Service Pro Bundle + Persona Slots 4 & 5',
   'KRW', 19900, 32000, 'pro', 30, 1, 3, 1765094400, 1765094400),
  ('sub_starter_usd', 'shared', 'subscription', 'Starter 월간 멤버십 (USD)', 'Starter Monthly',
   '매월 6,800 크레딧 지급(매월 리셋) + 페르소나 4번 슬롯 무료', '6,800 Credits/month (monthly reset) + Persona Slot 4 unlocked',
   'USD', 399, 6800, 'starter', 30, 1, 4, 1765094400, 1765094400),
  ('sub_plus_usd', 'shared', 'subscription', 'Plus 월간 멤버십 (USD)', 'Plus Monthly',
   '매월 15,000 크레딧 지급(매월 리셋) + 전 서비스 Pro 번들 + 페르소나 4번 슬롯', '15,000 Credits/month (monthly reset) + All-Service Pro Bundle + Persona Slot 4',
   'USD', 799, 15000, 'plus', 30, 1, 5, 1765094400, 1765094400),
  ('sub_pro_usd', 'shared', 'subscription', 'Pro 월간 멤버십 (USD)', 'Pro Monthly',
   '매월 32,000 크레딧 지급(매월 리셋) + 전 서비스 Pro 번들 + 페르소나 4·5번 슬롯', '32,000 Credits/month (monthly reset) + All-Service Pro Bundle + Persona Slots 4 & 5',
   'USD', 1599, 32000, 'pro', 30, 1, 6, 1765094400, 1765094400),
  ('credits_3000', 'shared', 'credits', '크레딧 3,000 충전', '3,000 Credits',
   '영구 이월 공용 크레딧 3,000 충전 (모든 언어·서비스 공유)', '3,000 permanent shared credits across all languages and apps',
   'KRW', 3000, 3000, '', NULL, 1, 10, 1765094400, 1765094400),
  ('credits_3000_usd', 'shared', 'credits', '크레딧 3,000 충전 (USD)', '3,000 Credits',
   '영구 이월 공용 크레딧 3,000 충전 (모든 언어·서비스 공유)', '3,000 permanent shared credits across all languages and apps',
   'USD', 249, 3000, '', NULL, 1, 11, 1765094400, 1765094400),
  ('credits_5000', 'shared', 'credits', '크레딧 5,300 충전 (+6%)', '5,300 Credits (+6%)',
   '영구 이월 공용 크레딧 5,300 충전 (모든 언어·서비스 공유)', '5,300 permanent shared credits (+6% bonus)',
   'KRW', 5000, 5300, '', NULL, 1, 20, 1765094400, 1765094400),
  ('credits_5000_usd', 'shared', 'credits', '크레딧 5,300 충전 (+6%, USD)', '5,300 Credits (+6%)',
   '영구 이월 공용 크레딧 5,300 충전 (모든 언어·서비스 공유)', '5,300 permanent shared credits (+6% bonus)',
   'USD', 399, 5300, '', NULL, 1, 21, 1765094400, 1765094400),
  ('credits_10000', 'shared', 'credits', '크레딧 11,000 충전 (+10%)', '11,000 Credits (+10%)',
   '영구 이월 공용 크레딧 11,000 충전 (모든 언어·서비스 공유)', '11,000 permanent shared credits (+10% bonus)',
   'KRW', 10000, 11000, '', NULL, 1, 30, 1765094400, 1765094400),
  ('credits_10000_usd', 'shared', 'credits', '크레딧 11,000 충전 (+10%, USD)', '11,000 Credits (+10%)',
   '영구 이월 공용 크레딧 11,000 충전 (모든 언어·서비스 공유)', '11,000 permanent shared credits (+10% bonus)',
   'USD', 799, 11000, '', NULL, 1, 31, 1765094400, 1765094400),
  ('credits_30000', 'shared', 'credits', '크레딧 34,500 충전 (+15%)', '34,500 Credits (+15%)',
   '영구 이월 공용 크레딧 34,500 충전 (모든 언어·서비스 공유)', '34,500 permanent shared credits (+15% bonus)',
   'KRW', 30000, 34500, '', NULL, 1, 40, 1765094400, 1765094400),
  ('credits_30000_usd', 'shared', 'credits', '크레딧 34,500 충전 (+15%, USD)', '34,500 Credits (+15%)',
   '영구 이월 공용 크레딧 34,500 충전 (모든 언어·서비스 공유)', '34,500 permanent shared credits (+15% bonus)',
   'USD', 2299, 34500, '', NULL, 1, 41, 1765094400, 1765094400),
  ('credits_50000', 'shared', 'credits', '크레딧 60,000 충전 (+20%)', '60,000 Credits (+20%)',
   '영구 이월 공용 크레딧 60,000 충전 (모든 언어·서비스 공유)', '60,000 permanent shared credits (+20% bonus)',
   'KRW', 50000, 60000, '', NULL, 1, 50, 1765094400, 1765094400),
  ('credits_50000_usd', 'shared', 'credits', '크레딧 60,000 충전 (+20%, USD)', '60,000 Credits (+20%)',
   '영구 이월 공용 크레딧 60,000 충전 (모든 언어·서비스 공유)', '60,000 permanent shared credits (+20% bonus)',
   'USD', 3799, 60000, '', NULL, 1, 51, 1765094400, 1765094400)
ON CONFLICT(sku) DO UPDATE SET
  service_key = excluded.service_key,
  kind = excluded.kind,
  title_ko = excluded.title_ko,
  title_en = excluded.title_en,
  description_ko = excluded.description_ko,
  description_en = excluded.description_en,
  currency = excluded.currency,
  amount = excluded.amount,
  credit_grant = excluded.credit_grant,
  feature_key = excluded.feature_key,
  duration_days = excluded.duration_days,
  active = excluded.active,
  sort_order = excluded.sort_order,
  updated_at = excluded.updated_at;
