import { HttpError, digest, sign, encryptSecret, decryptSecret } from './security.js';
import { getPaymentAdapter, resolveBillingAccess } from './payment-adapter.js';
import { safeReturnUrl } from './services.js';

export const BILLING_TERMS_VERSION = '2026-12-07';
const ORDER_TTL_SEC = 1800;
const ADULT_TTL_SEC = 365 * 86400;
const SUB_RETRY_MAX = 3;
const SUB_RETRY_DELAY_SEC = 86400;

/** 구독 티어별 통합 이용권 매핑 */
export const SUBSCRIPTION_ENTITLEMENTS = Object.freeze({
  starter: Object.freeze([
    { serviceKey: 'shared', featureKey: 'starter' },
    { serviceKey: 'shared', featureKey: 'persona_slot_4' },
  ]),
  plus: Object.freeze([
    { serviceKey: 'shared', featureKey: 'plus' },
    { serviceKey: 'shared', featureKey: 'pro' },
    { serviceKey: 'shared', featureKey: 'persona_slot_4' },
    { serviceKey: 'karma', featureKey: 'pro' },
    { serviceKey: 'golf', featureKey: 'pro' },
    { serviceKey: 'webtoon', featureKey: 'all_episodes' },
  ]),
  pro: Object.freeze([
    { serviceKey: 'shared', featureKey: 'pro' },
    { serviceKey: 'shared', featureKey: 'persona_slot_4' },
    { serviceKey: 'shared', featureKey: 'persona_slot_5' },
    { serviceKey: 'karma', featureKey: 'pro' },
    { serviceKey: 'golf', featureKey: 'pro' },
    { serviceKey: 'webtoon', featureKey: 'all_episodes' },
  ]),
});

/** @param {D1DatabaseSession} db @param {{ serviceKey?: string, includeInactive?: boolean }} [options] */
export async function listCatalog(db, { serviceKey = '', includeInactive = false } = {}) {
  const conditions = [];
  const binds = [];
  if (!includeInactive) conditions.push('active = 1');
  if (serviceKey) {
    conditions.push('(service_key = ? OR service_key = ?)');
    binds.push(serviceKey, 'shared');
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { results } = await db.prepare(
    `SELECT sku, service_key, kind, title_ko, title_en, description_ko, description_en,
            currency, amount, credit_grant, feature_key, duration_days, active, sort_order
     FROM products ${where} ORDER BY sort_order ASC, sku ASC`
  ).bind(...binds).all();
  return (results || []).map(row => ({
    sku: String(row.sku),
    serviceKey: String(row.service_key),
    kind: String(row.kind),
    titleKo: String(row.title_ko),
    titleEn: String(row.title_en),
    descriptionKo: String(row.description_ko || ''),
    descriptionEn: String(row.description_en || ''),
    currency: String(row.currency),
    amount: Number(row.amount),
    creditGrant: Number(row.credit_grant || 0),
    featureKey: String(row.feature_key || ''),
    durationDays: row.duration_days === null ? null : Number(row.duration_days),
    active: Number(row.active) === 1,
  }));
}

/** @param {D1DatabaseSession} db @param {string} userId @param {string} [serviceKey] @param {number} [nowSec] */
export async function getUserEntitlements(db, userId, serviceKey = '', nowSec = Math.floor(Date.now() / 1000)) {
  const binds = [userId, nowSec];
  let filter = '';
  if (serviceKey) {
    filter = 'AND (service_key = ? OR service_key = ?)';
    binds.push(serviceKey, 'shared');
  }
  const { results } = await db.prepare(
    `SELECT id, service_key, feature_key, status, source_order_id, starts_at, expires_at
     FROM user_entitlements
     WHERE user_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?) ${filter}
     ORDER BY created_at DESC`
  ).bind(...binds).all();
  return (results || []).map(row => ({
    id: String(row.id),
    service_key: String(row.service_key),
    feature_key: String(row.feature_key),
    status: String(row.status),
    source_order_id: String(row.source_order_id),
    starts_at: Number(row.starts_at),
    expires_at: row.expires_at === null ? null : Number(row.expires_at),
  }));
}

/** @param {D1DatabaseSession} db @param {string} userId @param {string} serviceKey @param {string} featureKey @param {number} [nowSec] */
export async function hasEntitlement(db, userId, serviceKey, featureKey, nowSec = Math.floor(Date.now() / 1000)) {
  const row = await db.prepare(
    `SELECT 1 AS hit FROM user_entitlements
     WHERE user_id = ? AND (service_key = ? OR service_key = 'shared')
       AND feature_key = ? AND status = 'active'
       AND (expires_at IS NULL OR expires_at > ?)
     LIMIT 1`
  ).bind(userId, serviceKey, featureKey, nowSec).first();
  return Boolean(row);
}

/** @param {Record<string, unknown>} row */
function serializeSubscription(row) {
  return {
    id: String(row.id),
    sku: String(row.sku),
    titleKo: String(row.title_ko || row.sku),
    titleEn: String(row.title_en || row.sku),
    featureKey: String(row.feature_key || ''),
    provider: String(row.provider),
    cardName: String(row.card_name || ''),
    cardLast4: String(row.card_last4 || ''),
    currency: String(row.currency),
    amount: Number(row.amount),
    creditGrant: Number(row.credit_grant || 0),
    status: String(row.status),
    currentPeriodStart: Number(row.current_period_start),
    currentPeriodEnd: Number(row.current_period_end),
    nextBillingAt: row.next_billing_at === null ? null : Number(row.next_billing_at),
    cancelAtPeriodEnd: Number(row.cancel_at_period_end) === 1,
    retryCount: Number(row.retry_count || 0),
    lastOrderId: row.last_order_id ? String(row.last_order_id) : null,
    createdAt: Number(row.created_at),
    cancelledAt: row.cancelled_at === null ? null : Number(row.cancelled_at),
  };
}

/** @param {D1DatabaseSession} db @param {string} userId */
export async function listUserSubscriptions(db, userId) {
  const { results } = await db.prepare(
    `SELECT s.id, s.sku, s.provider, s.card_name, s.card_last4, s.currency, s.amount, s.credit_grant,
            s.status, s.current_period_start, s.current_period_end, s.next_billing_at,
            s.cancel_at_period_end, s.retry_count, s.last_order_id, s.created_at, s.cancelled_at,
            p.title_ko, p.title_en, p.feature_key
     FROM subscriptions s
     JOIN products p ON p.sku = s.sku
     WHERE s.user_id = ?
     ORDER BY s.created_at DESC
     LIMIT 10`
  ).bind(userId).all();
  return (results || []).map(serializeSubscription);
}

/** @param {D1DatabaseSession} db @param {string} userId @param {number} [nowSec] */
export async function getAdultStatus(db, userId, nowSec = Math.floor(Date.now() / 1000)) {
  const row = await db.prepare(
    `SELECT adult_verified_at, adult_verified_until, adult_verify_method FROM users WHERE id = ?`
  ).bind(userId).first();
  if (!row) {
    return { verified: false, verifiedAt: null, verifiedUntil: null, method: null };
  }
  const verifiedAt = row.adult_verified_at === null || row.adult_verified_at === undefined ? null : Number(row.adult_verified_at);
  const verifiedUntil = row.adult_verified_until === null || row.adult_verified_until === undefined ? null : Number(row.adult_verified_until);
  const method = row.adult_verify_method ? String(row.adult_verify_method) : null;
  const verified = Boolean(verifiedAt && verifiedUntil && verifiedUntil > nowSec);
  return { verified, verifiedAt, verifiedUntil, method };
}

/**
 * @param {Record<string, any>} env
 * @param {D1DatabaseSession} db
 * @param {string} userId
 * @param {number} [nowSec]
 * @param {{ userEmail?: string, country?: string }} [ctx]
 */
export async function getBillingSummary(env, db, userId, nowSec = Math.floor(Date.now() / 1000), { userEmail = '', country = '' } = {}) {
  const access = resolveBillingAccess(env, userEmail);
  const [entitlements, ordersRes, subscriptions, adult, credits] = await Promise.all([
    getUserEntitlements(db, userId, '', nowSec),
    db.prepare(
      `SELECT o.order_id, o.sku, o.service_key, o.provider, o.currency, o.amount, o.status,
              o.created_at, o.paid_at, o.fulfilled_at, o.refunded_at,
              p.title_ko, p.title_en, p.kind, p.credit_grant
       FROM billing_orders o
       JOIN products p ON p.sku = o.sku
       WHERE o.user_id = ?
       ORDER BY o.created_at DESC
       LIMIT 20`
    ).bind(userId).all(),
    listUserSubscriptions(db, userId),
    getAdultStatus(db, userId, nowSec),
    (async () => {
      if (!env?.CREDITS || typeof env.CREDITS.getWalletSummary !== 'function') {
        return { available: false };
      }
      try {
        const summary = await env.CREDITS.getWalletSummary(userId);
        const total = Number(summary?.balance ?? 0);
        const permanentBalance = summary?.permanentBalance !== undefined ? Number(summary.permanentBalance) : total;
        const subscriptionBalance = summary?.subscriptionBalance !== undefined ? Number(summary.subscriptionBalance) : 0;
        const subscriptionExpiresAt = summary?.subscriptionExpiresAt ? Number(summary.subscriptionExpiresAt) : null;
        return {
          available: true,
          ...summary,
          balance: total,
          permanentBalance,
          subscriptionBalance,
          subscriptionExpiresAt,
          currency: 'CREDITS',
        };
      } catch {
        return { available: false };
      }
    })(),
  ]);
  const cleanCountry = String(country || '').trim().toUpperCase();
  return {
    checkoutEnabled: access.checkoutAvailable,
    checkoutAvailable: access.checkoutAvailable,
    billingKeyAvailable: access.billingKeyAvailable,
    identityAvailable: access.identityAvailable,
    mode: access.mode,
    isTestUser: access.isTestUser,
    provider: access.provider,
    termsVersion: String(env?.BILLING_TERMS_VERSION || BILLING_TERMS_VERSION),
    adultGateEnforced: env?.ADULT_GATE_ENFORCED === 'true',
    country: cleanCountry,
    defaultCurrency: cleanCountry === 'KR' ? 'KRW' : (cleanCountry ? 'USD' : 'KRW'),
    entitlements,
    subscriptions,
    adult,
    orders: (ordersRes?.results || []).map(row => ({
      orderId: String(row.order_id),
      sku: String(row.sku),
      serviceKey: String(row.service_key),
      kind: String(row.kind),
      titleKo: String(row.title_ko),
      titleEn: String(row.title_en),
      provider: String(row.provider),
      currency: String(row.currency),
      amount: Number(row.amount),
      creditGrant: Number(row.credit_grant || 0),
      status: String(row.status),
      createdAt: Number(row.created_at),
      paidAt: row.paid_at === null ? null : Number(row.paid_at),
      fulfilledAt: row.fulfilled_at === null ? null : Number(row.fulfilled_at),
      refundedAt: row.refunded_at === null ? null : Number(row.refunded_at),
    })),
    credits,
  };
}

/** @param {any} env @param {boolean} termsAccepted @param {string} termsVersion */
function assertTermsConsent(env, termsAccepted, termsVersion) {
  const expectedTerms = String(env?.BILLING_TERMS_VERSION || BILLING_TERMS_VERSION);
  if (termsAccepted !== true || termsVersion !== expectedTerms) {
    throw new HttpError(400, 'terms_consent_required');
  }
  return expectedTerms;
}

/**
 * 단건/이용권 주문 생성 (서버 가격 조회 + 약관 동의 기록 + idempotencyKey 멱등성)
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ userId: string, userEmail?: string, userName?: string, sku: string, idempotencyKey: string, termsAccepted: boolean, termsVersion: string, returnUrl?: string|null, ipHash?: string, nowSec?: number }} params
 */
export async function createOrder(env, db, { userId, userEmail = '', userName = '', sku, idempotencyKey, termsAccepted, termsVersion, returnUrl = null, ipHash = '', nowSec = Math.floor(Date.now() / 1000) }) {
  const expectedTerms = assertTermsConsent(env, termsAccepted, termsVersion);
  const cleanSku = String(sku || '').trim();
  const cleanIdem = String(idempotencyKey || '').trim();
  if (!/^[a-z0-9_.-]{3,64}$/i.test(cleanSku) || !/^[A-Za-z0-9_.:-]{8,128}$/.test(cleanIdem)) {
    throw new HttpError(400, 'invalid_order_request');
  }
  const product = await db.prepare('SELECT * FROM products WHERE sku = ? AND active = 1').bind(cleanSku).first();
  if (!product) throw new HttpError(404, 'product_not_found');

  const existing = await db.prepare('SELECT * FROM billing_orders WHERE idempotency_key = ?').bind(cleanIdem).first();
  if (existing) {
    if (existing.user_id !== userId || existing.sku !== cleanSku) {
      throw new HttpError(409, 'idempotency_conflict');
    }
    return {
      orderId: String(existing.order_id),
      sku: String(existing.sku),
      serviceKey: String(existing.service_key),
      currency: String(existing.currency),
      amount: Number(existing.amount),
      status: String(existing.status),
      provider: String(existing.provider),
      replayed: true,
    };
  }

  const cleanReturn = returnUrl ? safeReturnUrl(returnUrl) : null;
  if (returnUrl && !cleanReturn) throw new HttpError(400, 'invalid_return');

  const access = resolveBillingAccess(env, userEmail);
  const orderId = `ord_${crypto.randomUUID().replace(/-/g, '')}`;
  const provider = access.provider;
  const consentId = `cns_${crypto.randomUUID().replace(/-/g, '')}`;
  await db.batch([
    db.prepare(
      `INSERT INTO billing_orders (
        order_id, idempotency_key, user_id, sku, service_key, provider, currency, amount,
        status, terms_version, return_url, metadata_json, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, ?, '{}', ?, ?, ?)`
    ).bind(
      orderId, cleanIdem, userId, cleanSku, String(product.service_key), provider,
      String(product.currency), Number(product.amount), expectedTerms, cleanReturn,
      nowSec, nowSec, nowSec + ORDER_TTL_SEC
    ),
    db.prepare(
      `INSERT INTO billing_consents (id, user_id, order_id, doc_type, doc_version, consented_at, ip_hash)
       VALUES (?, ?, ?, 'paid_terms', ?, ?, ?)`
    ).bind(consentId, userId, orderId, expectedTerms, nowSec, String(ipHash || '').slice(0, 64)),
  ]);

  if (access.checkoutAvailable) {
    const adapter = getPaymentAdapter(env);
    const checkout = await adapter.createCheckout({
      orderId,
      sku: cleanSku,
      title: String(product.currency) === 'USD' ? String(product.title_en) : String(product.title_ko),
      amount: Number(product.amount),
      currency: String(product.currency),
      returnUrl: cleanReturn,
      userId,
      email: userEmail,
      name: userName,
    });
    await db.prepare(
      `UPDATE billing_orders SET status = 'checkout_started', updated_at = ? WHERE order_id = ? AND status = 'created'`
    ).bind(nowSec, orderId).run();
    return {
      orderId,
      sku: cleanSku,
      serviceKey: String(product.service_key),
      currency: String(product.currency),
      amount: Number(product.amount),
      status: 'checkout_started',
      provider,
      checkoutEnabled: true,
      checkout,
      replayed: false,
    };
  }

  return {
    orderId,
    sku: cleanSku,
    serviceKey: String(product.service_key),
    currency: String(product.currency),
    amount: Number(product.amount),
    status: 'created',
    provider,
    checkoutEnabled: false,
    replayed: false,
  };
}

/** @param {D1DatabaseSession} db @param {string} userId @param {string} orderId @param {string} tierKey @param {number} startsAt @param {number} expiresAt */
function entitlementStatementsForTier(db, userId, orderId, tierKey, startsAt, expiresAt) {
  const bundle = SUBSCRIPTION_ENTITLEMENTS[/** @type {keyof typeof SUBSCRIPTION_ENTITLEMENTS} */ (tierKey)] || [
    { serviceKey: 'shared', featureKey: tierKey || 'pro' },
  ];
  return bundle.map((item, idx) =>
    db.prepare(
      `INSERT OR IGNORE INTO user_entitlements (
        id, user_id, service_key, feature_key, status, source_order_id, starts_at, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
    ).bind(
      `ent_${orderId}_${idx}`, userId, item.serviceKey, item.featureKey, orderId,
      startsAt, expiresAt, startsAt, startsAt
    )
  );
}

/**
 * 결제 완료 주문 이행 (금액·통화 일치 검증 + 크레딧/구독/이용권 부여 + 멱등)
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ orderId: string, provider: string, providerPaymentKey: string, paidAmount: number, paidCurrency?: string, nowSec?: number }} params
 */
export async function fulfillPaidOrder(env, db, { orderId, provider, providerPaymentKey, paidAmount, paidCurrency = '', nowSec = Math.floor(Date.now() / 1000) }) {
  const order = await db.prepare('SELECT * FROM billing_orders WHERE order_id = ?').bind(orderId).first();
  if (!order) throw new HttpError(404, 'order_not_found');
  if (order.status === 'fulfilled') {
    if (order.provider_payment_key && providerPaymentKey && order.provider_payment_key !== providerPaymentKey) {
      throw new HttpError(409, 'payment_key_mismatch');
    }
    return { orderId, status: 'fulfilled', alreadyFulfilled: true };
  }
  if (!['created', 'checkout_started', 'paid'].includes(String(order.status))) {
    throw new HttpError(409, 'order_not_fulfillable');
  }
  if (Number(order.amount) !== Number(paidAmount)) {
    throw new HttpError(400, 'amount_mismatch');
  }
  if (paidCurrency && String(order.currency).toUpperCase() !== String(paidCurrency).toUpperCase()) {
    throw new HttpError(400, 'currency_mismatch');
  }
  const product = await db.prepare('SELECT * FROM products WHERE sku = ?').bind(order.sku).first();
  if (!product) throw new HttpError(404, 'product_not_found');

  await db.prepare(
    `UPDATE billing_orders
     SET status = 'paid', provider = ?, provider_payment_key = COALESCE(provider_payment_key, ?),
         paid_at = COALESCE(paid_at, ?), updated_at = ?
     WHERE order_id = ? AND status IN ('created', 'checkout_started', 'paid')`
  ).bind(String(provider || order.provider), String(providerPaymentKey || ''), nowSec, nowSec, orderId).run();

  if (product.kind === 'credits') {
    const grant = Number(product.credit_grant || 0);
    if (grant <= 0) throw new HttpError(500, 'invalid_credit_product');
    if (!env?.CREDITS || typeof env.CREDITS.grantPaidCredits !== 'function') {
      throw new HttpError(503, 'credits_service_unavailable');
    }
    await db.prepare(
      `INSERT OR IGNORE INTO credit_fulfillments (order_id, user_id, credit_amount, status, attempts, updated_at)
       VALUES (?, ?, ?, 'pending', 0, ?)`
    ).bind(orderId, String(order.user_id), grant, nowSec).run();
    try {
      const creditResult = await env.CREDITS.grantPaidCredits(String(order.user_id), orderId, grant, String(provider || 'manual'));
      await db.batch([
        db.prepare(
          `UPDATE credit_fulfillments SET status = 'credited', wallet_event_key = ?, attempts = attempts + 1, last_error = NULL, updated_at = ?
           WHERE order_id = ?`
        ).bind(String(creditResult?.eventKey || `purchase:${orderId}`), nowSec, orderId),
        db.prepare(
          `UPDATE billing_orders SET status = 'fulfilled', fulfilled_at = ?, updated_at = ? WHERE order_id = ?`
        ).bind(nowSec, nowSec, orderId),
      ]);
      return { orderId, status: 'fulfilled', alreadyFulfilled: false, creditResult };
    } catch (err) {
      await db.prepare(
        `UPDATE credit_fulfillments SET status = 'failed', attempts = attempts + 1, last_error = ?, updated_at = ? WHERE order_id = ?`
      ).bind(String(err instanceof Error ? err.message : 'grant_failed').slice(0, 120), nowSec, orderId).run();
      throw new HttpError(503, 'credit_fulfillment_failed');
    }
  }

  if (product.kind === 'subscription') {
    const grant = Number(product.credit_grant || 0);
    const durationDays = Number(product.duration_days || 30);
    const periodEndSec = nowSec + durationDays * 86400;
    if (grant <= 0) throw new HttpError(500, 'invalid_credit_product');
    if (!env?.CREDITS || typeof env.CREDITS.grantSubscriptionCredits !== 'function') {
      throw new HttpError(503, 'subscription_credits_unavailable');
    }
    await db.prepare(
      `INSERT OR IGNORE INTO credit_fulfillments (order_id, user_id, credit_amount, status, attempts, updated_at)
       VALUES (?, ?, ?, 'pending', 0, ?)`
    ).bind(orderId, String(order.user_id), grant, nowSec).run();
    try {
      const creditResult = await env.CREDITS.grantSubscriptionCredits(
        String(order.user_id),
        orderId,
        grant,
        periodEndSec * 1000,
        String(provider || 'portone')
      );
      const entStmts = entitlementStatementsForTier(
        db,
        String(order.user_id),
        orderId,
        String(product.feature_key || 'plus'),
        nowSec,
        periodEndSec
      );
      await db.batch([
        db.prepare(
          `UPDATE credit_fulfillments SET status = 'credited', wallet_event_key = ?, attempts = attempts + 1, last_error = NULL, updated_at = ?
           WHERE order_id = ?`
        ).bind(String(creditResult?.eventKey || `sub:${orderId}`), nowSec, orderId),
        ...entStmts,
        db.prepare(
          `UPDATE billing_orders SET status = 'fulfilled', fulfilled_at = ?, updated_at = ? WHERE order_id = ?`
        ).bind(nowSec, nowSec, orderId),
      ]);
      return { orderId, status: 'fulfilled', alreadyFulfilled: false, periodEndSec, creditResult };
    } catch (err) {
      await db.prepare(
        `UPDATE credit_fulfillments SET status = 'failed', attempts = attempts + 1, last_error = ?, updated_at = ? WHERE order_id = ?`
      ).bind(String(err instanceof Error ? err.message : 'grant_failed').slice(0, 120), nowSec, orderId).run();
      throw new HttpError(503, 'credit_fulfillment_failed');
    }
  }

  const entitlementId = `ent_${orderId}`;
  const durationDays = product.duration_days === null ? null : Number(product.duration_days);
  const expiresAt = durationDays ? nowSec + durationDays * 86400 : null;
  await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO user_entitlements (
        id, user_id, service_key, feature_key, status, source_order_id, starts_at, expires_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)`
    ).bind(
      entitlementId, String(order.user_id), String(product.service_key),
      String(product.feature_key || 'pro'), orderId, nowSec, expiresAt, nowSec, nowSec
    ),
    db.prepare(
      `UPDATE billing_orders SET status = 'fulfilled', fulfilled_at = ?, updated_at = ? WHERE order_id = ?`
    ).bind(nowSec, nowSec, orderId),
  ]);
  return { orderId, status: 'fulfilled', alreadyFulfilled: false, entitlementId };
}

/**
 * 월간 구독 카드 등록(빌링키 발급) 세션 준비
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ userId: string, userEmail?: string, userName?: string, sku: string, termsAccepted: boolean, termsVersion: string }} params
 * @param {typeof fetch} [fetchImpl]
 */
export async function startSubscriptionCheckout(env, db, { userId, userEmail = '', userName = '', sku, termsAccepted, termsVersion }, fetchImpl = fetch) {
  assertTermsConsent(env, termsAccepted, termsVersion);
  const access = resolveBillingAccess(env, userEmail);
  if (!access.billingKeyAvailable) {
    throw new HttpError(503, 'billing_provider_not_configured');
  }
  const cleanSku = String(sku || '').trim();
  const product = await db.prepare("SELECT * FROM products WHERE sku = ? AND kind = 'subscription' AND active = 1").bind(cleanSku).first();
  if (!product) throw new HttpError(404, 'product_not_found');

  const existingSub = await db.prepare(
    `SELECT id FROM subscriptions WHERE user_id = ? AND status IN ('active', 'past_due') LIMIT 1`
  ).bind(userId).first();
  if (existingSub) throw new HttpError(409, 'subscription_already_active');

  const issueId = `iss_${crypto.randomUUID().replace(/-/g, '')}`;
  const adapter = getPaymentAdapter(env, fetchImpl);
  const planTitle = String(product.currency) === 'USD' ? String(product.title_en) : String(product.title_ko);
  const billingSession = await adapter.createBillingKeySession({
    issueId,
    currency: String(product.currency),
    userId,
    email: userEmail,
    name: userName,
    planTitle,
  });
  return {
    issueId,
    sku: cleanSku,
    currency: String(product.currency),
    amount: Number(product.amount),
    creditGrant: Number(product.credit_grant || 0),
    billingSession,
  };
}

/**
 * 발급된 빌링키 검증 + 초회 월간 결제 승인 + 구독 활성화
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ userId: string, userEmail?: string, userName?: string, sku: string, billingKey: string, idempotencyKey: string, termsAccepted: boolean, termsVersion: string, ipHash?: string, nowSec?: number }} params
 * @param {typeof fetch} [fetchImpl]
 */
export async function activateSubscription(env, db, { userId, userEmail = '', userName = '', sku, billingKey, idempotencyKey, termsAccepted, termsVersion, ipHash = '', nowSec = Math.floor(Date.now() / 1000) }, fetchImpl = fetch) {
  const expectedTerms = assertTermsConsent(env, termsAccepted, termsVersion);
  const access = resolveBillingAccess(env, userEmail);
  if (!access.billingKeyAvailable) {
    throw new HttpError(503, 'billing_provider_not_configured');
  }
  const cleanSku = String(sku || '').trim();
  const cleanBillingKey = String(billingKey || '').trim();
  const cleanIdem = String(idempotencyKey || '').trim();
  if (!cleanBillingKey || cleanBillingKey.length > 256 || !/^[A-Za-z0-9_.:-]{8,128}$/.test(cleanIdem)) {
    throw new HttpError(400, 'invalid_order_request');
  }
  const product = await db.prepare("SELECT * FROM products WHERE sku = ? AND kind = 'subscription' AND active = 1").bind(cleanSku).first();
  if (!product) throw new HttpError(404, 'product_not_found');

  const existingOrder = await db.prepare('SELECT * FROM billing_orders WHERE idempotency_key = ?').bind(cleanIdem).first();
  if (existingOrder) {
    if (existingOrder.user_id !== userId || existingOrder.sku !== cleanSku) {
      throw new HttpError(409, 'idempotency_conflict');
    }
    const existingSub = await db.prepare(
      `SELECT s.*, p.title_ko, p.title_en, p.feature_key FROM subscriptions s JOIN products p ON p.sku = s.sku WHERE s.last_order_id = ? AND s.user_id = ?`
    ).bind(existingOrder.order_id, userId).first();
    if (existingSub) {
      return { replayed: true, orderId: String(existingOrder.order_id), subscription: serializeSubscription(existingSub) };
    }
  }

  const activeSub = await db.prepare(
    `SELECT id FROM subscriptions WHERE user_id = ? AND status IN ('active', 'past_due') LIMIT 1`
  ).bind(userId).first();
  if (activeSub) throw new HttpError(409, 'subscription_already_active');

  const adapter = getPaymentAdapter(env, fetchImpl);
  const verifiedBk = await adapter.getBillingKey({ billingKey: cleanBillingKey });
  const orderId = `ord_${crypto.randomUUID().replace(/-/g, '')}`;
  const subId = `sub_${crypto.randomUUID().replace(/-/g, '')}`;
  const consentId = `cns_${crypto.randomUUID().replace(/-/g, '')}`;
  const amount = Number(product.amount);
  const currency = String(product.currency);
  const grant = Number(product.credit_grant || 0);
  const durationDays = Number(product.duration_days || 30);

  await db.batch([
    db.prepare(
      `INSERT INTO billing_orders (
        order_id, idempotency_key, user_id, sku, service_key, provider, currency, amount,
        status, terms_version, return_url, metadata_json, created_at, updated_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, NULL, ?, ?, ?, ?)`
    ).bind(
      orderId, cleanIdem, userId, cleanSku, String(product.service_key), adapter.provider,
      currency, amount, expectedTerms, JSON.stringify({ subscriptionId: subId }),
      nowSec, nowSec, nowSec + ORDER_TTL_SEC
    ),
    db.prepare(
      `INSERT INTO billing_consents (id, user_id, order_id, doc_type, doc_version, consented_at, ip_hash)
       VALUES (?, ?, ?, 'subscription_terms', ?, ?, ?)`
    ).bind(consentId, userId, orderId, expectedTerms, nowSec, String(ipHash || '').slice(0, 64)),
  ]);

  const orderName = currency === 'USD' ? String(product.title_en) : String(product.title_ko);
  const channelKey = verifiedBk.channelKey || (currency === 'USD' ? access.channels.billingUsd : access.channels.billingKrw);
  const paid = await adapter.payWithBillingKey({
    paymentId: orderId,
    billingKey: verifiedBk.billingKey,
    channelKey,
    orderName,
    amount,
    currency,
    userId,
    email: userEmail,
    name: userName,
  });

  const fulfilled = await fulfillPaidOrder(env, db, {
    orderId,
    provider: adapter.provider,
    providerPaymentKey: String(paid.paymentKey || orderId),
    paidAmount: Number(paid.amount),
    paidCurrency: String(paid.currency || currency),
    nowSec,
  });

  const periodEnd = Number(fulfilled.periodEndSec || (nowSec + durationDays * 86400));
  const billingKeyEnc = await encryptSecret(String(env?.SESSION_SECRET || ''), verifiedBk.billingKey);
  await db.prepare(
    `INSERT INTO subscriptions (
      id, user_id, sku, provider, channel_key, billing_key_enc, card_name, card_last4,
      currency, amount, credit_grant, status, current_period_start, current_period_end,
      next_billing_at, cancel_at_period_end, retry_count, last_order_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, 0, 0, ?, ?, ?)`
  ).bind(
    subId, userId, cleanSku, adapter.provider, channelKey, billingKeyEnc,
    verifiedBk.cardName, verifiedBk.cardLast4, currency, amount, grant,
    nowSec, periodEnd, periodEnd, orderId, nowSec, nowSec
  ).run();

  const created = await db.prepare(
    `SELECT s.*, p.title_ko, p.title_en, p.feature_key FROM subscriptions s JOIN products p ON p.sku = s.sku WHERE s.id = ?`
  ).bind(subId).first();
  return {
    replayed: false,
    orderId,
    subscription: created ? serializeSubscription(created) : null,
  };
}

/** @param {D1DatabaseSession} db @param {{ userId: string, subscriptionId: string, nowSec?: number }} params */
export async function cancelSubscription(db, { userId, subscriptionId, nowSec = Math.floor(Date.now() / 1000) }) {
  const row = await db.prepare(
    `SELECT s.*, p.title_ko, p.title_en, p.feature_key FROM subscriptions s JOIN products p ON p.sku = s.sku WHERE s.id = ? AND s.user_id = ?`
  ).bind(subscriptionId, userId).first();
  if (!row) throw new HttpError(404, 'subscription_not_found');
  if (!['active', 'past_due'].includes(String(row.status))) {
    throw new HttpError(409, 'subscription_not_active');
  }
  await db.prepare(
    `UPDATE subscriptions SET cancel_at_period_end = 1, next_billing_at = NULL, cancelled_at = COALESCE(cancelled_at, ?), updated_at = ? WHERE id = ? AND user_id = ?`
  ).bind(nowSec, nowSec, subscriptionId, userId).run();
  const updated = await db.prepare(
    `SELECT s.*, p.title_ko, p.title_en, p.feature_key FROM subscriptions s JOIN products p ON p.sku = s.sku WHERE s.id = ?`
  ).bind(subscriptionId).first();
  return { subscription: updated ? serializeSubscription(updated) : null };
}

/** @param {D1DatabaseSession} db @param {{ userId: string, subscriptionId: string, nowSec?: number }} params */
export async function resumeSubscription(db, { userId, subscriptionId, nowSec = Math.floor(Date.now() / 1000) }) {
  const row = await db.prepare(
    `SELECT s.*, p.title_ko, p.title_en, p.feature_key FROM subscriptions s JOIN products p ON p.sku = s.sku WHERE s.id = ? AND s.user_id = ?`
  ).bind(subscriptionId, userId).first();
  if (!row) throw new HttpError(404, 'subscription_not_found');
  if (!['active', 'past_due'].includes(String(row.status)) || Number(row.current_period_end) <= nowSec) {
    throw new HttpError(409, 'subscription_not_resumable');
  }
  await db.prepare(
    `UPDATE subscriptions SET cancel_at_period_end = 0, next_billing_at = current_period_end, cancelled_at = NULL, updated_at = ? WHERE id = ? AND user_id = ?`
  ).bind(nowSec, subscriptionId, userId).run();
  const updated = await db.prepare(
    `SELECT s.*, p.title_ko, p.title_en, p.feature_key FROM subscriptions s JOIN products p ON p.sku = s.sku WHERE s.id = ?`
  ).bind(subscriptionId).first();
  return { subscription: updated ? serializeSubscription(updated) : null };
}

/**
 * Cron 주기 실행: 해지 예약 구독 만료 처리 + 도래한 활성 구독 자동 결제 및 크레딧 지급
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ nowSec?: number, limit?: number }} [options]
 * @param {typeof fetch} [fetchImpl]
 */
export async function processDueSubscriptions(env, db, { nowSec = Math.floor(Date.now() / 1000), limit = 20 } = {}, fetchImpl = fetch) {
  await db.prepare(
    `UPDATE subscriptions SET status = 'expired', next_billing_at = NULL, updated_at = ?
     WHERE status IN ('active', 'past_due') AND cancel_at_period_end = 1 AND current_period_end <= ?`
  ).bind(nowSec, nowSec).run();

  if (env?.BILLING_CHECKOUT_ENABLED !== 'true' || String(env?.BILLING_PROVIDER || '').toLowerCase() !== 'portone' || !env?.PORTONE_API_SECRET) {
    return { processed: 0, renewed: 0, failed: 0, skipped: true };
  }

  const { results } = await db.prepare(
    `SELECT s.*, u.email, u.name, p.title_ko, p.title_en, p.duration_days, p.service_key
     FROM subscriptions s
     JOIN users u ON u.id = s.user_id
     JOIN products p ON p.sku = s.sku
     WHERE s.status IN ('active', 'past_due')
       AND s.cancel_at_period_end = 0
       AND s.next_billing_at IS NOT NULL
       AND s.next_billing_at <= ?
       AND s.retry_count < ?
     ORDER BY s.next_billing_at ASC
     LIMIT ?`
  ).bind(nowSec, SUB_RETRY_MAX, limit).all();

  const rows = results || [];
  const adapter = getPaymentAdapter(env, fetchImpl);
  let renewed = 0;
  let failed = 0;

  for (const sub of rows) {
    const subId = String(sub.id);
    const userId = String(sub.user_id);
    const periodAnchor = Number(sub.current_period_end);
    const idempotencyKey = `sub_renew:${subId}:${periodAnchor}`;
    try {
      let existingOrder = await db.prepare('SELECT order_id, status FROM billing_orders WHERE idempotency_key = ?').bind(idempotencyKey).first();
      const orderId = existingOrder ? String(existingOrder.order_id) : `ord_${crypto.randomUUID().replace(/-/g, '')}`;
      if (!existingOrder) {
        await db.prepare(
          `INSERT INTO billing_orders (
            order_id, idempotency_key, user_id, sku, service_key, provider, currency, amount,
            status, terms_version, return_url, metadata_json, created_at, updated_at, expires_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'created', ?, NULL, ?, ?, ?, ?)`
        ).bind(
          orderId, idempotencyKey, userId, String(sub.sku), String(sub.service_key || 'shared'),
          String(sub.provider), String(sub.currency), Number(sub.amount),
          String(env?.BILLING_TERMS_VERSION || BILLING_TERMS_VERSION),
          JSON.stringify({ subscriptionId: subId, renewal: true }),
          nowSec, nowSec, nowSec + ORDER_TTL_SEC
        ).run();
      }
      if (!existingOrder || existingOrder.status !== 'fulfilled') {
        const rawBk = await decryptSecret(String(env?.SESSION_SECRET || ''), String(sub.billing_key_enc));
        const orderName = String(sub.currency) === 'USD' ? String(sub.title_en) : String(sub.title_ko);
        const paid = await adapter.payWithBillingKey({
          paymentId: orderId,
          billingKey: rawBk,
          channelKey: String(sub.channel_key || ''),
          orderName,
          amount: Number(sub.amount),
          currency: String(sub.currency),
          userId,
          email: String(sub.email || ''),
          name: String(sub.name || ''),
        });
        await fulfillPaidOrder(env, db, {
          orderId,
          provider: adapter.provider,
          providerPaymentKey: String(paid.paymentKey || orderId),
          paidAmount: Number(paid.amount),
          paidCurrency: String(paid.currency || sub.currency),
          nowSec,
        });
      }
      const durationDays = Number(sub.duration_days || 30);
      const baseStart = Math.max(nowSec, periodAnchor);
      const nextEnd = baseStart + durationDays * 86400;
      await db.prepare(
        `UPDATE subscriptions
         SET status = 'active', current_period_start = ?, current_period_end = ?, next_billing_at = ?,
             retry_count = 0, last_order_id = ?, last_error = NULL, updated_at = ?
         WHERE id = ?`
      ).bind(baseStart, nextEnd, nextEnd, orderId, nowSec, subId).run();
      renewed += 1;
    } catch (err) {
      const nextRetry = Number(sub.retry_count || 0) + 1;
      const exhausted = nextRetry >= SUB_RETRY_MAX;
      const msg = String(err instanceof Error ? err.message : 'renewal_failed').slice(0, 120);
      await db.prepare(
        `UPDATE subscriptions
         SET status = ?, retry_count = ?, next_billing_at = ?, last_error = ?, updated_at = ?
         WHERE id = ?`
      ).bind(
        exhausted ? 'expired' : 'past_due',
        nextRetry,
        exhausted ? null : nowSec + SUB_RETRY_DELAY_SEC,
        msg,
        nowSec,
        subId
      ).run();
      failed += 1;
    }
  }
  return { processed: rows.length, renewed, failed, skipped: false };
}

/**
 * 한국 유저 PASS 본인인증 세션 시작
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ userId: string, email?: string, name?: string, country?: string, nowSec?: number }} params
 */
export async function startKrIdentityVerification(env, db, { userId, email = '', name = '', country = 'KR', nowSec = Math.floor(Date.now() / 1000) }) {
  const access = resolveBillingAccess(env, email);
  if (!access.identityAvailable) {
    throw new HttpError(503, 'identity_provider_not_configured');
  }
  const verificationId = `idv_${crypto.randomUUID().replace(/-/g, '')}`;
  await db.prepare(
    `INSERT INTO identity_verifications (id, user_id, provider, country, status, is_adult, created_at, expires_at)
     VALUES (?, ?, 'portone_pass', ?, 'pending', 0, ?, ?)`
  ).bind(verificationId, userId, String(country || 'KR').slice(0, 8), nowSec, nowSec + 900).run();

  return {
    verificationId,
    sdk: 'portone-v2',
    storeId: access.storeId,
    channelKey: access.channels.identity,
    identityVerificationId: verificationId,
    customer: {
      customerId: userId,
      ...(email ? { email } : {}),
      ...(name ? { fullName: name } : {}),
    },
  };
}

/**
 * 한국 유저 PASS 본인인증 결과 서버 검증 및 연 1회 성인인증 저장
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ userId: string, identityVerificationId: string, nowSec?: number }} params
 * @param {typeof fetch} [fetchImpl]
 */
export async function completeKrIdentityVerification(env, db, { userId, identityVerificationId, nowSec = Math.floor(Date.now() / 1000) }, fetchImpl = fetch) {
  const access = resolveBillingAccess(env, '');
  if (String(env?.BILLING_PROVIDER || '').toLowerCase() !== 'portone' || !env?.PORTONE_API_SECRET) {
    throw new HttpError(503, 'identity_provider_not_configured');
  }
  if (!access.storeId && !env?.PORTONE_IDENTITY_CHANNEL_KEY) {
    throw new HttpError(503, 'identity_provider_not_configured');
  }
  const cleanId = String(identityVerificationId || '').trim();
  const row = await db.prepare('SELECT id, user_id, status FROM identity_verifications WHERE id = ? AND user_id = ?')
    .bind(cleanId, userId).first();
  if (!row) throw new HttpError(404, 'identity_verification_not_found');

  const adapter = getPaymentAdapter(env, fetchImpl);
  const result = await adapter.verifyIdentityVerification({ identityVerificationId: cleanId });
  const ciHash = result.ci ? await sign(String(env.SESSION_SECRET || ''), `ci:${result.ci}`) : null;

  if (!result.isAdultKr) {
    await db.prepare(
      `UPDATE identity_verifications SET status = 'rejected', is_adult = 0, ci_hash = ?, verified_at = ? WHERE id = ?`
    ).bind(ciHash, nowSec, cleanId).run();
    throw new HttpError(403, 'adult_age_required');
  }

  const verifiedUntil = nowSec + ADULT_TTL_SEC;
  await db.batch([
    db.prepare(
      `UPDATE identity_verifications SET status = 'verified', is_adult = 1, ci_hash = ?, verified_at = ? WHERE id = ?`
    ).bind(ciHash, nowSec, cleanId),
    db.prepare(
      `UPDATE users SET adult_verified_at = ?, adult_verified_until = ?, adult_verify_method = 'portone_pass', adult_ci_hash = ? WHERE id = ?`
    ).bind(nowSec, verifiedUntil, ciHash, userId),
  ]);
  return {
    verified: true,
    verifiedAt: nowSec,
    verifiedUntil,
    method: 'portone_pass',
  };
}

/**
 * 해외 유저 전용 18+ 연령 확인 게이트 (한국 IP/국가 차단)
 * @param {D1DatabaseSession} db
 * @param {{ userId: string, country: string, birthYear: number, birthMonth: number, birthDay: number, confirmedAdult: boolean, nowSec?: number }} params
 */
export async function completeOverseasAgeGate(db, { userId, country, birthYear, birthMonth, birthDay, confirmedAdult, nowSec = Math.floor(Date.now() / 1000) }) {
  const cleanCountry = String(country || '').trim().toUpperCase();
  if (cleanCountry === 'KR') {
    throw new HttpError(403, 'kr_pass_required');
  }
  if (confirmedAdult !== true) {
    throw new HttpError(400, 'adult_confirmation_required');
  }
  const y = Number(birthYear);
  const m = Number(birthMonth);
  const d = Number(birthDay);
  const nowDate = new Date(nowSec * 1000);
  const curY = nowDate.getUTCFullYear();
  const curM = nowDate.getUTCMonth() + 1;
  const curD = nowDate.getUTCDate();

  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d) || y < 1900 || y > curY || m < 1 || m > 12 || d < 1 || d > 31) {
    throw new HttpError(400, 'invalid_birthdate');
  }
  const probe = new Date(Date.UTC(y, m - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() + 1 !== m || probe.getUTCDate() !== d) {
    throw new HttpError(400, 'invalid_birthdate');
  }
  let age = curY - y;
  if (curM < m || (curM === m && curD < d)) age -= 1;
  if (age < 18) {
    throw new HttpError(403, 'adult_age_required');
  }

  const verifiedUntil = nowSec + ADULT_TTL_SEC;
  const logId = `idv_${crypto.randomUUID().replace(/-/g, '')}`;
  await db.batch([
    db.prepare(
      `INSERT INTO identity_verifications (id, user_id, provider, country, status, is_adult, created_at, verified_at, expires_at)
       VALUES (?, ?, 'self_attest_18', ?, 'verified', 1, ?, ?, ?)`
    ).bind(logId, userId, cleanCountry.slice(0, 8) || 'GLOBAL', nowSec, nowSec, verifiedUntil),
    db.prepare(
      `UPDATE users SET adult_verified_at = ?, adult_verified_until = ?, adult_verify_method = 'self_attest_18' WHERE id = ?`
    ).bind(nowSec, verifiedUntil, userId),
  ]);

  return {
    verified: true,
    verifiedAt: nowSec,
    verifiedUntil,
    method: 'self_attest_18',
  };
}

/**
 * PG 웹훅 이벤트 멱등 기록
 * @param {D1DatabaseSession} db
 * @param {{ provider: string, eventId: string, orderId?: string|null, eventType: string, rawBody: string, nowSec?: number }} params
 */
export async function recordWebhookEvent(db, { provider, eventId, orderId = null, eventType, rawBody, nowSec = Math.floor(Date.now() / 1000) }) {
  const payloadHash = await digest(rawBody || '');
  const res = await db.prepare(
    `INSERT OR IGNORE INTO payment_webhook_events (provider, event_id, order_id, event_type, payload_hash, status, received_at)
     VALUES (?, ?, ?, ?, ?, 'received', ?)`
  ).bind(provider, eventId, orderId, eventType, payloadHash, nowSec).run();
  const duplicate = Number(res?.meta?.changes || 0) !== 1;
  const row = duplicate
    ? await db.prepare('SELECT status FROM payment_webhook_events WHERE provider = ? AND event_id = ?').bind(provider, eventId).first()
    : null;
  return { duplicate, processed: row?.status === 'processed', payloadHash };
}

/**
 * 환불 처리 (크레딧 기사용 시 차단, 미사용 시 회수 후 주문 상태 갱신)
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ orderId: string, userId: string, reason?: string, nowSec?: number }} params
 */
export async function refundOrder(env, db, { orderId, userId, reason = 'user_request', nowSec = Math.floor(Date.now() / 1000) }) {
  const order = await db.prepare('SELECT * FROM billing_orders WHERE order_id = ? AND user_id = ?').bind(orderId, userId).first();
  if (!order) throw new HttpError(404, 'order_not_found');
  if (order.status === 'refunded') return { orderId, status: 'refunded', alreadyRefunded: true };
  if (order.status !== 'fulfilled') throw new HttpError(409, 'order_not_refundable');

  const product = await db.prepare('SELECT * FROM products WHERE sku = ?').bind(order.sku).first();
  if (!product) throw new HttpError(404, 'product_not_found');

  if (product.kind === 'credits') {
    if (!env?.CREDITS || typeof env.CREDITS.revokePaidCredits !== 'function') {
      throw new HttpError(503, 'credits_service_unavailable');
    }
    const revoke = await env.CREDITS.revokePaidCredits(userId, orderId, Number(product.credit_grant), reason);
    if (!revoke || revoke.revoked !== true) {
      throw new HttpError(409, 'credits_already_spent');
    }
    await db.batch([
      db.prepare(`UPDATE credit_fulfillments SET status = 'reversed', updated_at = ? WHERE order_id = ?`).bind(nowSec, orderId),
      db.prepare(`UPDATE billing_orders SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE order_id = ?`).bind(nowSec, nowSec, orderId),
    ]);
    return { orderId, status: 'refunded', alreadyRefunded: false, revoke };
  }

  await db.batch([
    db.prepare(`UPDATE user_entitlements SET status = 'revoked', updated_at = ? WHERE source_order_id = ? AND user_id = ?`).bind(nowSec, orderId, userId),
    db.prepare(`UPDATE billing_orders SET status = 'refunded', refunded_at = ?, updated_at = ? WHERE order_id = ?`).bind(nowSec, nowSec, orderId),
  ]);
  return { orderId, status: 'refunded', alreadyRefunded: false };
}
