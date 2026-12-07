import { before,after,test } from 'node:test';
import assert from 'node:assert/strict';
import { harness,Browser,emailLogin,account } from './harness.mjs';
import { SESSIONS } from '../src/services.js';
import { verifyServiceToken } from '../src/tokens.js';
import { fulfillPaidOrder, recordWebhookEvent, refundOrder } from '../src/billing.js';
let fixture,browser;
before(async()=>{fixture=await harness();browser=new Browser(fixture.mf);await emailLogin(browser,fixture,'gateway@gmail.com');});
after(async()=>fixture?.close());
const base=key=>SESSIONS+'/'+key+'/_account/';
const source=key=>'https://'+key+'.archerlab.dev';
async function join(key) {
  const local=await browser.json(base(key)+'session',{}, {origin:source(key)});
  const prepared=await browser.json(base(key)+'prepare',{csrf:local.data.csrf,returnPath:'/'},{origin:source(key)});
  const central=await browser.json(account+'/api/status');
  const ticket=await browser.json(account+'/api/sso',{csrf:central.data.csrf,request:prepared.data.request},{origin:source(key)});
  const result=await browser.json(base(key)+'complete',{csrf:local.data.csrf,request:prepared.data.request,code:ticket.data.code},{origin:source(key)});
  assert.equal(result.response.status,200);
  const issued=result.response.headers.getSetCookie().join(';');
  assert.ok(issued.includes('__Host-al_service_'+key+'='));
  for(const flag of ['Secure','HttpOnly','SameSite=Lax','Path=/'])assert.ok(issued.includes(flag));
  assert.doesNotMatch(issued,/Domain=/);
  return browser.json(base(key)+'session',{}, {origin:source(key)});
}
test('session API binds CORS to its specific service and exposes only POST endpoints',async()=>{
  for(const origin of ['https://cupid.archerlab.dev','https://latindance.kr','https://harem.archerlab.dev.evil.test']) {
    const result=await browser.request(base('harem')+'session',{}, {origin});
    assert.equal(result.status,403);assert.equal(result.headers.get('Access-Control-Allow-Origin'),null);
  }
  const response=await browser.request(base('harem')+'session',undefined,{method:'OPTIONS',headers:{Origin:source('harem'),'Access-Control-Request-Method':'POST'}});
  assert.equal(response.status,204);assert.equal(response.headers.get('Access-Control-Allow-Origin'),source('harem'));
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'),'true');
  assert.equal((await browser.request(base('harem')+'session')).status,404);
  assert.equal((await browser.request(base('harem')+'login')).status,404);
  assert.equal((await browser.request(base('photo')+'session',{}, {origin:'https://photo.archerlab.dev'})).status,403);
});
test('separate browser and session cookies preserve independent services and hide credentials',async()=>{
  const harem=await join('harem');const cupid=await join('cupid');const webtoon=await join('webtoon');const walkwithme=await join('walkwithme');
  assert.equal(harem.data.user.id,cupid.data.user.id);
  assert.equal(harem.data.user.id,webtoon.data.user.id);
  assert.equal(harem.data.user.id,walkwithme.data.user.id);
  assert.equal(harem.response.headers.get('Cache-Control'),'no-store');
  const jar=browser.cookies.get(SESSIONS);
  for(const key of ['harem','cupid','webtoon','walkwithme']) {
    assert.ok(jar.get('__Host-al_browser_'+key));assert.ok(jar.get('__Host-al_service_'+key));
  }
  assert.notEqual(jar.get('__Host-al_browser_harem'),jar.get('__Host-al_browser_cupid'));
  assert.notEqual(jar.get('__Host-al_service_harem'),jar.get('__Host-al_service_cupid'));
  for(const value of jar.values()) assert.ok(!JSON.stringify(harem.data).includes(value));
  const check=await browser.json(base('harem')+'session',{}, {origin:source('harem')});
  assert.equal(check.data.user.id,harem.data.user.id);
  const cookies=harem.response.headers.getSetCookie().join(';');
  assert.doesNotMatch(cookies,/Domain=/);
});
test('proofs from another service cannot authorize a mutation',async()=>{
  const status=await browser.json(base('harem')+'session',{}, {origin:source('harem')});
  const wrong=await browser.request(base('cupid')+'prepare',{csrf:status.data.csrf,returnPath:'/'},{origin:source('cupid')});
  assert.equal(wrong.status,403);
  const forged=await browser.request(base('harem')+'prepare',{returnPath:'/'},{origin:source('harem')});
  assert.equal(forged.status,400);
});
test('legacy origin cookies cannot be replayed as gateway sessions',async()=>{
  const origin=source('harem');
  const local=await browser.json(origin+'/_account/session',{});
  const prepared=await browser.json(origin+'/_account/prepare',{csrf:local.data.csrf,returnPath:'/'});
  const central=await browser.json(account+'/api/status');
  const ticket=await browser.json(account+'/api/sso',{csrf:central.data.csrf,request:prepared.data.request},{origin});
  await browser.json(origin+'/_account/complete',{csrf:local.data.csrf,request:prepared.data.request,code:ticket.data.code});
  const legacy=browser.cookies.get(origin).get('__Host-al_service');
  assert.ok(legacy);
  const status=await fixture.mf.dispatchFetch(base('harem')+'session',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'__Host-al_service_harem='+legacy},body:'{}'
  });
  assert.equal(status.status,200);assert.equal((await status.json()).user,null);
  assert.ok((await join('harem')).data.user);
});
test('central status stays private and rejects unregistered POST origins',async()=>{
  const response=await browser.request(account+'/api/status',{}, {origin:source('harem')});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'),source('harem'));
  for(const origin of ['https://latindance.kr','https://archerlab.dev.evil.test']) {
    const denied=await browser.request(account+'/api/status',{}, {origin});
    assert.equal(denied.status,403);assert.equal(denied.headers.get('Access-Control-Allow-Origin'),null);
  }
});
test('logging out invalidates every namespaced service session',async()=>{
  const central=await browser.json(account+'/api/status');
  await browser.json(account+'/api/logout',{csrf:central.data.csrf});
  for(const key of ['harem','cupid','webtoon','walkwithme']) {
    const result=await browser.json(base(key)+'session',{}, {origin:source(key)});
    assert.equal(result.data.user,null);
  }
});

test('service token issuance, audience isolation, central logout revocation, and billing foundation work end-to-end', async () => {
  const b = new Browser(fixture.mf, '203.0.113.55');
  await emailLogin(b, fixture, 'billing-member@gmail.com');
  const central = await b.json(account + '/api/status');
  const userId = central.data.user.id;

  // Join webtoon service session and mint short-lived service JWT
  const local = await b.json(base('webtoon') + 'session', {}, { origin: source('webtoon') });
  const prep = await b.json(base('webtoon') + 'prepare', { csrf: local.data.csrf, returnPath: '/' }, { origin: source('webtoon') });
  const ticket = await b.json(account + '/api/sso', { csrf: central.data.csrf, request: prep.data.request }, { origin: source('webtoon') });
  await b.json(base('webtoon') + 'complete', { csrf: local.data.csrf, request: prep.data.request, code: ticket.data.code }, { origin: source('webtoon') });

  const tokRes = await b.json(base('webtoon') + 'token', { csrf: local.data.csrf }, { origin: source('webtoon') });
  assert.equal(tokRes.response.status, 200);
  assert.ok(tokRes.data.token);

  const secret = 'test-only-secret-with-over-32-characters';
  const verified = await verifyServiceToken(secret, fixture.db, tokRes.data.token, 'webtoon');
  assert.equal(verified.valid, true);
  assert.equal(verified.user.id, userId);

  const wrongAud = await verifyServiceToken(secret, fixture.db, tokRes.data.token, 'karma');
  assert.equal(wrongAud.valid, false);

  // Billing catalog & authenticated summary
  const cat = await b.json(account + '/api/billing/catalog');
  assert.equal(cat.response.status, 200);
  assert.equal(cat.data.checkoutEnabled, false);
  assert.ok(cat.data.products.some(p => p.sku === 'credits_3000'));
  assert.ok(cat.data.products.some(p => p.sku === 'sub_plus_krw'));

  const unauthSummary = await new Browser(fixture.mf, '203.0.113.56').request(account + '/api/billing/me');
  assert.equal(unauthSummary.status, 401);

  const summaryBefore = await b.json(account + '/api/billing/me');
  assert.equal(summaryBefore.response.status, 200);
  assert.equal(summaryBefore.data.credits.available, true);
  assert.equal(summaryBefore.data.credits.exists, false);

  // Order creation enforces terms consent and idempotency
  const badOrder = await b.request(account + '/api/billing/orders', {
    csrf: central.data.csrf, sku: 'credits_3000', idempotencyKey: 'idem_missing_terms_1',
    termsAccepted: false, termsVersion: '2026-12-07'
  });
  assert.equal(badOrder.status, 400);

  const ord1 = await b.json(account + '/api/billing/orders', {
    csrf: central.data.csrf, sku: 'credits_5000', idempotencyKey: 'idem_order_credits_5000',
    termsAccepted: true, termsVersion: '2026-12-07', returnUrl: 'https://harem.archerlab.dev/'
  });
  assert.equal(ord1.response.status, 200);
  assert.equal(ord1.data.amount, 5000);
  assert.equal(ord1.data.replayed, false);

  const ordReplay = await b.json(account + '/api/billing/orders', {
    csrf: central.data.csrf, sku: 'credits_5000', idempotencyKey: 'idem_order_credits_5000',
    termsAccepted: true, termsVersion: '2026-12-07'
  });
  assert.equal(ordReplay.data.orderId, ord1.data.orderId);
  assert.equal(ordReplay.data.replayed, true);

  const ordConflict = await b.request(account + '/api/billing/orders', {
    csrf: central.data.csrf, sku: 'credits_3000', idempotencyKey: 'idem_order_credits_5000',
    termsAccepted: true, termsVersion: '2026-12-07'
  });
  assert.equal(ordConflict.status, 409);

  // Checkout confirm stays locked until BILLING_CHECKOUT_ENABLED=true
  assert.equal((await b.request(account + '/api/billing/confirm', {
    csrf: central.data.csrf, orderId: ord1.data.orderId, paymentKey: 'pk_1', amount: 5000
  })).status, 503);

  // Direct fulfillment + webhook deduplication + refund verification via CREDITS binding
  const mockCreditsEnv = {
    CREDITS: {
      async grantPaidCredits(uid, orderId, amount) {
        const entry = fixture.mockCredits.get(uid) || { exists: true, balance: 1000, orders: new Set() };
        if (!entry.orders.has(orderId)) { entry.orders.add(orderId); entry.balance += amount; }
        fixture.mockCredits.set(uid, entry);
        return { granted: true, eventKey: 'purchase:' + orderId, wallet: { balance: entry.balance } };
      },
      async revokePaidCredits(uid, orderId, amount) {
        const entry = fixture.mockCredits.get(uid);
        if (!entry || entry.balance < amount) return { revoked: false, reason: 'ALREADY_SPENT' };
        entry.balance -= amount;
        return { revoked: true, eventKey: 'purchase_refund:' + orderId, wallet: { balance: entry.balance } };
      }
    }
  };
  await assert.rejects(() => fulfillPaidOrder(mockCreditsEnv, fixture.db, {
    orderId: ord1.data.orderId, provider: 'toss', providerPaymentKey: 'pk_mismatch', paidAmount: 100
  }), e => e.message === 'amount_mismatch');

  const fulfilled = await fulfillPaidOrder(mockCreditsEnv, fixture.db, {
    orderId: ord1.data.orderId, provider: 'toss', providerPaymentKey: 'pk_live_001', paidAmount: 5000
  });
  assert.equal(fulfilled.status, 'fulfilled');
  assert.equal(fixture.mockCredits.get(userId).balance, 6300);

  const w1 = await recordWebhookEvent(fixture.db, { provider: 'toss', eventId: 'evt_1', orderId: ord1.data.orderId, eventType: 'payment.paid', rawBody: '{}' });
  const w2 = await recordWebhookEvent(fixture.db, { provider: 'toss', eventId: 'evt_1', orderId: ord1.data.orderId, eventType: 'payment.paid', rawBody: '{}' });
  assert.equal(w1.duplicate, false);
  assert.equal(w2.duplicate, true);

  // Entitlement order fulfillment & token claim inclusion
  await fixture.db.prepare('UPDATE products SET active=1 WHERE sku=?').bind('webtoon_pass_30d').run();
  const entOrd = await b.json(account + '/api/billing/orders', {
    csrf: central.data.csrf, sku: 'webtoon_pass_30d', idempotencyKey: 'idem_ent_webtoon_1',
    termsAccepted: true, termsVersion: '2026-12-07'
  });
  await fulfillPaidOrder(mockCreditsEnv, fixture.db, {
    orderId: entOrd.data.orderId, provider: 'toss', providerPaymentKey: 'pk_ent_1', paidAmount: 3900
  });
  const tokWithEnt = await b.json(base('webtoon') + 'token', { csrf: local.data.csrf }, { origin: source('webtoon') });
  const verifiedEnt = await verifyServiceToken(secret, fixture.db, tokWithEnt.data.token, 'webtoon');
  assert.equal(verifiedEnt.valid, true);
  assert.equal(verifiedEnt.entitlements.length, 1);
  assert.equal(verifiedEnt.entitlements[0].feature_key, 'all_episodes');

  // Refund reverses unused credits and revokes entitlement
  const refundedCredits = await refundOrder(mockCreditsEnv, fixture.db, { orderId: ord1.data.orderId, userId });
  assert.equal(refundedCredits.status, 'refunded');
  assert.equal(fixture.mockCredits.get(userId).balance, 1000);

  const refundedEnt = await refundOrder(mockCreditsEnv, fixture.db, { orderId: entOrd.data.orderId, userId });
  assert.equal(refundedEnt.status, 'refunded');

  // Central logout revokes previously issued service JWT immediately
  await b.json(account + '/api/logout', { csrf: central.data.csrf });
  const revoked = await verifyServiceToken(secret, fixture.db, tokWithEnt.data.token, 'webtoon');
  assert.equal(revoked.valid, false);
  assert.equal(revoked.reason, 'session_revoked');
});
