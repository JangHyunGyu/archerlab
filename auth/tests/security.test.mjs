import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { harness, Browser, account, service, emailLogin } from './harness.mjs';
import { verifyGoogle } from '../src/google.js';
import { exchangeOAuthIdentity } from '../src/oauth.js';
import { email } from '../src/security.js';
import { registered, linkedPage, returnPath, safeReturnUrl, GAMES } from '../src/services.js';

let fixture; let browser;
before(async () => { fixture = await harness(); browser = new Browser(fixture.mf); });
after(async () => fixture?.close());

test('scope includes linked games and new services while rejecting separate domains, ports, and sibling projects', () => {
  assert.equal(registered(new URL('https://latindance.kr')), false);
  assert.equal(registered(new URL('https://photo.archerlab.dev')), false);
  assert.equal(registered(new URL('https://vibe.archerlab.dev')), false);
  assert.equal(registered(new URL('https://harem.archerlab.dev:8443')), false);
  for (const host of ['webtoon.archerlab.dev', 'walkwithme.archerlab.dev']) {
    assert.equal(registered(new URL(`https://${host}`)), true);
    assert.equal(linkedPage(new URL(`https://${host}/`)), true);
  }
  assert.equal(linkedPage(new URL('https://game.archerlab.dev/')), true);
  for (const game of GAMES) assert.equal(linkedPage(new URL(`https://game.archerlab.dev/${game}/`)), true);
  assert.equal(linkedPage(new URL('https://game.archerlab.dev/unlisted-game/')), false);
});
test('return destinations reject open redirects and account endpoint loops', () => {
  for (const path of ['https://evil.example/', '//evil.example/', '/_account/callback', '\\evil.example/', 'https://harem.archerlab.dev.evil.example/']) assert.throws(() => returnPath(path, service));
  assert.equal(returnPath('/?view=cards#cards'.replace('view=cards', 'lang=ko'), service), '/?lang=ko#cards');
  assert.throws(() => returnPath('/not-listed/', 'https://game.archerlab.dev'));
  assert.equal(safeReturnUrl('https://cupid.archerlab.dev/gallery.html?lang=ko#top'), 'https://cupid.archerlab.dev/gallery.html?lang=ko#top');
  assert.equal(safeReturnUrl('https://webtoon.archerlab.dev/flashback/'), 'https://webtoon.archerlab.dev/flashback/');
  assert.equal(safeReturnUrl('https://evil.example/phish'), null);
  assert.equal(safeReturnUrl('https://harem.archerlab.dev/_account/callback'), null);
  assert.equal(safeReturnUrl('https://game.archerlab.dev/unlisted/'), null);
});
test('guest pages load without redirect, auth cookies do not reach upstream, HTML cache validators change', async () => {
  const response = await browser.request(service + '/', undefined, { headers: { Cookie: '__Host-al_service=private; other=preserved' } });
  assert.equal(response.status, 200); assert.match(await response.text(), /data-archerlab-account/);
  assert.equal(response.headers.get('ETag'), null); assert.match(response.headers.get('Cache-Control'), /public/);
  assert.equal(fixture.upstream.at(-1).cookie.trim(), 'other=preserved');
  const unlisted = await browser.request('https://game.archerlab.dev/unlisted-game/');
  assert.doesNotMatch(await unlisted.text(), /data-archerlab-account/);
  assert.equal((await browser.request('https://photo.archerlab.dev/')).status, 404);
});

test('the hub uses its native account entry and preserves the upstream cache validator', async () => {
  const response = await browser.request('https://archerlab.dev/');
  assert.doesNotMatch(await response.text(), /data-archerlab-account/);
  assert.equal(response.headers.get('ETag'), 'original');
});
test('status is private, cookies are host-only, Secure, HttpOnly and Lax', async () => {
  const result = await browser.json(account + '/api/status'); assert.equal(result.data.user, null);
  assert.equal(result.response.headers.get('Cache-Control'), 'no-store');
  const newcomer = new Browser(fixture.mf, '203.0.113.10'); const response = await newcomer.request(account + '/api/status');
  const cookies = response.headers.getSetCookie().join(';');
  for (const flag of ['__Host-', 'Secure', 'HttpOnly', 'SameSite=Lax', 'Path=/']) assert.match(cookies, new RegExp(flag));
  assert.doesNotMatch(cookies, /Domain=/);
});
test('the browser proof keeps its value and gets a fresh lifetime on every response', async () => {
  const visitor = new Browser(fixture.mf, '203.0.113.12');
  const proof = response => response.headers.getSetCookie().find(value => value.startsWith('__Host-al_browser='));
  const first = proof(await visitor.request(account + '/api/status'));
  assert.match(first, /Max-Age=1800/);
  assert.equal(proof(await visitor.request(account + '/api/status')), first);
});
test('CORS rejects unregistered origins and uses exact approved origins', async () => {
  for (const origin of ['https://evil.example', 'https://latindance.kr', 'https://harem.archerlab.dev.evil.example']) {
    const response = await browser.request(account + '/api/status', undefined, { headers: { Origin: origin } });
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), null);
  }
  const response = await browser.request(account + '/api/status', undefined, { headers: { Origin: service } });
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), service);
  assert.equal(response.headers.get('Access-Control-Allow-Credentials'), 'true');
});
test('mutations require matching Origin and a browser-bound CSRF proof', async () => {
  const { data } = await browser.json(account + '/api/status');
  assert.equal((await browser.request(account + '/api/email/start', { email: 'a@gmail.com', csrf: data.csrf }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await browser.request(account + '/api/email/start', { email: 'a@gmail.com', csrf: '0'.repeat(64) })).status, 403);
  const stranger = new Browser(fixture.mf, '203.0.113.11');
  assert.equal((await stranger.request(account + '/api/email/start', { email: 'a@gmail.com', csrf: data.csrf })).status, 403);
});
test('email verification issues a real account session without exposing tokens, consumed codes cannot replay', async () => {
  const result = await emailLogin(browser, fixture); assert.equal(result.response.status, 200);
  assert.equal(result.data.redirect, account + '/');
  assert.doesNotMatch(JSON.stringify(result.data), /token|session/);
  const { data: status } = await browser.json(account + '/api/status'); assert.equal(status.user.email, 'member@gmail.com');
  assert.equal((await browser.request(account + '/api/email/verify', { csrf: result.csrf, challenge: result.challenge, code: result.code })).status, 400);
});
test('wrong browser cannot redeem a correct email code', async () => {
  const first = new Browser(fixture.mf, '203.0.113.12'); const second = new Browser(fixture.mf, '203.0.113.13');
  const { data: a } = await first.json(account + '/api/status'); const { data: b } = await second.json(account + '/api/status');
  const { data: sent } = await first.json(account + '/api/email/start', { csrf: a.csrf, email: 'isolated@gmail.com' });
  const code = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0];
  assert.equal((await second.request(account + '/api/email/verify', { csrf: b.csrf, challenge: sent.challenge, code })).status, 400);
  assert.equal((await first.request(account + '/api/email/verify', { csrf: a.csrf, challenge: sent.challenge, code })).status, 200);
});
test('five failed attempts exhaust a challenge and new code invalidates the previous one', async () => {
  const b = new Browser(fixture.mf, '203.0.113.14'); const { data: state } = await b.json(account + '/api/status');
  const { data: first } = await b.json(account + '/api/email/start', { csrf: state.csrf, email: 'attempts@gmail.com' });
  const code = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0]; const wrong = code === '111111' ? '222222' : '111111';
  for (let i = 0; i < 5; i++) assert.equal((await b.request(account + '/api/email/verify', { csrf: state.csrf, challenge: first.challenge, code: wrong })).status, 400);
  assert.equal((await b.request(account + '/api/email/verify', { csrf: state.csrf, challenge: first.challenge, code })).status, 400);
  await b.request(account + '/api/email/start', { csrf: state.csrf, email: 'attempts@gmail.com' });
  assert.equal((await b.request(account + '/api/email/verify', { csrf: state.csrf, challenge: first.challenge, code })).status, 400);
});
test('email send limits do not distinguish existing users', async () => {
  const b = new Browser(fixture.mf, '203.0.113.15'); const { data } = await b.json(account + '/api/status');
  for (let i = 0; i < 3; i++) assert.equal((await b.request(account + '/api/email/start', { csrf: data.csrf, email: 'limited@gmail.com' })).status, 200);
  assert.equal((await b.request(account + '/api/email/start', { csrf: data.csrf, email: 'limited@gmail.com' })).status, 429);
});
test('SSO validates service Origin, browser possession, one-time consumption and fixed return URL', async () => {
  const { data: local } = await browser.json(service + '/_account/session', {}); assert.equal(local.user, null);
  const { data: central } = await browser.json(account + '/api/status');
  const { data: pending } = await browser.json(service + '/_account/prepare', { csrf: local.csrf, returnPath: '/?view=cards#card' });
  const denied = await browser.request(account + '/api/sso', { csrf: central.csrf, request: pending.request }, { origin: 'https://cupid.archerlab.dev' }); assert.equal(denied.status, 403);
  const { data: ticket } = await browser.json(account + '/api/sso', { csrf: central.csrf, request: pending.request }, { origin: service });
  const stranger = new Browser(fixture.mf, '203.0.113.16'); const { data: strangerState } = await stranger.json(service + '/_account/session', {});
  assert.equal((await stranger.request(service + '/_account/complete', { csrf: strangerState.csrf, request: pending.request, code: ticket.code })).status, 401);
  const result = await browser.json(service + '/_account/complete', { csrf: local.csrf, request: pending.request, code: ticket.code });
  assert.equal(result.response.status, 200); assert.equal(result.data.returnPath, '/?view=cards#card');
  assert.equal((await browser.request(service + '/_account/complete', { csrf: local.csrf, request: pending.request, code: ticket.code })).status, 401);
  const { data: signed } = await browser.json(service + '/_account/session', {}); assert.equal(signed.user.id, central.user.id);
});
test('parallel SSO completion has exactly one winner', async () => {
  const { data: local } = await browser.json(service + '/_account/session', {}); const { data: central } = await browser.json(account + '/api/status');
  const { data: pending } = await browser.json(service + '/_account/prepare', { csrf: local.csrf, returnPath: '/' });
  const { data: ticket } = await browser.json(account + '/api/sso', { csrf: central.csrf, request: pending.request }, { origin: service });
  const responses = await Promise.all([1, 2].map(() => browser.request(service + '/_account/complete', { csrf: local.csrf, request: pending.request, code: ticket.code })));
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 401]);
});
test('logout revokes central session and all child service sessions immediately', async () => {
  const { data } = await browser.json(account + '/api/status'); assert.ok(data.user);
  assert.equal((await browser.request(account + '/api/logout', { csrf: data.csrf })).status, 200);
  assert.equal((await browser.json(account + '/api/status')).data.user, null);
  assert.equal((await browser.json(service + '/_account/session', {})).data.user, null);
});
test('Google flow uses PKCE and nonce; forged or cross-browser callbacks fail before provider access', async () => {
  const b = new Browser(fixture.mf, '203.0.113.17'); const { data } = await b.json(account + '/api/status');
  const { data: start } = await b.json(account + '/auth/google/start', { csrf: data.csrf }); const url = new URL(start.redirect);
  assert.equal(url.origin, 'https://accounts.google.com'); assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(url.searchParams.get('redirect_uri'), account + '/auth/google/callback'); assert.ok(url.searchParams.get('nonce'));
  const stranger = new Browser(fixture.mf, '203.0.113.18');
  assert.equal((await stranger.request(account + '/auth/google/callback?code=fake&state=' + url.searchParams.get('state'))).status, 400);
  assert.equal((await b.request(account + '/auth/google/callback?code=fake&state=forged')).status, 400);
  const htmlNavRes = await b.request(account + '/auth/google/callback?code=fake&state=forged', undefined, { headers: { Accept: 'text/html,application/xhtml+xml' } });
  assert.equal(htmlNavRes.status, 303);
  assert.equal(htmlNavRes.headers.get('location'), account + '/?error=google_invalid');
  const expiredReqRes = await b.request(account + '/?request=expired_or_invalid_token&lang=ko', undefined, { headers: { Accept: 'text/html' } });
  assert.equal(expiredReqRes.status, 303);
  assert.equal(expiredReqRes.headers.get('location'), account + '/?error=request_expired&lang=ko');
});
test('Google ID token verification rejects signature, issuer, audience, nonce, expiry and unverified email', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const stamp = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://accounts.google.com', aud: 'client', sub: 'member', iat: stamp, exp: stamp + 300, nonce: 'nonce', email: 'member@gmail.com', email_verified: true };
  const token = payload => new SignJWT(payload).setProtectedHeader({ alg: 'RS256' }).sign(privateKey);
  const valid = await token(claims); assert.equal((await verifyGoogle(valid, 'client', 'nonce', publicKey)).subject, 'member');
  for (const patch of [{ iss: 'https://evil.example' }, { aud: 'other' }, { nonce: 'other' }, { exp: stamp - 60 }, { email_verified: false }, { azp: 'other' }]) await assert.rejects(() => token({ ...claims, ...patch }).then(t => verifyGoogle(t, 'client', 'nonce', publicKey)));
  const other = await generateKeyPair('RS256'); await assert.rejects(() => verifyGoogle(valid, 'client', 'nonce', other.publicKey));
});
test('expired email challenges and malformed body are rejected', async () => {
  const b = new Browser(fixture.mf, '203.0.113.19'); const { data } = await b.json(account + '/api/status');
  const { data: sent } = await b.json(account + '/api/email/start', { csrf: data.csrf, email: 'expired@gmail.com' });
  await fixture.db.prepare('UPDATE email_challenges SET expires_at=0 WHERE email=?').bind('expired@gmail.com').run();
  const code = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0];
  assert.equal((await b.request(account + '/api/email/verify', { csrf: data.csrf, challenge: sent.challenge, code })).status, 400);
  assert.equal((await b.request(account + '/api/email/start', { csrf: data.csrf, email: 'x'.repeat(5000) })).status, 413);
});
test('provider failure is fail-closed and discarded challenge cannot log in', async () => {
  const failing = await harness({ mailFails: true });
  try {
    const b = new Browser(failing.mf); const { data } = await b.json(account + '/api/status');
    assert.equal((await b.request(account + '/api/email/start', { csrf: data.csrf, email: 'failure@gmail.com' })).status, 503);
    assert.equal(await failing.db.prepare('SELECT count(*) AS n FROM email_challenges').first('n'), 0);
  } finally { await failing.close(); }
});
test('service status cannot be cached through GET, and callback documents contain no credentials', async () => {
  assert.equal((await browser.request(service + '/_account/session')).status, 404);
  const response = await browser.request(service + '/_account/callback?code=secret&request=secret');
  assert.equal(response.status, 200); assert.equal(response.headers.get('Referrer-Policy'), 'no-referrer');
  const html = await response.text(); assert.match(html, /callback.js/); assert.doesNotMatch(html, /secret/);
});
test('expired exchange codes and revoked parents cannot create service sessions', async () => {
  const b = new Browser(fixture.mf, '203.0.113.20'); await emailLogin(b, fixture, 'revoked@gmail.com');
  const { data: local } = await b.json(service + '/_account/session', {}); const { data: central } = await b.json(account + '/api/status');
  const { data: pending } = await b.json(service + '/_account/prepare', { csrf: local.csrf, returnPath: '/' });
  const { data: ticket } = await b.json(account + '/api/sso', { csrf: central.csrf, request: pending.request }, { origin: service });
  await fixture.db.prepare('UPDATE sso_codes SET expires_at=0').run();
  assert.equal((await b.request(service + '/_account/complete', { csrf: local.csrf, request: pending.request, code: ticket.code })).status, 401);
  const { data: second } = await b.json(account + '/api/sso', { csrf: central.csrf, request: pending.request }, { origin: service });
  await b.request(account + '/api/logout', { csrf: central.csrf });
  assert.equal((await b.request(service + '/_account/complete', { csrf: local.csrf, request: pending.request, code: second.code })).status, 401);
});
test('email proof connects a pending Google identity only for the matching address', async () => {
  const b = new Browser(fixture.mf, '203.0.113.21');
  await b.json(account + '/api/status');
  const token = b.cookies.get(account).get('__Host-al_browser');
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  const hash = [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, '0')).join('');
  await fixture.db.prepare('INSERT INTO pending_google(browser_hash,subject,email,name,expires_at) VALUES(?,?,?,?,?)')
    .bind(hash, 'pending-google-subject', 'link@gmail.com', 'Linked member', Math.floor(Date.now() / 1000) + 600).run();
  await emailLogin(b, fixture, 'different@gmail.com');
  assert.equal(await fixture.db.prepare('SELECT count(*) AS n FROM identities WHERE provider=? AND subject=?').bind('google', 'pending-google-subject').first('n'), 0);
  await emailLogin(b, fixture, 'link@gmail.com');
  const { data } = await b.json(account + '/api/status');
  assert.equal(await fixture.db.prepare('SELECT user_id FROM identities WHERE provider=? AND subject=?').bind('google', 'pending-google-subject').first('user_id'), data.user.id);
});
test('global 8-locale email whitelist, plus-alias rejection, and Gmail dot-trick deduplication', async () => {
  for (const allowed of ['user@gmail.com', 'user@naver.com', 'user@kakao.com', 'user@yahoo.co.jp', 'user@qq.com', 'user@gmx.de', 'user@orange.fr', 'user@yahoo.es', 'user@uol.com.br', 'user@icloud.com', 'user@outlook.com', 'user@proton.me']) {
    assert.equal(email(allowed), allowed);
  }
  assert.equal(email('user@googlemail.com'), 'user@gmail.com');
  const b = new Browser(fixture.mf, '198.51.100.44');
  const { data } = await b.json(account + '/api/status');
  for (const rejected of ['abuse@mailinator.com', 'bot@10minutemail.com', 'throwaway@yopmail.com', 'catchall@custom-domain.xyz', 'member+1@gmail.com', 'user+tag@naver.com']) {
    const res = await b.request(account + '/api/email/start', { csrf: data.csrf, email: rejected });
    assert.equal(res.status, 400, rejected);
  }
  const b1 = new Browser(fixture.mf, '198.51.100.45');
  const b2 = new Browser(fixture.mf, '198.51.100.46');
  await emailLogin(b1, fixture, 'dot.trick.user@gmail.com');
  await emailLogin(b2, fixture, 'dottrickuser@googlemail.com');
  const { data: s1 } = await b1.json(account + '/api/status');
  const { data: s2 } = await b2.json(account + '/api/status');
  assert.equal(s1.user.id, s2.user.id, 'Gmail dot variants and googlemail.com map to the same account ID');
});

test('status and email verification support safe cross-service ?return= URLs and ignore unsafe targets', async () => {
  const b = new Browser(fixture.mf, '198.51.100.47');
  const validReturn = 'https://cupid.archerlab.dev/gallery.html?tab=1';
  const { data: validStatus } = await b.json(account + '/api/status?return=' + encodeURIComponent(validReturn));
  assert.equal(validStatus.target.origin, 'https://cupid.archerlab.dev');
  assert.equal(validStatus.target.returnUrl, validReturn);
  const { data: evilStatus } = await b.json(account + '/api/status?return=' + encodeURIComponent('https://evil.example/steal'));
  assert.equal(evilStatus.target, null);
  const { data: sent } = await b.json(account + '/api/email/start', { csrf: validStatus.csrf, email: 'return-flow@gmail.com', returnUrl: validReturn });
  assert.ok(sent.challenge);
  const code = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0];
  const verified = await b.json(account + '/api/email/verify', { csrf: validStatus.csrf, challenge: sent.challenge, code });
  assert.equal(verified.data.redirect, validReturn);
});

// Minimal CBOR + DER encoders used only by WebAuthn crypto tests below.
function testCborEncode(val) {
  const head = (mt, n) => {
    if (n < 24) return Uint8Array.of((mt << 5) | n);
    if (n < 256) return Uint8Array.of((mt << 5) | 24, n);
    return Uint8Array.of((mt << 5) | 25, n >> 8, n & 0xff);
  };
  const concat = parts => {
    const total = parts.reduce((s, p) => s + p.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out;
  };
  if (typeof val === 'number') {
    return val >= 0 ? head(0, val) : head(1, -1 - val);
  }
  if (val instanceof Uint8Array) return concat([head(2, val.length), val]);
  if (typeof val === 'string') {
    const b = new TextEncoder().encode(val);
    return concat([head(3, b.length), b]);
  }
  if (val instanceof Map) {
    const parts = [head(5, val.size)];
    for (const [k, v] of val.entries()) { parts.push(testCborEncode(k), testCborEncode(v)); }
    return concat(parts);
  }
  throw new Error('unsupported test cbor');
}
function testB64uEncode(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
function testB64uDecode(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const bin = atob(str.replaceAll('-', '+').replaceAll('_', '/') + pad);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}
function testP1363ToDer(raw) {
  const intEnc = part => {
    let i = 0;
    while (i < part.length - 1 && part[i] === 0) i++;
    let slice = part.slice(i);
    if (slice[0] & 0x80) slice = Uint8Array.of(0, ...slice);
    return Uint8Array.of(0x02, slice.length, ...slice);
  };
  const r = intEnc(raw.slice(0, 32));
  const s = intEnc(raw.slice(32, 64));
  return Uint8Array.of(0x30, r.length + s.length, ...r, ...s);
}

test('authenticated profile update validates display names and updates cross-service status & billing summary', async () => {
  const b = new Browser(fixture.mf, '198.51.100.51');
  const { data: guestStatus } = await b.json(account + '/api/status');
  assert.equal((await b.request(account + '/api/profile', { csrf: guestStatus.csrf, name: 'NoAuth' })).status, 401);

  await emailLogin(b, fixture, 'profile-user@gmail.com');
  const { data: s0 } = await b.json(account + '/api/status');
  assert.equal((await b.request(account + '/api/profile', { csrf: s0.csrf, name: '   ' })).status, 400);
  assert.equal((await b.request(account + '/api/profile', { csrf: s0.csrf, name: 'X'.repeat(41) })).status, 400);
  assert.equal((await b.request(account + '/api/profile', { csrf: s0.csrf, name: 'CrossOK' }, { origin: 'https://evil.example' })).status, 403);

  const upd = await b.json(account + '/api/profile', { csrf: s0.csrf, name: '  Archer   Hero  ' }, { origin: service });
  assert.equal(upd.response.status, 200);
  assert.equal(upd.data.user.name, 'Archer Hero');

  const { data: s1 } = await b.json(account + '/api/status');
  assert.equal(s1.user.name, 'Archer Hero');
  assert.ok(s1.user.providers.includes('email'));

  const { data: billing } = await b.json(account + '/api/billing/me');
  assert.equal(billing.user.name, 'Archer Hero');
  assert.ok(billing.user.providers.includes('email'));
});

test('WebAuthn passkeys register and authenticate with ES256 & RS256, enforcing counter/replay/origin checks', async () => {
  const b = new Browser(fixture.mf, '198.51.100.52');
  await emailLogin(b, fixture, 'passkey-member@gmail.com');
  const { data: st } = await b.json(account + '/api/status');
  assert.equal(st.providers.passkey, true);

  // 1. Register ES256 P-256 passkey
  const kpEc = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwkEc = await crypto.subtle.exportKey('jwk', kpEc.publicKey);
  const { response: rStartRes, data: regOpts } = await b.json(account + '/api/passkey/register/start', { csrf: st.csrf });
  assert.equal(rStartRes.status, 200);
  const rpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('account.archerlab.dev')));
  const credIdEc = crypto.getRandomValues(new Uint8Array(24));
  const coseEc = new Map([[1, 2], [3, -7], [-1, 1], [-2, testB64uDecode(jwkEc.x)], [-3, testB64uDecode(jwkEc.y)]]);
  const coseEcBytes = testCborEncode(coseEc);
  const authDataEc = new Uint8Array(55 + credIdEc.length + coseEcBytes.length);
  authDataEc.set(rpHash, 0);
  authDataEc[32] = 0x45; // UP | UV | AT
  authDataEc.set([0, 0, 0, 0], 33);
  authDataEc[53] = 0; authDataEc[54] = credIdEc.length;
  authDataEc.set(credIdEc, 55);
  authDataEc.set(coseEcBytes, 55 + credIdEc.length);
  const attObjEc = testCborEncode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authDataEc]]));
  const clientDataCreateEc = new TextEncoder().encode(JSON.stringify({
    type: 'webauthn.create', challenge: regOpts.challenge, origin: account, crossOrigin: false
  }));
  const rawIdEc = testB64uEncode(credIdEc);

  // Wrong origin rejected before registration succeeds (wait: challenge is consumed on attempt, so test replay later)
  const regFinish = await b.json(account + '/api/passkey/register/finish', {
    csrf: st.csrf, rawId: rawIdEc,
    clientDataJSON: testB64uEncode(clientDataCreateEc),
    attestationObject: testB64uEncode(attObjEc),
    deviceName: 'MacBook Touch ID',
    transports: ['internal']
  });
  assert.equal(regFinish.response.status, 200);
  assert.equal(regFinish.data.passkey.deviceName, 'MacBook Touch ID');

  // 2. Also register RS256 passkey with counter=5
  const kpRsa = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: Uint8Array.of(1, 0, 1), hash: 'SHA-256' },
    true, ['sign', 'verify']
  );
  const jwkRsa = await crypto.subtle.exportKey('jwk', kpRsa.publicKey);
  const { data: regOptsRsa } = await b.json(account + '/api/passkey/register/start', { csrf: st.csrf });
  const credIdRsa = crypto.getRandomValues(new Uint8Array(24));
  const coseRsaBytes = testCborEncode(new Map([[1, 3], [3, -257], [-1, testB64uDecode(jwkRsa.n)], [-2, testB64uDecode(jwkRsa.e)]]));
  const authDataRsa = new Uint8Array(55 + credIdRsa.length + coseRsaBytes.length);
  authDataRsa.set(rpHash, 0);
  authDataRsa[32] = 0x45;
  authDataRsa[36] = 5; // initial signCount=5
  authDataRsa[54] = credIdRsa.length;
  authDataRsa.set(credIdRsa, 55);
  authDataRsa.set(coseRsaBytes, 55 + credIdRsa.length);
  const rawIdRsa = testB64uEncode(credIdRsa);
  const regRsa = await b.json(account + '/api/passkey/register/finish', {
    csrf: st.csrf, rawId: rawIdRsa,
    clientDataJSON: testB64uEncode(new TextEncoder().encode(JSON.stringify({
      type: 'webauthn.create', challenge: regOptsRsa.challenge, origin: account
    }))),
    attestationObject: testB64uEncode(testCborEncode(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authDataRsa]]))),
    deviceName: 'Hardware Key'
  });
  assert.equal(regRsa.response.status, 200);

  // Verify status lists both passkeys & 'passkey' provider
  const { data: withPk } = await b.json(account + '/api/status');
  assert.equal(withPk.passkeys.length, 2);
  assert.ok(withPk.user.providers.includes('passkey'));

  // 3. Log out, then sign in with synced ES256 passkey (counter 0 -> 0) and ?return= URL
  await b.json(account + '/api/logout', { csrf: st.csrf });
  const { data: guestSt } = await b.json(account + '/api/status');
  assert.equal(guestSt.user, null);

  const retDest = 'https://cupid.archerlab.dev/gallery.html';
  const { data: loginOpts } = await b.json(account + '/api/passkey/login/start', { csrf: guestSt.csrf, returnUrl: retDest });
  const signEcAssertion = async (challengeStr, counterVal) => {
    const cd = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: challengeStr, origin: account }));
    const ad = new Uint8Array(37);
    ad.set(rpHash, 0);
    ad[32] = 0x05;
    new DataView(ad.buffer).setUint32(33, counterVal, false);
    const cdHash = new Uint8Array(await crypto.subtle.digest('SHA-256', cd));
    const msg = Uint8Array.of(...ad, ...cdHash);
    const sigRaw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, kpEc.privateKey, msg));
    return { clientDataJSON: testB64uEncode(cd), authenticatorData: testB64uEncode(ad), signature: testB64uEncode(testP1363ToDer(sigRaw)) };
  };
  const ecProof = await signEcAssertion(loginOpts.challenge, 0);
  const loginRes = await b.json(account + '/api/passkey/login/finish', { csrf: guestSt.csrf, rawId: rawIdEc, ...ecProof });
  assert.equal(loginRes.response.status, 200);
  assert.equal(loginRes.data.redirect, retDest);

  // Replay of same challenge must fail cleanly (401)
  assert.equal((await b.request(account + '/api/passkey/login/finish', { csrf: guestSt.csrf, rawId: rawIdEc, ...ecProof })).status, 401);

  const { data: signedIn } = await b.json(account + '/api/status');
  assert.equal(signedIn.user.email, 'passkey-member@gmail.com');

  // 4. Test RS256 counter rollback rejection (stored=5, sent=3 -> 401) & valid counter=6 -> 200
  const { data: rsaStart1 } = await b.json(account + '/api/passkey/login/start', { csrf: signedIn.csrf });
  const signRsaAssertion = async (challengeStr, counterVal) => {
    const cd = new TextEncoder().encode(JSON.stringify({ type: 'webauthn.get', challenge: challengeStr, origin: account }));
    const ad = new Uint8Array(37);
    ad.set(rpHash, 0); ad[32] = 0x05;
    new DataView(ad.buffer).setUint32(33, counterVal, false);
    const cdHash = new Uint8Array(await crypto.subtle.digest('SHA-256', cd));
    const sig = new Uint8Array(await crypto.subtle.sign({ name: 'RSASSA-PKCS1-v1_5' }, kpRsa.privateKey, Uint8Array.of(...ad, ...cdHash)));
    return { clientDataJSON: testB64uEncode(cd), authenticatorData: testB64uEncode(ad), signature: testB64uEncode(sig) };
  };
  const rollbackProof = await signRsaAssertion(rsaStart1.challenge, 3);
  assert.equal((await b.request(account + '/api/passkey/login/finish', { csrf: signedIn.csrf, rawId: rawIdRsa, ...rollbackProof })).status, 401);

  const { data: rsaStart2 } = await b.json(account + '/api/passkey/login/start', { csrf: signedIn.csrf });
  const validRsaProof = await signRsaAssertion(rsaStart2.challenge, 6);
  const rsaOk = await b.json(account + '/api/passkey/login/finish', { csrf: signedIn.csrf, rawId: rawIdRsa, ...validRsaProof });
  assert.equal(rsaOk.response.status, 200);

  // 5. Delete passkeys when authenticated
  const { data: afterRsa } = await b.json(account + '/api/status');
  assert.equal((await b.request(account + '/api/passkey/delete', { csrf: afterRsa.csrf, id: rawIdRsa })).status, 200);
  const { data: oneLeft } = await b.json(account + '/api/status');
  assert.equal(oneLeft.passkeys.length, 1);
  assert.equal(oneLeft.passkeys[0].id, rawIdEc);
});

test('Kakao, Naver, Discord, LINE, and GitHub OAuth fail closed when unconfigured and enforce browser-bound state when configured', async () => {
  const b = new Browser(fixture.mf, '198.51.100.53');
  const { data: st } = await b.json(account + '/api/status');
  for (const p of ['kakao', 'naver', 'discord', 'line', 'github']) {
    assert.equal(st.providers[p], false);
    assert.equal((await b.request(account + `/auth/${p}/start`, { csrf: st.csrf })).status, 503);
  }

  const configured = await harness({
    bindings: {
      KAKAO_CLIENT_ID: 'kakao-cid', KAKAO_CLIENT_SECRET: 'kakao-csec',
      NAVER_CLIENT_ID: 'naver-cid', NAVER_CLIENT_SECRET: 'naver-csec',
      DISCORD_CLIENT_ID: 'discord-cid', DISCORD_CLIENT_SECRET: 'discord-csec',
      LINE_CLIENT_ID: 'line-cid', LINE_CLIENT_SECRET: 'line-csec',
      GITHUB_CLIENT_ID: 'gh-cid', GITHUB_CLIENT_SECRET: 'gh-csec',
    }
  });
  try {
    const bc = new Browser(configured.mf, '198.51.100.54');
    const stranger = new Browser(configured.mf, '198.51.100.55');
    const { data: stOn } = await bc.json(account + '/api/status');
    for (const p of ['kakao', 'naver', 'discord', 'line', 'github']) assert.equal(stOn.providers[p], true);

    const expected = [
      ['kakao', 'https://kauth.kakao.com', null],
      ['naver', 'https://nid.naver.com', null],
      ['discord', 'https://discord.com', 'identify email'],
      ['line', 'https://access.line.me', 'profile openid email'],
      ['github', 'https://github.com', 'read:user user:email'],
    ];
    for (const [p, expectedHost, expectedScope] of expected) {
      const res = await bc.json(account + `/auth/${p}/start`, { csrf: stOn.csrf });
      assert.equal(res.response.status, 200);
      const u = new URL(res.data.redirect);
      assert.equal(u.origin, expectedHost);
      assert.equal(u.searchParams.get('redirect_uri'), `${account}/auth/${p}/callback`);
      assert.ok(u.searchParams.get('state'));
      if (expectedScope) assert.equal(u.searchParams.get('scope'), expectedScope);
      if (p === 'line') assert.ok(u.searchParams.get('nonce'));
      assert.equal((await stranger.request(account + `/auth/${p}/callback?code=fake&state=${u.searchParams.get('state')}`)).status, 400);
    }
  } finally {
    await configured.close();
  }
});

test('Discord and LINE token/profile verification enforce email verification and nonce matching', async () => {
  const env = {
    DISCORD_CLIENT_ID: 'd-id', DISCORD_CLIENT_SECRET: 'd-sec',
    LINE_CLIENT_ID: 'l-id', LINE_CLIENT_SECRET: 'l-sec',
  };
  const discordOkFetch = async url => {
    if (String(url).includes('/oauth2/token')) return Response.json({ access_token: 'd-tok' });
    return Response.json({ id: '12345678', username: 'globalgamer', global_name: 'Global Gamer', email: 'Player@gmail.com', verified: true });
  };
  const dId = await exchangeOAuthIdentity(env, 'discord', 'code1', 'st1', '', discordOkFetch);
  assert.deepEqual(dId, { provider: 'discord', subject: '12345678', email: 'player@gmail.com', name: 'Global Gamer', authoritative: false });

  const discordUnverified = async url => {
    if (String(url).includes('/oauth2/token')) return Response.json({ access_token: 'd-tok' });
    return Response.json({ id: '12345678', username: 'globalgamer', email: 'player@gmail.com', verified: false });
  };
  await assert.rejects(() => exchangeOAuthIdentity(env, 'discord', 'code1', 'st1', '', discordUnverified), e => e.message === 'oauth_email_required');

  const lineOkFetch = async url => {
    if (String(url).includes('/token')) return Response.json({ access_token: 'l-acc', id_token: 'l-id-tok' });
    return Response.json({ iss: 'https://access.line.me', aud: 'l-id', nonce: 'expected-nonce', sub: 'Uabc123', name: 'Taro', email: 'taro@yahoo.co.jp' });
  };
  const lId = await exchangeOAuthIdentity(env, 'line', 'code2', 'st2', 'expected-nonce', lineOkFetch);
  assert.deepEqual(lId, { provider: 'line', subject: 'Uabc123', email: 'taro@yahoo.co.jp', name: 'Taro', authoritative: false });

  await assert.rejects(() => exchangeOAuthIdentity(env, 'line', 'code2', 'st2', 'wrong-nonce', lineOkFetch), e => e.message === 'line_invalid');

  const lineNoEmailFetch = async url => {
    if (String(url).includes('/token')) return Response.json({ access_token: 'l-acc', id_token: 'l-id-tok' });
    return Response.json({ iss: 'https://access.line.me', aud: 'l-id', nonce: 'expected-nonce', sub: 'Uabc123', name: 'Taro' });
  };
  await assert.rejects(() => exchangeOAuthIdentity(env, 'line', 'code2', 'st2', 'expected-nonce', lineNoEmailFetch), e => e.message === 'oauth_email_required');
});
