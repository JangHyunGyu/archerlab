PRAGMA foreign_keys = ON;

ALTER TABLE email_challenges ADD COLUMN return_url TEXT;
ALTER TABLE oauth_flows ADD COLUMN return_url TEXT;
ALTER TABLE pending_google ADD COLUMN return_url TEXT;

CREATE TABLE IF NOT EXISTS products (
  sku TEXT PRIMARY KEY,
  service_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('credits', 'entitlement', 'subscription')),
  title_ko TEXT NOT NULL,
  title_en TEXT NOT NULL,
  description_ko TEXT NOT NULL DEFAULT '',
  description_en TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'KRW' CHECK (currency IN ('KRW', 'USD')),
  amount INTEGER NOT NULL CHECK (amount >= 0),
  credit_grant INTEGER NOT NULL DEFAULT 0 CHECK (credit_grant >= 0),
  feature_key TEXT NOT NULL DEFAULT '',
  duration_days INTEGER CHECK (duration_days IS NULL OR duration_days > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 100,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS billing_orders (
  order_id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  sku TEXT NOT NULL REFERENCES products(sku),
  service_key TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_payment_key TEXT UNIQUE,
  currency TEXT NOT NULL DEFAULT 'KRW',
  amount INTEGER NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL CHECK (status IN (
    'created', 'checkout_started', 'paid', 'fulfilled',
    'failed', 'cancelled', 'refund_requested', 'refunded', 'partial_refunded'
  )),
  terms_version TEXT NOT NULL,
  return_url TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  paid_at INTEGER,
  fulfilled_at INTEGER,
  refunded_at INTEGER,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_billing_orders_user ON billing_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_billing_orders_expiry ON billing_orders(status, expires_at);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  order_id TEXT,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
  received_at INTEGER NOT NULL,
  processed_at INTEGER,
  PRIMARY KEY (provider, event_id)
);

CREATE TABLE IF NOT EXISTS user_entitlements (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_key TEXT NOT NULL,
  feature_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'expired', 'revoked')),
  source_order_id TEXT NOT NULL REFERENCES billing_orders(order_id),
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_entitlements_lookup ON user_entitlements(user_id, service_key, status);

CREATE TABLE IF NOT EXISTS billing_consents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES billing_orders(order_id),
  doc_type TEXT NOT NULL,
  doc_version TEXT NOT NULL,
  consented_at INTEGER NOT NULL,
  ip_hash TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_billing_consents_user ON billing_consents(user_id, consented_at DESC);

CREATE TABLE IF NOT EXISTS credit_fulfillments (
  order_id TEXT PRIMARY KEY REFERENCES billing_orders(order_id),
  user_id TEXT NOT NULL,
  credit_amount INTEGER NOT NULL CHECK (credit_amount > 0),
  status TEXT NOT NULL CHECK (status IN ('pending', 'credited', 'reversed', 'failed')),
  wallet_event_key TEXT UNIQUE,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  updated_at INTEGER NOT NULL
);

INSERT OR IGNORE INTO products (
  sku, service_key, kind, title_ko, title_en, description_ko, description_en,
  currency, amount, credit_grant, feature_key, duration_days, active, sort_order, created_at, updated_at
) VALUES
  ('credits_1000', 'shared', 'credits', '크레딧 1,000원 충전', '1,000 Credits',
   '하렘·큐피드 프리토킹·메이트 공용 크레딧 1,000원 충전', '1,000 shared credits for Harem, Cupid FreeTalk, and Mate',
   'KRW', 1000, 1000, '', NULL, 1, 10, 1764652800, 1764652800),
  ('credits_5000', 'shared', 'credits', '크레딧 5,500원 충전 (+500원)', '5,500 Credits (+500 bonus)',
   '하렘·큐피드 프리토킹·메이트 공용 크레딧 5,500원 충전', '5,500 shared credits for Harem, Cupid FreeTalk, and Mate',
   'KRW', 5000, 5500, '', NULL, 1, 20, 1764652800, 1764652800),
  ('credits_10000', 'shared', 'credits', '크레딧 11,500원 충전 (+1,500원)', '11,500 Credits (+1,500 bonus)',
   '하렘·큐피드 프리토킹·메이트 공용 크레딧 11,500원 충전', '11,500 shared credits for Harem, Cupid FreeTalk, and Mate',
   'KRW', 10000, 11500, '', NULL, 1, 30, 1764652800, 1764652800),
  ('karma_pro_30d', 'karma', 'entitlement', 'Karma Pro 30일 이용권', 'Karma Pro (30 days)',
   '카르마 유료 프리미엄 분석 30일 이용권', '30-day Karma premium analysis pass',
   'KRW', 4900, 0, 'pro', 30, 0, 40, 1764652800, 1764652800),
  ('golf_pro_30d', 'golf', 'entitlement', 'Golf Swing Master Pro 30일', 'Golf Swing Master Pro (30 days)',
   '골프 스윙 정밀 분석 Pro 30일 이용권', '30-day Golf Swing Master Pro pass',
   'KRW', 4900, 0, 'pro', 30, 0, 50, 1764652800, 1764652800),
  ('webtoon_pass_30d', 'webtoon', 'entitlement', 'ArcherLab 웹툰 전체 열람권 30일', 'ArcherLab Webtoon Pass (30 days)',
   '웹툰 유료 회차 30일 무제한 열람권', '30-day unlimited access to paid webtoon episodes',
   'KRW', 3900, 0, 'all_episodes', 30, 0, 60, 1764652800, 1764652800);
