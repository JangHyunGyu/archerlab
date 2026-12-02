import { HttpError, digest } from './security.js';
import { getPaymentAdapter } from './payment-adapter.js';
import { safeReturnUrl } from './services.js';

export const BILLING_TERMS_VERSION = '2026-12-02';
const ORDER_TTL_SEC = 1800;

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

/** @param {{ BILLING_CHECKOUT_ENABLED?: string, BILLING_PROVIDER?: string, BILLING_TERMS_VERSION?: string, CREDITS?: { getWalletSummary?: (userId: string) => Promise<Record<string, unknown>> } }} env @param {D1DatabaseSession} db @param {string} userId @param {number} [nowSec] */
export async function getBillingSummary(env, db, userId, nowSec = Math.floor(Date.now() / 1000)) {
  const [entitlements, ordersRes, credits] = await Promise.all([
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
    (async () => {
      if (!env?.CREDITS || typeof env.CREDITS.getWalletSummary !== 'function') {
        return { available: false };
      }
      try {
        const summary = await env.CREDITS.getWalletSummary(userId);
        return { available: true, ...summary };
      } catch {
        return { available: false };
      }
    })(),
  ]);
  return {
    checkoutEnabled: env?.BILLING_CHECKOUT_ENABLED === 'true',
    provider: String(env?.BILLING_PROVIDER || 'none'),
    termsVersion: String(env?.BILLING_TERMS_VERSION || BILLING_TERMS_VERSION),
    entitlements,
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

/**
 * 주문 생성 (서버 가격 조회 + 약관 동의 기록 + idempotencyKey 멱등성)
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ userId: string, sku: string, idempotencyKey: string, termsAccepted: boolean, termsVersion: string, returnUrl?: string|null, ipHash?: string, nowSec?: number }} params
 */
export async function createOrder(env, db, { userId, sku, idempotencyKey, termsAccepted, termsVersion, returnUrl = null, ipHash = '', nowSec = Math.floor(Date.now() / 1000) }) {
  const expectedTerms = String(env?.BILLING_TERMS_VERSION || BILLING_TERMS_VERSION);
  if (termsAccepted !== true || termsVersion !== expectedTerms) {
    throw new HttpError(400, 'terms_consent_required');
  }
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

  const orderId = `ord_${crypto.randomUUID().replace(/-/g, '')}`;
  const provider = String(env?.BILLING_PROVIDER || 'none');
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

  if (env?.BILLING_CHECKOUT_ENABLED === 'true') {
    const adapter = getPaymentAdapter(env);
    const checkout = await adapter.createCheckout({
      orderId,
      sku: cleanSku,
      amount: Number(product.amount),
      currency: String(product.currency),
      returnUrl: cleanReturn,
      userId,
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

/**
 * 결제 완료 주문 이행 (금액 일치 검증 + 크레딧 지급/이용권 부여 + 멱등)
 * @param {any} env
 * @param {D1DatabaseSession} db
 * @param {{ orderId: string, provider: string, providerPaymentKey: string, paidAmount: number, nowSec?: number }} params
 */
export async function fulfillPaidOrder(env, db, { orderId, provider, providerPaymentKey, paidAmount, nowSec = Math.floor(Date.now() / 1000) }) {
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
  return { duplicate: Number(res?.meta?.changes || 0) !== 1, payloadHash };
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
