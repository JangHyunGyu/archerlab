import { HttpError, timingSafeEqualBytes } from './security.js';

const PORTONE_API_BASE = 'https://api.portone.io';
const WEBHOOK_TOLERANCE_SEC = 300;

/**
 * PG-agnostic payment & identity adapter boundary.
 *
 * @typedef {{
 *   mode: 'off' | 'test' | 'live',
 *   provider: string,
 *   checkoutEnabled: boolean,
 *   checkoutAvailable: boolean,
 *   billingKeyAvailable: boolean,
 *   identityAvailable: boolean,
 *   isTestUser: boolean,
 *   storeId: string,
 *   channels: {
 *     krw: string,
 *     usd: string,
 *     billingKrw: string,
 *     billingUsd: string,
 *     identity: string,
 *   }
 * }} BillingAccess
 *
 * @typedef {{
 *   provider: string,
 *   createCheckout: (opts: { orderId: string, sku: string, title?: string, amount: number, currency: string, returnUrl: string|null, userId: string, email?: string, name?: string }) => Promise<Record<string, unknown>>,
 *   createBillingKeySession: (opts: { issueId: string, currency: string, userId: string, email?: string, name?: string, planTitle: string }) => Promise<Record<string, unknown>>,
 *   confirmPayment: (opts: { orderId: string, paymentKey: string, amount: number, currency?: string }) => Promise<{ paymentKey: string, amount: number, currency?: string, paidAt?: number }>,
 *   getBillingKey: (opts: { billingKey: string }) => Promise<{ billingKey: string, status: string, cardName: string, cardLast4: string, channelKey: string }>,
 *   payWithBillingKey: (opts: { paymentId: string, billingKey: string, channelKey?: string, orderName: string, amount: number, currency: string, userId: string, email?: string, name?: string }) => Promise<{ paymentKey: string, amount: number, currency: string }>,
 *   deleteBillingKey: (opts: { billingKey: string }) => Promise<Record<string, unknown>>,
 *   verifyWebhook: (opts: { headers: Headers, rawBody: string, provider: string, nowSec?: number }) => Promise<{ eventId: string, orderId?: string, billingKey?: string, eventType: string, paymentKey?: string, amount?: number, currency?: string }>,
 *   cancelPayment: (opts: { orderId: string, paymentKey: string, reason: string, amount?: number }) => Promise<Record<string, unknown>>,
 *   verifyIdentityVerification: (opts: { identityVerificationId: string }) => Promise<{ identityVerificationId: string, birthDate: string, birthYear: number, isAdultKr: boolean, ci: string }>
 * }} PaymentAdapter
 */

/**
 * 결제 환경 변수와 테스트 허용 목록을 해석해 실제 사용자별 결제 가능 상태 반환
 * @param {Record<string, any>} env
 * @param {string} [userEmail]
 * @returns {BillingAccess}
 */
export function resolveBillingAccess(env, userEmail = '') {
  const rawMode = String(env?.BILLING_MODE || 'off').trim().toLowerCase();
  const mode = rawMode === 'live' ? 'live' : rawMode === 'test' ? 'test' : 'off';
  const provider = String(env?.BILLING_PROVIDER || 'none').trim().toLowerCase() || 'none';
  const checkoutFlag = env?.BILLING_CHECKOUT_ENABLED === 'true';

  const allowlistRaw = String(env?.BILLING_TEST_ALLOWLIST || '');
  const allowlist = new Set(
    allowlistRaw
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
  );
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  const isTestUser = mode === 'test' && Boolean(cleanEmail) && allowlist.has(cleanEmail);

  const storeId = String(env?.PORTONE_STORE_ID || '').trim();
  const apiSecret = String(env?.PORTONE_API_SECRET || '').trim();
  const channels = {
    krw: String(env?.PORTONE_CHANNEL_KEY_KRW || '').trim(),
    usd: String(env?.PORTONE_CHANNEL_KEY_USD || '').trim(),
    billingKrw: String(env?.PORTONE_BILLING_CHANNEL_KEY_KRW || env?.PORTONE_CHANNEL_KEY_KRW || '').trim(),
    billingUsd: String(env?.PORTONE_BILLING_CHANNEL_KEY_USD || env?.PORTONE_CHANNEL_KEY_USD || '').trim(),
    identity: String(env?.PORTONE_IDENTITY_CHANNEL_KEY || '').trim(),
  };

  const hasCorePortOne = provider === 'portone' && checkoutFlag && Boolean(storeId && apiSecret);
  const allowedForUser = mode === 'live' || isTestUser;
  const checkoutAvailable = hasCorePortOne && allowedForUser && Boolean(channels.krw || channels.usd);
  const billingKeyAvailable = hasCorePortOne && allowedForUser && Boolean(channels.billingKrw || channels.billingUsd);
  const identityAvailable = hasCorePortOne && allowedForUser && Boolean(channels.identity);

  return {
    mode,
    provider,
    checkoutEnabled: checkoutFlag && mode !== 'off',
    checkoutAvailable,
    billingKeyAvailable,
    identityAvailable,
    isTestUser,
    storeId,
    channels,
  };
}

/** @param {string} base64 */
function decodeBase64(base64) {
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/** @param {Uint8Array} bytes */
function encodeBase64(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** @param {string} rawSecret */
function parseWebhookSecret(rawSecret) {
  const trimmed = String(rawSecret || '').trim();
  const b64 = trimmed.startsWith('whsec_') ? trimmed.slice(6) : trimmed;
  if (!b64) throw new HttpError(503, 'billing_provider_not_configured');
  try {
    return decodeBase64(b64);
  } catch {
    throw new HttpError(503, 'billing_provider_not_configured');
  }
}

/** @param {string} birthDate */
function parseBirthYear(birthDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthDate || '').trim());
  if (!match) return 0;
  return Number(match[1]);
}

/** @param {number} [nowMs] */
function currentKstYear(nowMs = Date.now()) {
  const kst = new Date(nowMs + 9 * 3600000);
  return kst.getUTCFullYear();
}

/** @param {string} cardNum */
function extractLast4(cardNum) {
  const match = /(\d{4})\D*$/.exec(String(cardNum || ''));
  return match ? match[1] : '';
}

/**
 * PortOne V2 API 어댑터 생성
 * @param {Record<string, any>} env
 * @param {typeof fetch} [fetchImpl]
 * @returns {PaymentAdapter}
 */
export function createPortOneV2Adapter(env, fetchImpl = fetch) {
  const storeId = String(env?.PORTONE_STORE_ID || '').trim();
  const apiSecret = String(env?.PORTONE_API_SECRET || '').trim();
  const webhookSecret = String(env?.PORTONE_WEBHOOK_SECRET || '').trim();
  const channels = {
    krw: String(env?.PORTONE_CHANNEL_KEY_KRW || '').trim(),
    usd: String(env?.PORTONE_CHANNEL_KEY_USD || '').trim(),
    billingKrw: String(env?.PORTONE_BILLING_CHANNEL_KEY_KRW || env?.PORTONE_CHANNEL_KEY_KRW || '').trim(),
    billingUsd: String(env?.PORTONE_BILLING_CHANNEL_KEY_USD || env?.PORTONE_CHANNEL_KEY_USD || '').trim(),
    identity: String(env?.PORTONE_IDENTITY_CHANNEL_KEY || '').trim(),
  };

  /** @param {string} method @param {string} path @param {Record<string, unknown>} [body] */
  async function portoneRequest(method, path, body) {
    if (!apiSecret) throw new HttpError(503, 'billing_provider_not_configured');
    const res = await fetchImpl(`${PORTONE_API_BASE}${path}`, {
      method,
      signal: AbortSignal.timeout(10000),
      headers: {
        Authorization: `PortOne ${apiSecret}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
    if (!res.ok) {
      if (res.status === 404) throw new HttpError(404, 'payment_not_found');
      if (res.status === 401 || res.status === 403) throw new HttpError(503, 'billing_provider_auth_failed');
      throw new HttpError(res.status >= 500 ? 502 : 400, 'payment_provider_rejected');
    }
    return /** @type {Record<string, any>} */ (data);
  }

  return {
    provider: 'portone',

    async createCheckout({ orderId, sku, title, amount, currency, returnUrl, userId, email = '', name = '' }) {
      const cleanCurrency = String(currency || 'KRW').toUpperCase();
      const channelKey = cleanCurrency === 'USD' ? channels.usd : channels.krw;
      if (!storeId || !channelKey) throw new HttpError(503, 'billing_channel_not_configured');
      return {
        sdk: 'portone-v2',
        storeId,
        channelKey,
        paymentId: orderId,
        orderName: title || sku,
        totalAmount: Number(amount),
        currency: cleanCurrency,
        payMethod: 'CARD',
        customer: {
          customerId: userId,
          ...(email ? { email } : {}),
          ...(name ? { fullName: name } : {}),
        },
        ...(returnUrl ? { redirectUrl: returnUrl } : {}),
      };
    },

    async createBillingKeySession({ issueId, currency, userId, email = '', name = '', planTitle }) {
      const cleanCurrency = String(currency || 'KRW').toUpperCase();
      const channelKey = cleanCurrency === 'USD' ? channels.billingUsd : channels.billingKrw;
      if (!storeId || !channelKey) throw new HttpError(503, 'billing_channel_not_configured');
      return {
        sdk: 'portone-v2',
        storeId,
        channelKey,
        billingKeyMethod: 'CARD',
        issueId,
        issueName: planTitle,
        customer: {
          customerId: userId,
          ...(email ? { email } : {}),
          ...(name ? { fullName: name } : {}),
        },
      };
    },

    async confirmPayment({ orderId, paymentKey, amount, currency }) {
      const lookupId = String(paymentKey || orderId || '').trim();
      if (!lookupId) throw new HttpError(400, 'invalid_request');
      const data = await portoneRequest('GET', `/payments/${encodeURIComponent(lookupId)}`);
      if (String(data.status || '').toUpperCase() !== 'PAID') {
        throw new HttpError(409, 'payment_not_paid');
      }
      const paidTotal = Number(data.amount?.total ?? data.totalAmount ?? -1);
      if (!Number.isFinite(paidTotal) || paidTotal !== Number(amount)) {
        throw new HttpError(400, 'amount_mismatch');
      }
      const paidCurrency = String(data.currency || '').toUpperCase();
      if (currency && paidCurrency && paidCurrency !== String(currency).toUpperCase()) {
        throw new HttpError(400, 'currency_mismatch');
      }
      return {
        paymentKey: String(data.id || lookupId),
        amount: paidTotal,
        currency: paidCurrency || currency,
      };
    },

    async getBillingKey({ billingKey }) {
      const cleanKey = String(billingKey || '').trim();
      if (!cleanKey) throw new HttpError(400, 'invalid_billing_key');
      const data = await portoneRequest('GET', `/billing-keys/${encodeURIComponent(cleanKey)}`);
      if (String(data.status || '').toUpperCase() !== 'ISSUED') {
        throw new HttpError(409, 'billing_key_not_issued');
      }
      const method0 = Array.isArray(data.methods) && data.methods.length ? data.methods[0] : {};
      const card = method0?.card || {};
      const channel0 = Array.isArray(data.channels) && data.channels.length ? data.channels[0] : {};
      return {
        billingKey: String(data.billingKey || cleanKey),
        status: String(data.status),
        cardName: String(card.name || card.publisher || '').slice(0, 48),
        cardLast4: extractLast4(card.number || card.maskedNumber || ''),
        channelKey: String(channel0?.key || ''),
      };
    },

    async payWithBillingKey({ paymentId, billingKey, channelKey, orderName, amount, currency, userId, email = '', name = '' }) {
      const cleanCurrency = String(currency || 'KRW').toUpperCase();
      const resolvedChannel = channelKey || (cleanCurrency === 'USD' ? channels.billingUsd : channels.billingKrw);
      if (!resolvedChannel) throw new HttpError(503, 'billing_channel_not_configured');
      const data = await portoneRequest('POST', `/payments/${encodeURIComponent(paymentId)}/billing-key`, {
        billingKey,
        channelKey: resolvedChannel,
        orderName,
        customer: {
          id: userId,
          ...(email ? { email } : {}),
          ...(name ? { name: { full: name } } : {}),
        },
        amount: { total: Number(amount) },
        currency: cleanCurrency,
      });
      const paymentObj = data?.payment && typeof data.payment === 'object' ? data.payment : data;
      return {
        paymentKey: String(paymentObj?.id || paymentId),
        amount: Number(amount),
        currency: cleanCurrency,
      };
    },

    async deleteBillingKey({ billingKey }) {
      const cleanKey = String(billingKey || '').trim();
      if (!cleanKey) throw new HttpError(400, 'invalid_billing_key');
      return portoneRequest('DELETE', `/billing-keys/${encodeURIComponent(cleanKey)}`);
    },

    async cancelPayment({ orderId, paymentKey, reason, amount }) {
      const lookupId = String(paymentKey || orderId || '').trim();
      if (!lookupId) throw new HttpError(400, 'invalid_request');
      return portoneRequest('POST', `/payments/${encodeURIComponent(lookupId)}/cancel`, {
        reason: String(reason || 'user_request').slice(0, 200),
        ...(Number.isInteger(amount) && Number(amount) > 0 ? { amount: Number(amount) } : {}),
      });
    },

    async verifyWebhook({ headers, rawBody, nowSec = Math.floor(Date.now() / 1000) }) {
      const secretBytes = parseWebhookSecret(webhookSecret);
      const id = String(headers.get('webhook-id') || '').trim();
      const timestamp = String(headers.get('webhook-timestamp') || '').trim();
      const signatureHeader = String(headers.get('webhook-signature') || '').trim();
      if (!id || !timestamp || !signatureHeader) {
        throw new HttpError(401, 'invalid_webhook_signature');
      }
      const tsNum = Number(timestamp);
      if (!Number.isFinite(tsNum) || Math.abs(nowSec - tsNum) > WEBHOOK_TOLERANCE_SEC) {
        throw new HttpError(401, 'webhook_timestamp_expired');
      }
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        secretBytes,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
      );
      const signed = new Uint8Array(
        await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`))
      );
      const expectedB64 = encodeBase64(signed);
      const expectedBytes = new TextEncoder().encode(expectedB64);

      const candidates = signatureHeader.split(/\s+/).filter(Boolean);
      let matched = false;
      for (const token of candidates) {
        const [version, sigB64] = token.split(',', 2);
        if (version !== 'v1' || !sigB64) continue;
        const gotBytes = new TextEncoder().encode(sigB64);
        if (timingSafeEqualBytes(expectedBytes, gotBytes)) {
          matched = true;
          break;
        }
      }
      if (!matched) throw new HttpError(401, 'invalid_webhook_signature');

      /** @type {Record<string, any>} */
      let parsed = {};
      try {
        parsed = rawBody ? JSON.parse(rawBody) : {};
      } catch {
        throw new HttpError(400, 'invalid_webhook_payload');
      }
      const rawType = String(parsed.type || 'unknown');
      const data = parsed.data && typeof parsed.data === 'object' ? parsed.data : {};
      const typeMap = /** @type {Record<string, string>} */ ({
        'Transaction.Paid': 'payment.paid',
        'Transaction.Cancelled': 'payment.cancelled',
        'Transaction.Failed': 'payment.failed',
        'BillingKey.Issued': 'billing_key.issued',
        'BillingKey.Deleted': 'billing_key.deleted',
      });
      const eventType = typeMap[rawType] || rawType;
      const paymentId = String(data.paymentId || data.orderId || '');
      const amountTotal = data.amount && typeof data.amount === 'object' ? Number(data.amount.total) : Number(data.totalAmount);
      return {
        eventId: id,
        eventType,
        orderId: paymentId || undefined,
        paymentKey: String(data.paymentId || data.transactionId || paymentId || '') || undefined,
        billingKey: data.billingKey ? String(data.billingKey) : undefined,
        ...(Number.isFinite(amountTotal) ? { amount: amountTotal } : {}),
        ...(data.currency ? { currency: String(data.currency).toUpperCase() } : {}),
      };
    },

    async verifyIdentityVerification({ identityVerificationId }) {
      const cleanId = String(identityVerificationId || '').trim();
      if (!cleanId) throw new HttpError(400, 'invalid_identity_verification');
      const data = await portoneRequest('GET', `/identity-verifications/${encodeURIComponent(cleanId)}`);
      if (String(data.status || '').toUpperCase() !== 'VERIFIED') {
        throw new HttpError(409, 'identity_not_verified');
      }
      const vc = data.verifiedCustomer && typeof data.verifiedCustomer === 'object' ? data.verifiedCustomer : {};
      const birthDate = String(vc.birthDate || '').trim();
      const birthYear = parseBirthYear(birthDate);
      if (!birthYear) throw new HttpError(400, 'identity_birthdate_missing');
      const isAdultKr = currentKstYear() - birthYear >= 19;
      return {
        identityVerificationId: String(data.id || cleanId),
        birthDate,
        birthYear,
        isAdultKr,
        ci: String(vc.ci || data.ci || '').trim(),
      };
    },
  };
}

/** @type {PaymentAdapter} */
export const StubPaymentAdapter = Object.freeze({
  provider: 'none',
  async createCheckout(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async createBillingKeySession(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async confirmPayment(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async getBillingKey(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async payWithBillingKey(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async deleteBillingKey(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async verifyWebhook(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async cancelPayment(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
  async verifyIdentityVerification(_opts) { throw new HttpError(503, 'billing_provider_not_configured'); },
});

/**
 * @param {Record<string, any>} env
 * @param {typeof fetch} [fetchImpl]
 * @returns {PaymentAdapter}
 */
export function getPaymentAdapter(env, fetchImpl = fetch) {
  const name = String(env?.BILLING_PROVIDER || 'none').trim().toLowerCase();
  if (name === 'portone') return createPortOneV2Adapter(env, fetchImpl);
  return StubPaymentAdapter;
}
