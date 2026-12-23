import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { harness, Browser, account, emailLogin } from './harness.mjs';
import { createPortOneV2Adapter, resolveBillingAccess } from '../src/payment-adapter.js';
import {
  startSubscriptionCheckout,
  activateSubscription,
  cancelSubscription,
  resumeSubscription,
  processDueSubscriptions,
  startKrIdentityVerification,
  completeKrIdentityVerification,
  completeOverseasAgeGate,
  getAdultStatus,
} from '../src/billing.js';
import { encryptSecret, decryptSecret } from '../src/security.js';
import { verifyServiceToken } from '../src/tokens.js';
import { SESSIONS } from '../src/services.js';

let fixture;
const TEST_WEBHOOK_RAW = new TextEncoder().encode('super-secret-portone-webhook-key-32b');
const TEST_WEBHOOK_SECRET = 'whsec_' + btoa(String.fromCharCode(...TEST_WEBHOOK_RAW));

function mockPortOneFetch(overrides = {}) {
  return async (url, init = {}) => {
    const u = new URL(String(url));
    if (u.pathname.startsWith('/billing-keys/') && (!init.method || init.method === 'GET')) {
      return Response.json({
        billingKey: u.pathname.split('/').pop(),
        status: 'ISSUED',
        methods: [{ type: 'BillingKeyPaymentMethodCard', card: { name: '현대카드', number: '4330-****-****-7890' } }],
        channels: [{ key: 'ch-billing-krw' }],
      });
    }
    if (u.pathname.endsWith('/billing-key') && init.method === 'POST') {
      if (overrides.failBillingPay) {
        return Response.json({ type: 'PG_PROVIDER_ERROR', message: 'Card declined' }, { status: 400 });
      }
      const reqBody = JSON.parse(String(init.body || '{}'));
      return Response.json({
        payment: {
          id: u.pathname.split('/')[2],
          status: 'PAID',
          amount: reqBody.amount,
          currency: reqBody.currency,
        },
      });
    }
    if (u.pathname.startsWith('/payments/') && (!init.method || init.method === 'GET')) {
      return Response.json({
        id: u.pathname.split('/').pop(),
        status: overrides.paymentStatus || 'PAID',
        amount: { total: overrides.paidAmount ?? 5000 },
        currency: overrides.paidCurrency || 'KRW',
      });
    }
    if (u.pathname.startsWith('/identity-verifications/')) {
      return Response.json({
        id: u.pathname.split('/').pop(),
        status: 'VERIFIED',
        verifiedCustomer: {
          name: '테스트유저',
          birthDate: overrides.birthDate || '1998-05-12',
          ci: overrides.ci || 'RAW_SENSITIVE_CI_VALUE_12345',
        },
      });
    }
    return new Response('Not found', { status: 404 });
  };
}

async function signStandardWebhook(secret, id, timestamp, rawBody) {
  const b64 = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  const bin = atob(b64);
  const raw = Uint8Array.from(bin, c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${id}.${timestamp}.${rawBody}`)));
  return 'v1,' + btoa(String.fromCharCode(...sig));
}

before(async () => {
  fixture = await harness({
    bindings: {
      BILLING_PROVIDER: 'portone',
      BILLING_CHECKOUT_ENABLED: 'true',
      BILLING_MODE: 'test',
      BILLING_TEST_ALLOWLIST: 'tester@gmail.com,overseas-member@gmail.com,webhook-tester@gmail.com',
      PORTONE_STORE_ID: 'store-test-001',
      PORTONE_CHANNEL_KEY_KRW: 'ch-krw-001',
      PORTONE_CHANNEL_KEY_USD: 'ch-usd-001',
      PORTONE_BILLING_CHANNEL_KEY_KRW: 'ch-bill-krw-001',
      PORTONE_BILLING_CHANNEL_KEY_USD: 'ch-bill-usd-001',
      PORTONE_IDENTITY_CHANNEL_KEY: 'ch-idv-001',
      PORTONE_API_SECRET: 'portone-api-secret-test',
      PORTONE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
    },
  });
});

after(async () => fixture?.close());

test('catalog exposes KRW & USD monthly subscriptions and permanent top-ups with credits_1000 retired', async () => {
  const b = new Browser(fixture.mf, '198.51.100.70');
  const { response, data } = await b.json(account + '/api/billing/catalog');
  assert.equal(response.status, 200);
  const skus = new Set(data.products.map(p => p.sku));
  assert.equal(skus.has('credits_1000'), false);
  for (const expected of [
    'sub_starter_krw', 'sub_plus_krw', 'sub_pro_krw',
    'sub_starter_usd', 'sub_plus_usd', 'sub_pro_usd',
    'credits_3000', 'credits_5000', 'credits_10000', 'credits_30000', 'credits_50000',
    'credits_3000_usd', 'credits_5000_usd', 'credits_10000_usd', 'credits_30000_usd', 'credits_50000_usd',
  ]) {
    assert.ok(skus.has(expected), `missing SKU: ${expected}`);
  }
  const usdPlus = data.products.find(p => p.sku === 'sub_plus_usd');
  assert.equal(usdPlus.currency, 'USD');
  assert.equal(usdPlus.amount, 799);
  assert.equal(usdPlus.creditGrant, 15000);
});

test('test mode allowlist isolates PortOne checkout to allowlisted accounts only', async () => {
  const allowlisted = new Browser(fixture.mf, '198.51.100.71');
  await emailLogin(allowlisted, fixture, 'tester@gmail.com');
  const { data: testerMe } = await allowlisted.json(account + '/api/billing/me');
  assert.equal(testerMe.mode, 'test');
  assert.equal(testerMe.isTestUser, true);
  assert.equal(testerMe.checkoutAvailable, true);
  assert.equal(testerMe.billingKeyAvailable, true);
  assert.equal(testerMe.identityAvailable, true);

  const ordRes = await allowlisted.json(account + '/api/billing/orders', {
    csrf: testerMe.user ? (await allowlisted.json(account + '/api/status')).data.csrf : '',
    sku: 'credits_5000_usd',
    idempotencyKey: 'idem_tester_usd_5000',
    termsAccepted: true,
    termsVersion: '2026-12-07',
  });
  assert.equal(ordRes.response.status, 200);
  assert.equal(ordRes.data.checkoutEnabled, true);
  assert.equal(ordRes.data.checkout.sdk, 'portone-v2');
  assert.equal(ordRes.data.checkout.currency, 'USD');
  assert.equal(ordRes.data.checkout.totalAmount, 399);

  // Regular live user cannot trigger test checkout
  const ordinary = new Browser(fixture.mf, '198.51.100.72');
  await emailLogin(ordinary, fixture, 'ordinary-user@gmail.com');
  const { data: ordMe } = await ordinary.json(account + '/api/billing/me');
  assert.equal(ordMe.mode, 'test');
  assert.equal(ordMe.isTestUser, false);
  assert.equal(ordMe.checkoutAvailable, false);
  assert.equal(ordMe.billingKeyAvailable, false);
  const ordSt = (await ordinary.json(account + '/api/status')).data;
  const subStart = await ordinary.request(account + '/api/billing/subscriptions/start', {
    csrf: ordSt.csrf,
    sku: 'sub_plus_krw',
    termsAccepted: true,
    termsVersion: '2026-12-07',
  });
  assert.equal(subStart.status, 503);

  const ordinaryAgeGate = await ordinary.json(account + '/api/identity/age-gate', {
    csrf: ordSt.csrf,
    birthYear: 1999,
    birthMonth: 6,
    birthDay: 15,
    confirmedAdult: true,
  }, { headers: { 'CF-IPCountry': 'US' } });
  assert.equal(ordinaryAgeGate.response.status, 503);
  assert.equal(ordinaryAgeGate.data.error, 'identity_provider_not_configured');

  const accessLive = resolveBillingAccess({
    BILLING_PROVIDER: 'portone',
    BILLING_CHECKOUT_ENABLED: 'true',
    BILLING_MODE: 'live',
    PORTONE_STORE_ID: 'st',
    PORTONE_API_SECRET: 'sec',
    PORTONE_CHANNEL_KEY_KRW: 'ck',
  }, 'ordinary-user@gmail.com');
  assert.equal(accessLive.checkoutAvailable, true);
});

test('billing key AES-GCM encryption, subscription activation, bundle entitlements, cancel/resume, and cron renewal work end-to-end', async () => {
  const secret = 'test-only-secret-with-over-32-characters';
  const enc = await encryptSecret(secret, 'bk_live_secret_token');
  assert.ok(enc.startsWith('v1:'));
  assert.equal(await decryptSecret(secret, enc), 'bk_live_secret_token');

  const b = new Browser(fixture.mf, '198.51.100.73');
  await emailLogin(b, fixture, 'tester@gmail.com');
  const { data: st } = await b.json(account + '/api/status');
  const userId = st.user.id;

  const env = {
    SESSION_SECRET: secret,
    BILLING_PROVIDER: 'portone',
    BILLING_CHECKOUT_ENABLED: 'true',
    BILLING_MODE: 'test',
    BILLING_TEST_ALLOWLIST: 'tester@gmail.com',
    BILLING_TERMS_VERSION: '2026-12-07',
    PORTONE_STORE_ID: 'store-test-001',
    PORTONE_CHANNEL_KEY_KRW: 'ch-krw-001',
    PORTONE_CHANNEL_KEY_USD: 'ch-usd-001',
    PORTONE_BILLING_CHANNEL_KEY_KRW: 'ch-bill-krw-001',
    PORTONE_BILLING_CHANNEL_KEY_USD: 'ch-bill-usd-001',
    PORTONE_API_SECRET: 'portone-api-secret-test',
    CREDITS: {
      async grantPaidCredits(uid, orderId, amount) {
        const entry = fixture.mockCredits.get(uid) || { exists: true, balance: 1000, subBalance: 0, orders: new Set(), subOrders: new Set() };
        if (!entry.orders.has(orderId)) { entry.orders.add(orderId); entry.balance += amount; }
        fixture.mockCredits.set(uid, entry);
        return { granted: true, eventKey: 'purchase:' + orderId, wallet: { balance: entry.balance + entry.subBalance } };
      },
      async grantSubscriptionCredits(uid, orderId, amount, periodEndMs) {
        const entry = fixture.mockCredits.get(uid) || { exists: true, balance: 1000, subBalance: 0, orders: new Set(), subOrders: new Set() };
        if (!entry.subOrders) entry.subOrders = new Set();
        if (!entry.subOrders.has(orderId)) {
          entry.subOrders.add(orderId);
          entry.subBalance = amount; // monthly reset
          entry.subExpiresAt = periodEndMs;
        }
        fixture.mockCredits.set(uid, entry);
        return { granted: true, eventKey: 'sub:' + orderId, wallet: { balance: entry.balance + entry.subBalance } };
      },
    },
  };

  const started = await startSubscriptionCheckout(env, fixture.db, {
    userId,
    userEmail: 'tester@gmail.com',
    userName: 'tester',
    sku: 'sub_plus_krw',
    termsAccepted: true,
    termsVersion: '2026-12-07',
  });
  assert.equal(started.billingSession.channelKey, 'ch-bill-krw-001');

  const nowSec = Math.floor(Date.now() / 1000);
  const activated = await activateSubscription(env, fixture.db, {
    userId,
    userEmail: 'tester@gmail.com',
    userName: 'tester',
    sku: 'sub_plus_krw',
    billingKey: 'bk_portone_test_999',
    idempotencyKey: 'idem_sub_plus_1',
    termsAccepted: true,
    termsVersion: '2026-12-07',
    nowSec,
  }, mockPortOneFetch());

  assert.equal(activated.replayed, false);
  assert.equal(activated.subscription.sku, 'sub_plus_krw');
  assert.equal(activated.subscription.cardLast4, '7890');
  assert.equal('billing_key_enc' in activated.subscription, false);
  assert.equal(fixture.mockCredits.get(userId).subBalance, 15000);

  // Verify bundle entitlements via /api/billing/me and token verification
  const { data: meAfter } = await b.json(account + '/api/billing/me');
  assert.equal(meAfter.subscriptions.length, 1);
  assert.equal(meAfter.credits.subscriptionBalance, 15000);
  const entKeys = new Set(meAfter.entitlements.map(e => `${e.service_key}:${e.feature_key}`));
  for (const key of ['shared:plus', 'karma:pro', 'golf:pro', 'webtoon:all_episodes', 'shared:persona_slot_4']) {
    assert.ok(entKeys.has(key), `missing entitlement: ${key}`);
  }

  // Cancel & resume via HTTP endpoints
  const subId = activated.subscription.id;
  const cancelled = await b.json(account + '/api/billing/subscriptions/cancel', { csrf: st.csrf, subscriptionId: subId });
  assert.equal(cancelled.response.status, 200);
  assert.equal(cancelled.data.subscription.cancelAtPeriodEnd, true);
  assert.equal(cancelled.data.subscription.nextBillingAt, null);

  const resumed = await b.json(account + '/api/billing/subscriptions/resume', { csrf: st.csrf, subscriptionId: subId });
  assert.equal(resumed.response.status, 200);
  assert.equal(resumed.data.subscription.cancelAtPeriodEnd, false);
  assert.ok(resumed.data.subscription.nextBillingAt > nowSec);

  // Cron renewal at period end resets monthly balance & advances next_billing_at
  const dueTime = nowSec + 30 * 86400 + 60;
  fixture.mockCredits.get(userId).subBalance = 300; // leftover from prior month
  const cronOk = await processDueSubscriptions(env, fixture.db, { nowSec: dueTime }, mockPortOneFetch());
  assert.equal(cronOk.renewed, 1);
  assert.equal(cronOk.failed, 0);
  assert.equal(fixture.mockCredits.get(userId).subBalance, 15000);

  // Second run at same timestamp is a no-op
  const cronNoop = await processDueSubscriptions(env, fixture.db, { nowSec: dueTime }, mockPortOneFetch());
  assert.equal(cronNoop.processed, 0);

  // Failed renewal increments retry_count and transitions to past_due -> expired
  const nextDue = dueTime + 30 * 86400;
  const fail1 = await processDueSubscriptions(env, fixture.db, { nowSec: nextDue }, mockPortOneFetch({ failBillingPay: true }));
  assert.equal(fail1.failed, 1);
  const row1 = await fixture.db.prepare('SELECT status, retry_count FROM subscriptions WHERE id = ?').bind(subId).first();
  assert.equal(row1.status, 'past_due');
  assert.equal(row1.retry_count, 1);
});

test('PortOne Standard Webhooks HMAC verification accepts valid Transaction.Paid and rejects forged/expired payloads', async () => {
  const nowSec = Math.floor(Date.now() / 1000);
  const adapter = createPortOneV2Adapter({
    PORTONE_API_SECRET: 'sec',
    PORTONE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
  }, mockPortOneFetch());

  const payload = JSON.stringify({
    type: 'Transaction.Paid',
    data: { paymentId: 'ord_wh_1', transactionId: 'tx_wh_1', amount: { total: 5000 }, currency: 'KRW' },
  });
  const sig = await signStandardWebhook(TEST_WEBHOOK_SECRET, 'msg_123', String(nowSec), payload);
  const headers = new Headers({
    'webhook-id': 'msg_123',
    'webhook-timestamp': String(nowSec),
    'webhook-signature': sig,
  });
  const verified = await adapter.verifyWebhook({ headers, rawBody: payload, provider: 'portone', nowSec });
  assert.equal(verified.eventType, 'payment.paid');
  assert.equal(verified.orderId, 'ord_wh_1');
  assert.equal(verified.amount, 5000);

  const forgedHeaders = new Headers({
    'webhook-id': 'msg_123',
    'webhook-timestamp': String(nowSec),
    'webhook-signature': 'v1,Zm9yZ2Vk',
  });
  await assert.rejects(() => adapter.verifyWebhook({ headers: forgedHeaders, rawBody: payload, provider: 'portone', nowSec }), e => e.status === 401);

  const oldHeaders = new Headers({
    'webhook-id': 'msg_123',
    'webhook-timestamp': String(nowSec - 600),
    'webhook-signature': await signStandardWebhook(TEST_WEBHOOK_SECRET, 'msg_123', String(nowSec - 600), payload),
  });
  await assert.rejects(() => adapter.verifyWebhook({ headers: oldHeaders, rawBody: payload, provider: 'portone', nowSec }), e => e.status === 401);
});

test('a paid webhook is fulfilled on retry after the credits service fails, then deduplicated', async () => {
  const b = new Browser(fixture.mf, '203.0.113.61');
  const { csrf } = await emailLogin(b, fixture, 'webhook-tester@gmail.com');
  const userId = (await b.json(account + '/api/status')).data.user.id;
  const order = await b.json(account + '/api/billing/orders', {
    csrf, sku: 'credits_5000', idempotencyKey: 'idem_webhook_retry_1', termsAccepted: true, termsVersion: '2026-12-07',
  });
  assert.equal(order.response.status, 200, JSON.stringify(order.data));
  const orderId = order.data.orderId;
  const row = await fixture.db.prepare('SELECT amount, currency FROM billing_orders WHERE order_id = ?').bind(orderId).first();
  const payload = JSON.stringify({ type: 'Transaction.Paid', data: { paymentId: orderId, amount: { total: row.amount }, currency: row.currency } });
  const deliver = async () => {
    const stamp = String(Math.floor(Date.now() / 1000));
    const response = await fixture.mf.dispatchFetch(account + '/api/billing/webhook/portone', {
      method: 'POST', body: payload,
      headers: { 'webhook-id': 'msg_retry_1', 'webhook-timestamp': stamp, 'webhook-signature': await signStandardWebhook(TEST_WEBHOOK_SECRET, 'msg_retry_1', stamp, payload) },
    });
    return { status: response.status, data: await response.json() };
  };
  const eventStatus = async () => (await fixture.db.prepare("SELECT status FROM payment_webhook_events WHERE event_id = 'msg_retry_1'").first()).status;
  const balance = () => fixture.mockCredits.get(userId)?.balance;

  fixture.mockCredits.get = () => { throw new Error('credits down'); };
  try { assert.equal((await deliver()).status, 503); } finally { delete fixture.mockCredits.get; }
  assert.equal(await eventStatus(), 'received');

  assert.deepEqual(await deliver(), { status: 200, data: { ok: true, duplicate: false } });
  assert.equal(await eventStatus(), 'processed');
  const granted = balance();
  assert.ok(granted > 1000);
  assert.deepEqual(await deliver(), { status: 200, data: { ok: true, duplicate: true } });
  assert.equal(balance(), granted);
});

test('adult verification enforces KR PASS (hashed CI only) vs overseas 18+ age gate and surfaces status in service tokens', async () => {
  const bKr = new Browser(fixture.mf, '198.51.100.74');
  await emailLogin(bKr, fixture, 'tester@gmail.com');
  const { data: stKr } = await bKr.json(account + '/api/status');
  const krUserId = stKr.user.id;

  // Korean user cannot use overseas self-attestation gate
  const krBlocked = await bKr.json(account + '/api/identity/age-gate', {
    csrf: stKr.csrf, birthYear: 1995, birthMonth: 1, birthDay: 1, confirmedAdult: true,
  }, { headers: { 'CF-IPCountry': 'KR' } });
  assert.equal(krBlocked.response.status, 403);
  assert.equal(krBlocked.data.error, 'kr_pass_required');

  const env = {
    SESSION_SECRET: 'test-only-secret-with-over-32-characters',
    BILLING_PROVIDER: 'portone',
    BILLING_CHECKOUT_ENABLED: 'true',
    BILLING_MODE: 'test',
    BILLING_TEST_ALLOWLIST: 'tester@gmail.com',
    PORTONE_STORE_ID: 'store-test-001',
    PORTONE_IDENTITY_CHANNEL_KEY: 'ch-idv-001',
    PORTONE_API_SECRET: 'portone-api-secret-test',
  };

  // Minor via PASS is rejected
  const minorStart = await startKrIdentityVerification(env, fixture.db, { userId: krUserId, email: 'tester@gmail.com', country: 'KR' });
  await assert.rejects(
    () => completeKrIdentityVerification(env, fixture.db, { userId: krUserId, identityVerificationId: minorStart.verificationId }, mockPortOneFetch({ birthDate: '2012-03-01' })),
    e => e.status === 403 && e.message === 'adult_age_required'
  );

  // Adult via PASS succeeds and hashes CI
  const adultStart = await startKrIdentityVerification(env, fixture.db, { userId: krUserId, email: 'tester@gmail.com', country: 'KR' });
  const adultRes = await completeKrIdentityVerification(env, fixture.db, {
    userId: krUserId,
    identityVerificationId: adultStart.verificationId,
  }, mockPortOneFetch({ birthDate: '1995-03-01', ci: 'SENSITIVE_KR_CI_SECRET' }));
  assert.equal(adultRes.verified, true);
  assert.equal(adultRes.method, 'portone_pass');
  const dbUser = await fixture.db.prepare('SELECT adult_ci_hash FROM users WHERE id = ?').bind(krUserId).first();
  assert.ok(dbUser.adult_ci_hash && dbUser.adult_ci_hash !== 'SENSITIVE_KR_CI_SECRET');

  // Overseas user uses 18+ age gate and token reflects adultVerified: true
  const bUs = new Browser(fixture.mf, '198.51.100.75');
  await emailLogin(bUs, fixture, 'overseas-member@gmail.com');
  const { data: stUs } = await bUs.json(account + '/api/status');
  assert.equal((await getAdultStatus(fixture.db, stUs.user.id)).verified, false);

  const minorUs = await bUs.json(account + '/api/identity/age-gate', {
    csrf: stUs.csrf, birthYear: 2012, birthMonth: 6, birthDay: 15, confirmedAdult: true,
  }, { headers: { 'CF-IPCountry': 'US' } });
  assert.equal(minorUs.response.status, 403);
  assert.equal(minorUs.data.error, 'adult_age_required');

  const okUs = await bUs.json(account + '/api/identity/age-gate', {
    csrf: stUs.csrf, birthYear: 1999, birthMonth: 6, birthDay: 15, confirmedAdult: true,
  }, { headers: { 'CF-IPCountry': 'US' } });
  assert.equal(okUs.response.status, 200);
  assert.equal(okUs.data.verified, true);
  assert.equal(okUs.data.method, 'self_attest_18');

  // Issue service token & verify adultVerified flag
  const local = await bUs.json(SESSIONS + '/harem/_account/session', {}, { origin: 'https://harem.archerlab.dev' });
  const prep = await bUs.json(SESSIONS + '/harem/_account/prepare', { csrf: local.data.csrf, returnPath: '/' }, { origin: 'https://harem.archerlab.dev' });
  const ticket = await bUs.json(account + '/api/sso', { csrf: stUs.csrf, request: prep.data.request }, { origin: 'https://harem.archerlab.dev' });
  await bUs.json(SESSIONS + '/harem/_account/complete', { csrf: local.data.csrf, request: prep.data.request, code: ticket.data.code }, { origin: 'https://harem.archerlab.dev' });
  const tok = await bUs.json(SESSIONS + '/harem/_account/token', { csrf: local.data.csrf }, { origin: 'https://harem.archerlab.dev' });
  const verifiedTok = await verifyServiceToken('test-only-secret-with-over-32-characters', fixture.db, tok.data.token, 'harem');
  assert.equal(verifiedTok.valid, true);
  assert.equal(verifiedTok.adultVerified, true);
});
