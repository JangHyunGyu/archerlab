import { WorkerEntrypoint } from 'cloudflare:workers';
import { ACCOUNT, SESSIONS, SERVICES, registered, linkedPage, returnPath, safeReturnUrl, serviceKeyForHost } from './services.js';
import { HttpError, random, digest, sign, verify, cookie, setCookie, jsonBody, string, displayName, email, canonicalEmailKey, ipSubnet, oneTimeCode, json, redirect, boundedText } from './security.js';
import { verifyGoogle } from './google.js';
import { RP_ID, RP_NAME, b64uDecode, b64uEncode, verifyRegistration, verifyAuthentication } from './webauthn.js';
import { oauthEnabled, buildOAuthAuthorizeUrl, exchangeOAuthIdentity } from './oauth.js';
import { issueServiceToken, verifyServiceToken as verifyIssuedServiceToken } from './tokens.js';
import { listCatalog, getUserEntitlements, hasEntitlement, getBillingSummary, createOrder, fulfillPaidOrder, recordWebhookEvent, BILLING_TERMS_VERSION } from './billing.js';
import { getPaymentAdapter } from './payment-adapter.js';

/**
 * @typedef {Omit<Env, 'EMAIL_ENABLED' | 'BILLING_CHECKOUT_ENABLED' | 'BILLING_PROVIDER' | 'BILLING_TERMS_VERSION' | 'CREDITS'> & {
 *   EMAIL_ENABLED: string,
 *   SESSION_SECRET?: string,
 *   GOOGLE_CLIENT_ID?: string,
 *   GOOGLE_CLIENT_SECRET?: string,
 *   KAKAO_CLIENT_ID?: string,
 *   KAKAO_CLIENT_SECRET?: string,
 *   NAVER_CLIENT_ID?: string,
 *   NAVER_CLIENT_SECRET?: string,
 *   GITHUB_CLIENT_ID?: string,
 *   GITHUB_CLIENT_SECRET?: string,
 *   DISCORD_CLIENT_ID?: string,
 *   DISCORD_CLIENT_SECRET?: string,
 *   LINE_CLIENT_ID?: string,
 *   LINE_CLIENT_SECRET?: string,
 *   BILLING_CHECKOUT_ENABLED?: string,
 *   BILLING_PROVIDER?: string,
 *   BILLING_TERMS_VERSION?: string,
 *   CREDITS?: {
 *     getWalletSummary: (userId: string) => Promise<Record<string, unknown>>,
 *     grantPaidCredits: (userId: string, orderId: string, amount: number, provider?: string) => Promise<Record<string, unknown>>,
 *     revokePaidCredits: (userId: string, orderId: string, amount?: number|null, reason?: string) => Promise<Record<string, unknown>>
 *   }
 * }} AuthEnv
 */
/** @typedef {{hash:string, user_id:string, email:string, name:string, origin:string, parent_hash:string|null, expires_at:number}} Session */
/** @typedef {{hash:string, browser_hash:string, origin:string, return_path:string, expires_at:number}} SsoRequest */
/** @typedef {{hash:string, browser_hash:string, nonce:string, verifier:string, sso_request:string|null, return_url?:string|null, provider?:string, expires_at:number}} OAuthFlow */
/** @typedef {{subject:string, email:string, name:string, provider?:string, sso_request:string|null, return_url?:string|null}} GooglePending */
const BROWSER = '__Host-al_browser';
const CENTRAL = '__Host-al_account';
const LOCAL = '__Host-al_service';
const LIFETIME = 7 * 86400;
const now = () => Math.floor(Date.now() / 1000);

export class AccountService extends WorkerEntrypoint {
  /** @param {string} token @param {string} [expectedService] */
  async verifyServiceToken(token, expectedService = '') {
    const secret = /** @type {AuthEnv} */ (/** @type {unknown} */ (this.env)).SESSION_SECRET || '';
    if (secret.length < 32) return { valid: false, reason: 'setup_required' };
    return verifyIssuedServiceToken(secret, this.env.DB.withSession('first-primary'), token, expectedService);
  }
  /** @param {string} userId @param {string} [serviceKey] */
  async getEntitlements(userId, serviceKey = '') {
    return getUserEntitlements(this.env.DB.withSession('first-primary'), userId, serviceKey, now());
  }
  /** @param {string} userId @param {string} serviceKey @param {string} featureKey */
  async hasEntitlement(userId, serviceKey, featureKey) {
    return hasEntitlement(this.env.DB.withSession('first-primary'), userId, serviceKey, featureKey, now());
  }
  /** @param {string} userId */
  async getUser(userId) {
    const row = await this.env.DB.withSession('first-primary')
      .prepare('SELECT id, email, name, created_at FROM users WHERE id = ?').bind(userId).first();
    return row ? { id: String(row.id), email: String(row.email), name: String(row.name), createdAt: Number(row.created_at) } : null;
  }
}

class Account {
  /** @param {Request} request @param {AuthEnv} env @param {string} [delivery] */
  constructor(request, env, delivery = '') {
    this.request = request; this.env = env; this.url = new URL(request.url);
    this.delivery = delivery;
    this.db = env.DB.withSession('first-primary');
    this.browser = cookie(request, BROWSER) || random();
    this.cookies = [];
    if (!cookie(request, BROWSER)) this.cookies.push(setCookie(BROWSER, this.browser, 1800));
  }
  get secret() {
    const value = this.env.SESSION_SECRET || '';
    if (value.length < 32) throw new HttpError(503, 'setup_required');
    return value;
  }
  async csrf() { return sign(this.secret, `csrf:${this.url.origin}:${this.browser}`); }
  /** @param {string} token */
  async sessionHash(token) {
    // Old frontend cookies cannot be replayed under names on the new session host.
    return (this.delivery === SESSIONS ? 'gateway:' : '') + await digest(token);
  }
  /** @param {boolean} [crossService] @param {number} [limit] */
  async body(crossService = false, limit = 4096) {
    const origin = this.request.headers.get('Origin');
    let source = null;
    try { if (origin) source = new URL(origin); } catch { throw new HttpError(403, 'origin_denied'); }
    if (source && source.origin !== origin) throw new HttpError(403, 'origin_denied');
    if (!source || (origin !== this.url.origin && !(crossService && registered(source)))) throw new HttpError(403, 'origin_denied');
    const body = await jsonBody(this.request, limit);
    if (!await verify(this.secret, `csrf:${this.url.origin}:${this.browser}`, string(body.csrf, 64))) throw new HttpError(403, 'csrf_denied');
    return body;
  }
  /** @param {string} key @param {number} maximum @param {number} duration */
  async limit(key, maximum, duration) {
    const stamp = now(); const bucket = Math.floor(stamp / duration);
    const hash = await sign(this.secret, `rate:${key}:${bucket}`);
    const row = await this.db.prepare('INSERT INTO rate_limits(key,count,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1 RETURNING count')
      .bind(hash, (bucket + 1) * duration).first();
    if (!row || Number(row.count) > maximum) throw new HttpError(429, 'rate_limited');
  }
  async ipLimit() {
    const ip = this.request.headers.get('CF-Connecting-IP') || 'unknown';
    await this.limit(`ip:${ip}`, 30, 600);
    const sub = ipSubnet(ip);
    if (sub) await this.limit(`sub:${sub}`, 120, 600);
  }
  async session() {
    const isAccount = this.url.origin === ACCOUNT;
    const token = cookie(this.request, isAccount ? CENTRAL : LOCAL);
    if (!token) return null;
    return this.db.prepare(`SELECT s.*,u.email,u.name FROM sessions s JOIN users u ON u.id=s.user_id
      LEFT JOIN sessions p ON p.hash=s.parent_hash WHERE s.hash=? AND s.origin=? AND s.expires_at>?
      AND ((s.parent_hash IS NULL AND s.origin=?) OR (p.hash IS NOT NULL AND p.origin=? AND p.expires_at>?))`)
      .bind(await this.sessionHash(token), this.url.origin, now(), ACCOUNT, ACCOUNT, now()).first();
  }
  /** @param {string} userId */
  async centralSession(userId) {
    const old = cookie(this.request, CENTRAL);
    if (old) await this.db.prepare('DELETE FROM sessions WHERE hash=? AND origin=?').bind(await digest(old), ACCOUNT).run();
    const token = random(); const hash = await digest(token);
    await this.db.prepare('INSERT INTO sessions(hash,user_id,origin,parent_hash,expires_at,created_at) VALUES(?,?,?,NULL,?,?)')
      .bind(hash, userId, ACCOUNT, now() + LIFETIME, now()).run();
    this.cookies.push(setCookie(CENTRAL, token, LIFETIME));
    return hash;
  }
  /** @param {string} token */
  async ssoRequest(token) {
    return this.db.prepare('SELECT * FROM sso_requests WHERE hash=? AND expires_at>?')
      .bind(await digest(token), now()).first();
  }
  /** @param {string} path */
  async prepare(path) {
    let clean;
    try { clean = returnPath(path, this.url.origin); } catch { throw new HttpError(400, 'invalid_return'); }
    await this.limit(`prepare:${this.browser}`, 20, 600);
    const token = random();
    await this.db.prepare('INSERT INTO sso_requests(hash,browser_hash,origin,return_path,expires_at) VALUES(?,?,?,?,?)')
      .bind(await digest(token), await digest(this.browser), this.url.origin, clean, now() + 600).run();
    return token;
  }
  /** @param {string} requestToken @param {string} parentHash */
  async ticket(requestToken, parentHash) {
    const sso = /** @type {SsoRequest|null} */ (await this.ssoRequest(requestToken));
    if (!sso || !registered(new URL(sso.origin))) throw new HttpError(400, 'request_expired');
    const code = random();
    await this.db.prepare('INSERT INTO sso_codes(hash,request_hash,parent_hash,expires_at) VALUES(?,?,?,?)')
      .bind(await digest(code), sso.hash, parentHash, now() + 60).run();
    const target = new URL('/_account/callback', sso.origin);
    target.searchParams.set('code', code); target.searchParams.set('request', requestToken);
    return { code, redirect: target.href };
  }
  /** @param {string} requestToken @param {string} code */
  async complete(requestToken, code) {
    const requestHash = await digest(requestToken); const codeHash = await digest(code);
    const parent = await this.db.prepare('SELECT parent_hash FROM sso_codes WHERE hash=? AND request_hash=? AND expires_at>?')
      .bind(codeHash, requestHash, now()).first();
    if (!parent) throw new HttpError(401, 'code_invalid');
    // Deleting the request consumes every code issued for it, atomically. A second tab cannot replay one.
    const sso = /** @type {SsoRequest|null} */ (await this.db.prepare(`DELETE FROM sso_requests WHERE hash=? AND browser_hash=? AND origin=? AND expires_at>?
      AND EXISTS(SELECT 1 FROM sso_codes c JOIN sessions p ON p.hash=c.parent_hash
      WHERE c.hash=? AND c.request_hash=sso_requests.hash AND c.expires_at>? AND p.expires_at>? AND p.origin=?) RETURNING *`)
      .bind(requestHash, await digest(this.browser), this.url.origin, now(), codeHash, now(), now(), ACCOUNT).first());
    if (!sso) throw new HttpError(401, 'code_invalid');
    const token = random();
    const result = await this.db.prepare(`INSERT INTO sessions(hash,user_id,origin,parent_hash,expires_at,created_at)
      SELECT ?,user_id,?,hash,expires_at,? FROM sessions WHERE hash=? AND origin=? AND expires_at>?`)
      .bind(await this.sessionHash(token), this.url.origin, now(), parent.parent_hash, ACCOUNT, now()).run();
    if (result.meta.changes !== 1) throw new HttpError(401, 'session_expired');
    this.cookies.push(setCookie(LOCAL, token, LIFETIME));
    return sso.return_path;
  }
  /** @param {string} address @param {string} name */
  async user(address, name) {
    const canonical = canonicalEmailKey(address);
    if (address.endsWith('@gmail.com')) {
      const existingGmail = await this.db.prepare("SELECT id FROM users WHERE email=? OR (email LIKE '%@gmail.com' AND replace(substr(email, 1, instr(email, '@') - 1), '.', '') || '@gmail.com' = ?) LIMIT 1")
        .bind(address, canonical).first();
      if (existingGmail) return String(existingGmail.id);
    }
    await this.db.prepare('INSERT OR IGNORE INTO users(id,email,name,created_at) VALUES(?,?,?,?)')
      .bind(crypto.randomUUID(), address, name.slice(0, 80), now()).run();
    const user = await this.db.prepare('SELECT id FROM users WHERE email=?').bind(address).first();
    if (!user) throw new HttpError(503, 'temporarily_unavailable');
    return String(user.id);
  }
  /** @param {string} userId @param {'email'|'google'|'kakao'|'naver'|'github'|'discord'|'line'} provider @param {string} subject */
  async identity(userId, provider, subject) {
    await this.db.prepare('INSERT OR IGNORE INTO identities(provider,subject,user_id) VALUES(?,?,?)').bind(provider, subject, userId).run();
    const row = await this.db.prepare('SELECT user_id FROM identities WHERE provider=? AND subject=?').bind(provider, subject).first();
    if (row?.user_id !== userId) throw new HttpError(409, 'identity_conflict');
  }
  /** @param {string} userId */
  async linkedMeta(userId) {
    const [idRows, pkRows] = await Promise.all([
      this.db.prepare('SELECT DISTINCT provider FROM identities WHERE user_id = ?').bind(userId).all(),
      this.db.prepare('SELECT credential_id, device_name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at DESC').bind(userId).all(),
    ]);
    const providers = (idRows?.results || []).map(r => String(r.provider));
    const passkeys = (pkRows?.results || []).map(r => ({
      id: String(r.credential_id),
      deviceName: String(r.device_name || ''),
      createdAt: Number(r.created_at),
      lastUsedAt: r.last_used_at === null ? null : Number(r.last_used_at),
    }));
    if (passkeys.length > 0 && !providers.includes('passkey')) providers.push('passkey');
    return { providers, passkeys };
  }
  /** @param {string} hash @param {string|null} requestToken @param {string|null} [returnUrl] */
  async finish(hash, requestToken, returnUrl = null) {
    if (requestToken) return (await this.ticket(requestToken, hash)).redirect;
    const verifiedReturn = safeReturnUrl(returnUrl);
    if (verifiedReturn) return verifiedReturn;
    return ACCOUNT + '/';
  }
  /** @param {string|null} [bodyReturn] */
  async status(bodyReturn = null) {
    const session = /** @type {Session|null} */ (await this.session());
    const pending = this.url.origin === ACCOUNT ? /** @type {GooglePending|null} */ (await this.db.prepare('SELECT email FROM pending_google WHERE browser_hash=? AND expires_at>?').bind(await digest(this.browser), now()).first()) : null;
    const requestToken = this.url.origin === ACCOUNT ? this.url.searchParams.get('request') : null;
    const target = requestToken ? /** @type {SsoRequest|null} */ (await this.ssoRequest(requestToken)) : null;
    if (requestToken && !target) throw new HttpError(400, 'request_expired');
    const cleanReturn = !target && this.url.origin === ACCOUNT ? safeReturnUrl(bodyReturn || this.url.searchParams.get('return')) : null;
    let targetInfo = null;
    if (target) {
      targetInfo = {
        name: SERVICES[/** @type {keyof typeof SERVICES} */ (new URL(target.origin).hostname)],
        origin: target.origin,
        returnUrl: target.origin + target.return_path,
      };
    } else if (cleanReturn) {
      const returnOrigin = new URL(cleanReturn);
      targetInfo = {
        name: SERVICES[/** @type {keyof typeof SERVICES} */ (returnOrigin.hostname)],
        origin: returnOrigin.origin,
        returnUrl: cleanReturn,
      };
    }
    const meta = session && this.url.origin === ACCOUNT ? await this.linkedMeta(session.user_id) : null;
    return json({
      user: session ? { id: session.user_id, name: session.name, email: session.email, ...(meta ? { providers: meta.providers } : {}) } : null,
      ...(meta ? { passkeys: meta.passkeys } : {}),
      csrf: await this.csrf(), pendingEmail: pending?.email || null,
      providers: {
        google: Boolean(this.env.GOOGLE_CLIENT_ID && this.env.GOOGLE_CLIENT_SECRET),
        kakao: oauthEnabled(this.env, 'kakao'),
        naver: oauthEnabled(this.env, 'naver'),
        github: oauthEnabled(this.env, 'github'),
        discord: oauthEnabled(this.env, 'discord'),
        line: oauthEnabled(this.env, 'line'),
        passkey: true,
        email: this.env.EMAIL_ENABLED === 'true',
      },
      target: targetInfo,
    });
  }
  async emailStart() {
    const body = await this.body(); await this.ipLimit();
    if (this.env.EMAIL_ENABLED !== 'true') throw new HttpError(503, 'email_unavailable');
    const address = email(body.email);
    await this.limit(`email:${canonicalEmailKey(address)}`, 3, 900);
    await this.limit(`email-browser:${this.browser}`, 5, 900);
    const sub = ipSubnet(this.request.headers.get('CF-Connecting-IP') || '');
    if (sub) await this.limit(`email-sub:${sub}`, 15, 900);
    const fp = this.request.headers.get('X-Device-Fp') || '';
    if (/^[a-f0-9]{16,64}$/i.test(fp)) await this.limit(`email-fp:${fp.toLowerCase()}`, 5, 900);
    await this.limit('email-global', 200, 3600);
    const requestToken = body.request ? string(body.request, 43) : null;
    if (requestToken && !await this.ssoRequest(requestToken)) throw new HttpError(400, 'request_expired');
    const cleanReturn = !requestToken && body.returnUrl ? safeReturnUrl(body.returnUrl) : null;
    const code = oneTimeCode(); const challenge = random(); const hash = await digest(challenge);
    const browserHash = await digest(this.browser);
    await this.db.batch([
      this.db.prepare('DELETE FROM email_challenges WHERE browser_hash=?').bind(browserHash),
      this.db.prepare('INSERT INTO email_challenges(hash,browser_hash,email,signature,expires_at,sso_request,return_url) VALUES(?,?,?,?,?,?,?)')
        .bind(hash, browserHash, address, await sign(this.secret, `otp:${hash}:${code}`), now() + 600, requestToken, cleanReturn)
    ]);
    try {
      const korean = body.lang === 'ko';
      await this.env.EMAIL.send({
        from: { email: this.env.EMAIL_FROM, name: 'ArcherLab' }, to: address,
        subject: korean ? 'ArcherLab 로그인 인증번호' : 'ArcherLab login code',
        text: `ArcherLab\n\n${code}\n\n${korean ? '인증번호는 10분 동안 유효해요. 다른 사람에게 알려주지 마세요. 로그인 요청을 하지 않았다면 이 메일은 무시하셔도 돼요.' : 'Your login code expires in 10 minutes. Do not share it. If you did not request this email, you can ignore it.'}`,
        html: `<div style="font-family:system-ui,sans-serif;max-width:440px;margin:40px auto;color:#202020"><p>ArcherLab</p><h1 style="letter-spacing:8px;font-size:36px">${code}</h1><p>${korean ? '인증번호는 10분 동안 유효해요. 다른 사람에게 알려주지 마세요.' : 'Your login code expires in 10 minutes. Do not share it.'}</p><p>${korean ? '로그인 요청을 하지 않았다면 이 메일은 무시하셔도 돼요.' : 'If you did not request this email, you can ignore it.'}</p></div>`
      });
    } catch {
      await this.db.prepare('DELETE FROM email_challenges WHERE hash=?').bind(hash).run();
      throw new HttpError(503, 'email_unavailable');
    }
    return json({ challenge, expiresIn: 600 });
  }
  async emailVerify() {
    const body = await this.body(); await this.ipLimit();
    if (this.env.EMAIL_ENABLED !== 'true') throw new HttpError(503, 'email_unavailable');
    const challengeHash = await digest(string(body.challenge, 43));
    const code = string(body.code, 6);
    if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'code_invalid');
    const browserHash = await digest(this.browser);
    const row = await this.db.prepare(`UPDATE email_challenges SET attempts=attempts+1
      WHERE hash=? AND browser_hash=? AND expires_at>? AND attempts<5 RETURNING *`)
      .bind(challengeHash, browserHash, now()).first();
    if (!row || !await verify(this.secret, `otp:${challengeHash}:${code}`, String(row.signature))) throw new HttpError(400, 'code_invalid');
    // Successful proof is also consumed atomically before a session can be created.
    const consumed = await this.db.prepare('DELETE FROM email_challenges WHERE hash=? AND browser_hash=? RETURNING *').bind(challengeHash, browserHash).first();
    if (!consumed) throw new HttpError(400, 'code_invalid');
    const address = String(consumed.email);
    const userId = await this.user(address, address.split('@')[0]);
    await this.identity(userId, 'email', address);
    const pending = /** @type {GooglePending|null} */ (await this.db.prepare('DELETE FROM pending_google WHERE browser_hash=? AND email=? AND expires_at>? RETURNING *')
      .bind(browserHash, address, now()).first());
    if (pending) {
      const pendingProvider = /** @type {'google'|'kakao'|'naver'|'github'|'discord'|'line'} */ (pending.provider || 'google');
      await this.identity(userId, pendingProvider, pending.subject);
    }
    const hash = await this.centralSession(userId);
    const reqToken = consumed.sso_request ? String(consumed.sso_request) : pending?.sso_request || null;
    const retUrl = consumed.return_url ? String(consumed.return_url) : pending?.return_url || null;
    return json({ redirect: await this.finish(hash, reqToken, retUrl) });
  }
  async googleStart() {
    const body = await this.body(); await this.ipLimit();
    if (!this.env.GOOGLE_CLIENT_ID || !this.env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, 'google_unavailable');
    const requestToken = body.request ? string(body.request, 43) : null;
    if (requestToken && !await this.ssoRequest(requestToken)) throw new HttpError(400, 'request_expired');
    const cleanReturn = !requestToken && body.returnUrl ? safeReturnUrl(body.returnUrl) : null;
    const state = random(); const verifier = random(); const nonce = random();
    await this.db.prepare('INSERT INTO oauth_flows(hash,browser_hash,nonce,verifier,sso_request,return_url,expires_at) VALUES(?,?,?,?,?,?,?)')
      .bind(await digest(state), await digest(this.browser), nonce, verifier, requestToken, cleanReturn, now() + 600).run();
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    const challengeBytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    const challenge = btoa(String.fromCharCode(...new Uint8Array(challengeBytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
    for (const [k, v] of Object.entries({ client_id: this.env.GOOGLE_CLIENT_ID, redirect_uri: ACCOUNT + '/auth/google/callback',
      response_type: 'code', scope: 'openid email profile', state, nonce, code_challenge: challenge,
      code_challenge_method: 'S256', prompt: 'select_account' })) url.searchParams.set(k, v);
    return json({ redirect: url.href });
  }
  async googleCallback() {
    const state = this.url.searchParams.get('state') || '';
    const flow = /** @type {OAuthFlow|null} */ (await this.db.prepare('DELETE FROM oauth_flows WHERE hash=? AND browser_hash=? AND expires_at>? RETURNING *')
      .bind(await digest(state), await digest(this.browser), now()).first());
    if (!flow) throw new HttpError(400, 'google_invalid');
    if (this.url.searchParams.has('error')) return redirect(ACCOUNT + '/?error=google_cancelled');
    if (!this.env.GOOGLE_CLIENT_ID || !this.env.GOOGLE_CLIENT_SECRET) throw new HttpError(503, 'google_unavailable');
    const code = this.url.searchParams.get('code');
    if (!code || code.length > 4096) throw new HttpError(400, 'google_invalid');
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: this.env.GOOGLE_CLIENT_ID, client_secret: this.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: ACCOUNT + '/auth/google/callback', grant_type: 'authorization_code', code_verifier: flow.verifier })
    });
    if (!response.ok) throw new HttpError(400, 'google_invalid');
    const tokens = JSON.parse(await boundedText(response, 32768));
    let identity;
    try { identity = await verifyGoogle(string(tokens.id_token, 16000), this.env.GOOGLE_CLIENT_ID, flow.nonce); }
    catch { throw new HttpError(400, 'google_invalid'); }
    const known = await this.db.prepare('SELECT user_id FROM identities WHERE provider=? AND subject=?').bind('google', identity.subject).first();
    let userId;
    if (known) userId = String(known.user_id);
    else {
      const existing = await this.db.prepare('SELECT id FROM users WHERE email=?').bind(identity.email).first();
      if (existing || !identity.authoritative) {
        // Email ownership is proved again before joining an existing account or trusting a third-party email.
        await this.db.prepare(`INSERT INTO pending_google(browser_hash,subject,email,name,provider,sso_request,return_url,expires_at) VALUES(?,?,?,?,'google',?,?,?)
          ON CONFLICT(browser_hash) DO UPDATE SET subject=excluded.subject,email=excluded.email,name=excluded.name,provider='google',sso_request=excluded.sso_request,return_url=excluded.return_url,expires_at=excluded.expires_at`)
          .bind(await digest(this.browser), identity.subject, identity.email, identity.name, flow.sso_request, flow.return_url || null, now() + 600).run();
        const target = new URL('/', ACCOUNT);
        if (flow.sso_request) target.searchParams.set('request', flow.sso_request);
        else if (flow.return_url) target.searchParams.set('return', flow.return_url);
        return redirect(target.href);
      }
      userId = await this.user(identity.email, identity.name);
      await this.identity(userId, 'google', identity.subject);
    }
    return redirect(await this.finish(await this.centralSession(userId), flow.sso_request, flow.return_url || null));
  }
  /** @param {'kakao'|'naver'|'github'|'discord'|'line'} provider */
  async oauthStart(provider) {
    const body = await this.body(); await this.ipLimit();
    const requestToken = body.request ? string(body.request, 43) : null;
    if (requestToken && !await this.ssoRequest(requestToken)) throw new HttpError(400, 'request_expired');
    const cleanReturn = !requestToken && body.returnUrl ? safeReturnUrl(body.returnUrl) : null;
    const state = random(); const verifier = random(); const nonce = random();
    const redirectUrl = buildOAuthAuthorizeUrl(this.env, provider, state, nonce);
    await this.db.prepare('INSERT INTO oauth_flows(hash,browser_hash,nonce,verifier,sso_request,return_url,provider,expires_at) VALUES(?,?,?,?,?,?,?,?)')
      .bind(await digest(state), await digest(this.browser), nonce, verifier, requestToken, cleanReturn, provider, now() + 600).run();
    return json({ redirect: redirectUrl });
  }
  /** @param {'kakao'|'naver'|'github'|'discord'|'line'} provider */
  async oauthCallback(provider) {
    const state = this.url.searchParams.get('state') || '';
    const flow = /** @type {OAuthFlow|null} */ (await this.db.prepare("DELETE FROM oauth_flows WHERE hash=? AND browser_hash=? AND COALESCE(provider,'google')=? AND expires_at>? RETURNING *")
      .bind(await digest(state), await digest(this.browser), provider, now()).first());
    if (!flow) throw new HttpError(400, `${provider}_invalid`);
    if (this.url.searchParams.has('error')) return redirect(`${ACCOUNT}/?error=${provider}_cancelled`);
    const code = this.url.searchParams.get('code');
    if (!code || code.length > 4096) throw new HttpError(400, `${provider}_invalid`);
    let identity;
    try {
      identity = await exchangeOAuthIdentity(this.env, provider, code, state, flow.nonce);
    } catch (err) {
      if (err instanceof HttpError && err.message === 'oauth_email_required') {
        const target = new URL('/', ACCOUNT);
        target.searchParams.set('error', 'oauth_email_required');
        if (flow.sso_request) target.searchParams.set('request', flow.sso_request);
        else if (flow.return_url) target.searchParams.set('return', flow.return_url);
        return redirect(target.href);
      }
      throw err;
    }
    const known = await this.db.prepare('SELECT user_id FROM identities WHERE provider=? AND subject=?').bind(provider, identity.subject).first();
    let userId;
    if (known) userId = String(known.user_id);
    else {
      const existing = await this.db.prepare('SELECT id FROM users WHERE email=?').bind(identity.email).first();
      if (existing || !identity.authoritative) {
        await this.db.prepare(`INSERT INTO pending_google(browser_hash,subject,email,name,provider,sso_request,return_url,expires_at) VALUES(?,?,?,?,?,?,?,?)
          ON CONFLICT(browser_hash) DO UPDATE SET subject=excluded.subject,email=excluded.email,name=excluded.name,provider=excluded.provider,sso_request=excluded.sso_request,return_url=excluded.return_url,expires_at=excluded.expires_at`)
          .bind(await digest(this.browser), identity.subject, identity.email, identity.name, provider, flow.sso_request, flow.return_url || null, now() + 600).run();
        const target = new URL('/', ACCOUNT);
        if (flow.sso_request) target.searchParams.set('request', flow.sso_request);
        else if (flow.return_url) target.searchParams.set('return', flow.return_url);
        return redirect(target.href);
      }
      userId = await this.user(identity.email, identity.name);
      await this.identity(userId, provider, identity.subject);
    }
    return redirect(await this.finish(await this.centralSession(userId), flow.sso_request, flow.return_url || null));
  }
  async updateProfile() {
    const body = await this.body(true);
    const session = /** @type {Session|null} */ (await this.session());
    if (!session) throw new HttpError(401, 'login_required');
    await this.limit(`profile:${session.user_id}`, 10, 600);
    const nextName = displayName(body.name);
    await this.db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(nextName, session.user_id).run();
    return json({ user: { id: session.user_id, name: nextName, email: session.email } });
  }
  async passkeyRegisterStart() {
    await this.body();
    const session = /** @type {Session|null} */ (await this.session());
    if (!session) throw new HttpError(401, 'login_required');
    await this.limit(`passkey-reg:${session.user_id}`, 15, 600);
    const existingRows = await this.db.prepare('SELECT credential_id FROM passkeys WHERE user_id = ?').bind(session.user_id).all();
    const existingIds = (existingRows?.results || []).map(r => String(r.credential_id));
    if (existingIds.length >= 10) throw new HttpError(400, 'passkey_limit');
    const challenge = random(32);
    await this.db.prepare('INSERT INTO webauthn_challenges(hash,browser_hash,user_id,kind,sso_request,return_url,expires_at) VALUES(?,?,?,?,NULL,NULL,?)')
      .bind(await digest(challenge), await digest(this.browser), session.user_id, 'register', now() + 300).run();
    return json({
      rp: { name: RP_NAME, id: RP_ID },
      user: { id: b64uEncode(new TextEncoder().encode(session.user_id)), name: session.email, displayName: session.name },
      challenge,
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      timeout: 60000,
      attestation: 'none',
      authenticatorSelection: { residentKey: 'preferred', userVerification: 'preferred' },
      excludeCredentials: existingIds.map(id => ({ id, type: 'public-key' })),
    });
  }
  async passkeyRegisterFinish() {
    const body = await this.body(false, 16384);
    const session = /** @type {Session|null} */ (await this.session());
    if (!session) throw new HttpError(401, 'login_required');
    const rawId = string(body.rawId, 1024);
    const clientDataJSON = string(body.clientDataJSON, 4096);
    const attestationObject = string(body.attestationObject, 12000);
    let clientChallenge = '';
    try {
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b64uDecode(clientDataJSON)));
      if (typeof parsed.challenge === 'string') clientChallenge = parsed.challenge;
    } catch { throw new HttpError(400, 'passkey_invalid'); }
    if (!clientChallenge) throw new HttpError(400, 'passkey_invalid');
    const ch = await this.db.prepare("DELETE FROM webauthn_challenges WHERE hash=? AND browser_hash=? AND user_id=? AND kind='register' AND expires_at>? RETURNING *")
      .bind(await digest(clientChallenge), await digest(this.browser), session.user_id, now()).first();
    if (!ch) throw new HttpError(400, 'passkey_invalid');
    const existingRows = await this.db.prepare('SELECT credential_id FROM passkeys WHERE user_id = ?').bind(session.user_id).all();
    if ((existingRows?.results || []).length >= 10) throw new HttpError(400, 'passkey_limit');
    const verified = await verifyRegistration({ expectedChallenge: clientChallenge, clientDataJSON, attestationObject, rawId });
    const dup = await this.db.prepare('SELECT user_id FROM passkeys WHERE credential_id = ?').bind(verified.credentialId).first();
    if (dup) throw new HttpError(409, 'passkey_exists');
    const rawDev = typeof body.deviceName === 'string' ? body.deviceName.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 40) : '';
    const transports = Array.isArray(body.transports)
      ? JSON.stringify(body.transports.filter(item => typeof item === 'string').slice(0, 6))
      : '[]';
    const stamp = now();
    await this.db.prepare(
      'INSERT INTO passkeys(credential_id,user_id,public_key_jwk,alg,counter,transports,device_name,created_at,last_used_at) VALUES(?,?,?,?,?,?,?,?,NULL)'
    ).bind(verified.credentialId, session.user_id, verified.publicKeyJwk, verified.alg, verified.counter, transports, rawDev, stamp).run();
    return json({ ok: true, passkey: { id: verified.credentialId, deviceName: rawDev, createdAt: stamp } });
  }
  async passkeyLoginStart() {
    const body = await this.body(); await this.ipLimit();
    const requestToken = body.request ? string(body.request, 43) : null;
    if (requestToken && !await this.ssoRequest(requestToken)) throw new HttpError(400, 'request_expired');
    const cleanReturn = !requestToken && body.returnUrl ? safeReturnUrl(body.returnUrl) : null;
    const challenge = random(32);
    await this.db.prepare("INSERT INTO webauthn_challenges(hash,browser_hash,user_id,kind,sso_request,return_url,expires_at) VALUES(?,?,NULL,'login',?,?,?)")
      .bind(await digest(challenge), await digest(this.browser), requestToken, cleanReturn, now() + 300).run();
    return json({ challenge, rpId: RP_ID, timeout: 60000, userVerification: 'preferred' });
  }
  async passkeyLoginFinish() {
    const body = await this.body(false, 16384); await this.ipLimit();
    const rawId = string(body.rawId, 1024);
    const clientDataJSON = string(body.clientDataJSON, 4096);
    const authenticatorData = string(body.authenticatorData, 2048);
    const signature = string(body.signature, 1024);
    let clientChallenge = '';
    try {
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b64uDecode(clientDataJSON)));
      if (typeof parsed.challenge === 'string') clientChallenge = parsed.challenge;
    } catch { throw new HttpError(401, 'passkey_invalid'); }
    if (!clientChallenge) throw new HttpError(401, 'passkey_invalid');
    const ch = await this.db.prepare("DELETE FROM webauthn_challenges WHERE hash=? AND browser_hash=? AND kind='login' AND expires_at>? RETURNING *")
      .bind(await digest(clientChallenge), await digest(this.browser), now()).first();
    if (!ch) throw new HttpError(401, 'passkey_invalid');
    const cred = await this.db.prepare('SELECT credential_id, user_id, public_key_jwk, alg, counter FROM passkeys WHERE credential_id = ?').bind(rawId).first();
    if (!cred) throw new HttpError(401, 'passkey_invalid');
    const verified = await verifyAuthentication({
      expectedChallenge: clientChallenge,
      clientDataJSON,
      authenticatorData,
      signature,
      storedPublicKeyJwk: String(cred.public_key_jwk),
      storedAlg: Number(cred.alg),
      storedCounter: Number(cred.counter),
    });
    await this.db.prepare('UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ?')
      .bind(verified.newCounter, now(), rawId).run();
    const hash = await this.centralSession(String(cred.user_id));
    const reqToken = ch.sso_request ? String(ch.sso_request) : null;
    const retUrl = ch.return_url ? String(ch.return_url) : null;
    return json({ redirect: await this.finish(hash, reqToken, retUrl) });
  }
  async passkeyDelete() {
    const body = await this.body();
    const session = /** @type {Session|null} */ (await this.session());
    if (!session) throw new HttpError(401, 'login_required');
    const id = string(body.id, 1024);
    await this.db.prepare('DELETE FROM passkeys WHERE credential_id = ? AND user_id = ?').bind(id, session.user_id).run();
    return json({ ok: true });
  }
  async serviceToken() {
    await this.body();
    const session = /** @type {Session|null} */ (await this.session());
    if (!session || !session.parent_hash) throw new HttpError(401, 'login_required');
    const serviceKey = serviceKeyForHost(this.url.hostname);
    if (!serviceKey) throw new HttpError(403, 'origin_denied');
    const entitlements = await getUserEntitlements(this.db, session.user_id, serviceKey, now());
    const issued = await issueServiceToken(this.secret, {
      user: { id: session.user_id, name: session.name },
      serviceKey,
      sessionHash: session.parent_hash,
      entitlements,
    });
    return json({
      ...issued,
      user: { id: session.user_id, name: session.name },
      service: serviceKey,
      entitlements: entitlements.map(item => ({
        serviceKey: item.service_key,
        featureKey: item.feature_key,
        expiresAt: item.expires_at,
      })),
    });
  }
  async dispatch() {
    const path = this.url.pathname; const central = this.url.origin === ACCOUNT;
    if (this.request.method === 'GET' && path === '/api/status' && central) return this.status();
    if (this.request.method === 'POST' && path === '/api/status' && central) {
      const origin = this.request.headers.get('Origin');
      let source;
      try { source = origin ? new URL(origin) : null; } catch { throw new HttpError(403, 'origin_denied'); }
      if (!source || source.origin !== origin || (origin !== ACCOUNT && !registered(source))) throw new HttpError(403, 'origin_denied');
      const body = await jsonBody(this.request);
      return this.status(typeof body.returnUrl === 'string' ? body.returnUrl : null);
    }
    if (this.request.method === 'POST' && path === '/_account/session' && !central) {
      // Existing app service workers sometimes cache every GET, even with no-store.
      if (this.request.headers.get('Origin') !== this.url.origin) throw new HttpError(403, 'origin_denied');
      await jsonBody(this.request); return this.status();
    }
    if (this.request.method === 'POST' && path === '/_account/token' && !central) return this.serviceToken();
    if (this.request.method === 'POST' && central && path === '/api/email/start') return this.emailStart();
    if (this.request.method === 'POST' && central && path === '/api/email/verify') return this.emailVerify();
    if (this.request.method === 'POST' && central && path === '/auth/google/start') return this.googleStart();
    if (this.request.method === 'GET' && central && path === '/auth/google/callback') return this.googleCallback();
    if (this.request.method === 'POST' && central && path === '/auth/kakao/start') return this.oauthStart('kakao');
    if (this.request.method === 'GET' && central && path === '/auth/kakao/callback') return this.oauthCallback('kakao');
    if (this.request.method === 'POST' && central && path === '/auth/naver/start') return this.oauthStart('naver');
    if (this.request.method === 'GET' && central && path === '/auth/naver/callback') return this.oauthCallback('naver');
    if (this.request.method === 'POST' && central && path === '/auth/github/start') return this.oauthStart('github');
    if (this.request.method === 'GET' && central && path === '/auth/github/callback') return this.oauthCallback('github');
    if (this.request.method === 'POST' && central && path === '/auth/discord/start') return this.oauthStart('discord');
    if (this.request.method === 'GET' && central && path === '/auth/discord/callback') return this.oauthCallback('discord');
    if (this.request.method === 'POST' && central && path === '/auth/line/start') return this.oauthStart('line');
    if (this.request.method === 'GET' && central && path === '/auth/line/callback') return this.oauthCallback('line');
    if (this.request.method === 'POST' && central && path === '/api/profile') return this.updateProfile();
    if (this.request.method === 'POST' && central && path === '/api/passkey/register/start') return this.passkeyRegisterStart();
    if (this.request.method === 'POST' && central && path === '/api/passkey/register/finish') return this.passkeyRegisterFinish();
    if (this.request.method === 'POST' && central && path === '/api/passkey/login/start') return this.passkeyLoginStart();
    if (this.request.method === 'POST' && central && path === '/api/passkey/login/finish') return this.passkeyLoginFinish();
    if (this.request.method === 'POST' && central && path === '/api/passkey/delete') return this.passkeyDelete();
    if (this.request.method === 'POST' && central && path === '/api/sso') {
      const body = await this.body(true); const session = /** @type {Session|null} */ (await this.session());
      if (!session) throw new HttpError(401, 'login_required');
      const token = string(body.request, 43); const row = await this.ssoRequest(token);
      if (!row || row.origin !== this.request.headers.get('Origin')) throw new HttpError(403, 'origin_denied');
      await this.limit(`ticket:${session.hash}`, 60, 600);
      return json(await this.ticket(token, session.hash));
    }
    if (this.request.method === 'POST' && central && path === '/api/logout') {
      await this.body(true); const session = /** @type {Session|null} */ (await this.session());
      if (session) await this.db.prepare('DELETE FROM sessions WHERE hash=? AND origin=?').bind(session.hash, ACCOUNT).run();
      this.cookies.push(setCookie(CENTRAL, '', 0)); return json({ ok: true });
    }
    if (this.request.method === 'GET' && central && path === '/api/billing/catalog') {
      const serviceKey = string(this.url.searchParams.get('service') || '', 32).trim();
      const items = await listCatalog(this.db, { serviceKey });
      return json({
        checkoutEnabled: this.env.BILLING_CHECKOUT_ENABLED === 'true',
        provider: String(this.env.BILLING_PROVIDER || 'none'),
        termsVersion: String(this.env.BILLING_TERMS_VERSION || BILLING_TERMS_VERSION),
        products: items,
      });
    }
    if (this.request.method === 'GET' && central && path === '/api/billing/me') {
      const session = /** @type {Session|null} */ (await this.session());
      if (!session) throw new HttpError(401, 'login_required');
      const [summary, meta] = await Promise.all([
        getBillingSummary(this.env, this.db, session.user_id, now()),
        this.linkedMeta(session.user_id),
      ]);
      return json({
        ...summary,
        user: { id: session.user_id, name: session.name, email: session.email, providers: meta.providers },
        passkeys: meta.passkeys,
      });
    }
    if (this.request.method === 'POST' && central && path === '/api/billing/orders') {
      const body = await this.body(); const session = /** @type {Session|null} */ (await this.session());
      if (!session) throw new HttpError(401, 'login_required');
      await this.limit(`order:${session.user_id}`, 20, 600);
      const ip = this.request.headers.get('CF-Connecting-IP') || '';
      const ipHash = ip ? await sign(this.secret, `billing-ip:${ip}`) : '';
      const result = await createOrder(this.env, this.db, {
        userId: session.user_id,
        sku: string(body.sku, 64),
        idempotencyKey: string(body.idempotencyKey, 128),
        termsAccepted: body.termsAccepted === true,
        termsVersion: string(body.termsVersion, 32),
        returnUrl: typeof body.returnUrl === 'string' ? body.returnUrl : null,
        ipHash,
      });
      return json(result);
    }
    if (this.request.method === 'POST' && central && path === '/api/billing/confirm') {
      const body = await this.body(); const session = /** @type {Session|null} */ (await this.session());
      if (!session) throw new HttpError(401, 'login_required');
      if (this.env.BILLING_CHECKOUT_ENABLED !== 'true') throw new HttpError(503, 'billing_provider_not_configured');
      const orderId = string(body.orderId, 80);
      const paymentKey = string(body.paymentKey, 200);
      const amount = Number(body.amount);
      if (!Number.isInteger(amount) || amount < 0) throw new HttpError(400, 'invalid_request');
      const existingOrder = await this.db.prepare('SELECT * FROM billing_orders WHERE order_id = ? AND user_id = ?').bind(orderId, session.user_id).first();
      if (!existingOrder) throw new HttpError(404, 'order_not_found');
      const adapter = getPaymentAdapter(this.env);
      const confirmed = await adapter.confirmPayment({ orderId, paymentKey, amount });
      return json(await fulfillPaidOrder(this.env, this.db, {
        orderId,
        provider: adapter.provider,
        providerPaymentKey: String(confirmed?.paymentKey || paymentKey),
        paidAmount: Number(confirmed?.amount ?? amount),
      }));
    }
    if (this.request.method === 'POST' && central && path.startsWith('/api/billing/webhook/')) {
      if (this.env.BILLING_CHECKOUT_ENABLED !== 'true') throw new HttpError(503, 'billing_provider_not_configured');
      const provider = path.slice('/api/billing/webhook/'.length);
      if (!/^[a-z0-9_-]{2,32}$/.test(provider)) throw new HttpError(404, 'not_found');
      const rawBody = await boundedText(this.request, 65536);
      const adapter = getPaymentAdapter(this.env);
      const event = await adapter.verifyWebhook({ headers: this.request.headers, rawBody, provider });
      const recorded = await recordWebhookEvent(this.db, {
        provider,
        eventId: String(event?.eventId || ''),
        orderId: event?.orderId ? String(event.orderId) : null,
        eventType: String(event?.eventType || 'unknown'),
        rawBody,
      });
      if (recorded.duplicate) return json({ ok: true, duplicate: true });
      if (event?.eventType === 'payment.paid' && event.orderId) {
        await fulfillPaidOrder(this.env, this.db, {
          orderId: String(event.orderId),
          provider,
          providerPaymentKey: String(event.paymentKey || ''),
          paidAmount: Number(event.amount),
        });
      }
      await this.db.prepare(`UPDATE payment_webhook_events SET status = 'processed', processed_at = ? WHERE provider = ? AND event_id = ?`)
        .bind(now(), provider, String(event?.eventId || '')).run();
      return json({ ok: true, duplicate: false });
    }
    if (this.request.method === 'POST' && !central && path === '/_account/prepare') {
      const body = await this.body(); return json({ request: await this.prepare(string(body.returnPath, 2048)) });
    }
    if (this.request.method === 'POST' && !central && path === '/_account/complete') {
      const body = await this.body(); return json({ returnPath: await this.complete(string(body.request, 43), string(body.code, 43)) });
    }
    if (this.request.method === 'GET' && !central && path === '/_account/login') {
      const token = await this.prepare(this.url.searchParams.get('return') || '/');
      const target = new URL('/', ACCOUNT); target.searchParams.set('request', token);
      target.searchParams.set('lang', this.url.searchParams.get('lang') === 'ko' ? 'ko' : 'en'); return redirect(target.href);
    }
    if (this.request.method === 'GET' && !central && path === '/_account/callback') {
      // A service worker can swallow a navigation's HTTP redirect. Complete in the
      // document, then navigate explicitly, so the browser URL and app scope agree.
      return asset(this.env, '/callback.html');
    }
    if (central && (path === '/' || path === '/account') && this.request.method === 'GET') {
      const token = this.url.searchParams.get('request');
      if (token) {
        if (!await this.ssoRequest(token)) throw new HttpError(400, 'request_expired');
        const session = /** @type {Session|null} */ (await this.session());
        if (session) return redirect((await this.ticket(token, session.hash)).redirect);
      }
      return asset(this.env, '/index.html');
    }
    throw new HttpError(404, 'not_found');
  }
}

/** @param {AuthEnv} env @param {string} path */
async function asset(env, path) {
  return env.ASSETS.fetch(new Request(ACCOUNT + path));
}
/** @param {Request} request @param {Response} response @param {string[]} [cookies] */
function privateResponse(request, response, cookies = []) {
  const result = new Response(response.body, response);
  const headers = result.headers;
  headers.set('Cache-Control', 'no-store'); headers.set('Pragma', 'no-cache');
  headers.set('Referrer-Policy', 'no-referrer'); headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'DENY'); headers.set('X-Robots-Tag', 'noindex, nofollow');
  headers.set('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  const origin = request.headers.get('Origin');
  if (new URL(request.url).origin === ACCOUNT && origin) {
    try {
      if (registered(new URL(origin))) {
        headers.set('Access-Control-Allow-Origin', origin); headers.set('Access-Control-Allow-Credentials', 'true');
        headers.set('Access-Control-Allow-Methods', 'GET, POST'); headers.set('Access-Control-Allow-Headers', 'Content-Type'); headers.set('Vary', 'Origin');
      }
    } catch { /* Invalid origins are denied without echoing the supplied header. */ }
  }
  for (const value of cookies) headers.append('Set-Cookie', value);
  return result;
}

/** @param {Request} request */
async function originResponse(request) {
  // Auth cookies belong to this gateway, never to a Pages function, upstream log, or app backend.
  const headers = new Headers(request.headers);
  const remaining = (headers.get('Cookie') || '').split(';').filter(part => !/^\s*__Host-al_/.test(part)).join(';');
  if (remaining) headers.set('Cookie', remaining); else headers.delete('Cookie');
  const upstream = await fetch(new Request(request, { headers }));
  if (new URL(request.url).hostname === 'archerlab.dev' || request.method !== 'GET' || upstream.status !== 200 || !linkedPage(new URL(request.url)) ||
      !upstream.headers.get('Content-Type')?.includes('text/html')) return upstream;
  const transformed = new HTMLRewriter().on('head', {
    element(element) { element.append('<script src="/_account/widget.js" defer data-archerlab-account></script>', { html: true }); }
  }).transform(upstream);
  const result = new Response(transformed.body, transformed);
  result.headers.delete('Content-Length'); result.headers.delete('ETag');
  return result;
}

/** @param {Request} request @param {AuthEnv} env @returns {Promise<Response>} */
async function serviceSession(request, env) {
  const url = new URL(request.url);
  const match = /^\/([a-z0-9-]+)\/(\_account\/(?:session|prepare|complete|token))$/.exec(url.pathname);
  if (!match || !['POST', 'OPTIONS'].includes(request.method)) return new Response('Not found', { status: 404 });
  const key = match[1]; const origin = `https://${key}.archerlab.dev`;
  if (!registered(new URL(origin)) || request.headers.get('Origin') !== origin) return new Response('Forbidden', { status: 403 });
  let response;
  if (request.method === 'OPTIONS') response = new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  else {
    const headers = new Headers(request.headers);
    // Each service has its own host-only cookie names on the session API. Concurrent
    // tabs cannot overwrite another service's browser proof or authenticated session.
    const scoped = [BROWSER, LOCAL].map(name => [name, cookie(request, `${name}_${key}`)]).filter(([, value]) => value);
    if (scoped.length) headers.set('Cookie', scoped.map(([name, value]) => `${name}=${value}`).join('; '));
    else headers.delete('Cookie');
    const target = new URL(`/${match[2]}`, origin);
    const virtual = new Request(new Request(target, request), { headers });
    // The established protocol still binds database sessions and CSRF to the
    // frontend's exact origin; only their delivery host changes.
    const result = await accountResponse(virtual, env, SESSIONS);
    response = new Response(result.body, result);
    const cookies = result.headers.getSetCookie(); response.headers.delete('Set-Cookie');
    for (const value of cookies) {
      response.headers.append('Set-Cookie', value.replace(/^(__Host-al_(?:browser|service))=/, `$1_${key}=`));
    }
  }
  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Access-Control-Allow-Credentials', 'true');
  response.headers.set('Access-Control-Allow-Methods', 'POST');
  response.headers.set('Access-Control-Allow-Headers', 'Content-Type');
  response.headers.set('Vary', 'Origin');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  return response;
}

/** @param {Request} request @param {AuthEnv} env @param {string} [delivery] @returns {Promise<Response>} */
async function accountResponse(request, env, delivery = '') {
  const account = new Account(request, env, delivery);
  try { return privateResponse(request, await account.dispatch(), account.cookies); }
  catch (error) {
    const status = error instanceof HttpError ? error.status : 503;
    const code = error instanceof HttpError ? error.message : 'temporarily_unavailable';
    const url = new URL(request.url);
    if (!(error instanceof HttpError)) console.error(JSON.stringify({ event: 'account_error', path: url.pathname, kind: error instanceof Error ? error.name : 'unknown' }));
    const accept = (request.headers.get('Accept') || '').toLowerCase();
    const isHtmlNav = url.origin === ACCOUNT && request.method === 'GET' && accept.includes('text/html') &&
      (url.pathname === '/' || url.pathname === '/account' || /^\/auth\/[a-z]+\/callback$/.test(url.pathname));
    if (isHtmlNav) {
      const target = new URL('/', ACCOUNT);
      target.searchParams.set('error', code);
      const langParam = url.searchParams.get('lang');
      if (langParam === 'ko' || langParam === 'en') target.searchParams.set('lang', langParam);
      if (code !== 'request_expired') {
        const retParam = url.searchParams.get('return');
        if (retParam) {
          try {
            const safeRet = safeReturnUrl(retParam);
            if (safeRet) target.searchParams.set('return', safeRet);
          } catch { /* ignore unsafe return parameter */ }
        }
      }
      return privateResponse(request, redirect(target.href), account.cookies);
    }
    const response = privateResponse(request, json({ error: code }, status), account.cookies);
    if (status === 429) response.headers.set('Retry-After', '600');
    return response;
  }
}

const worker = {
  /** @param {Request} request @param {AuthEnv} env @returns {Promise<Response>} */
  async fetch(request, env) {
    const url = new URL(request.url); const central = url.origin === ACCOUNT;
    if (url.protocol !== 'https:') {
      url.protocol = 'https:';
      if (url.origin === ACCOUNT || url.origin === SESSIONS || registered(url)) return redirect(url.href);
      return new Response('Not found', { status: 404 });
    }
    if (url.origin === SESSIONS) return serviceSession(request, env);
    if (!central && !registered(url)) return new Response('Not found', { status: 404 });
    if (!central && !url.pathname.startsWith('/_account/')) return originResponse(request);
    if (request.method === 'OPTIONS') return privateResponse(request, new Response(null, { status: 204 }));
    const staticPath = central ? url.pathname : url.pathname.slice('/_account'.length);
    if (request.method === 'GET' && ['/widget.js', '/widget.css', '/callback.js', '/account.js', '/account.css', '/privacy.html'].includes(staticPath)) {
      return privateResponse(request, await asset(env, staticPath));
    }
    return accountResponse(request, env);
  },
  /** @param {ScheduledController} controller @param {AuthEnv} env */
  async scheduled(controller, env) {
    const time = now();
    await env.DB.batch([
      ...['sso_codes', 'sso_requests', 'oauth_flows', 'pending_google', 'email_challenges', 'webauthn_challenges', 'sessions', 'rate_limits']
        .map(table => env.DB.prepare(`DELETE FROM ${table} WHERE expires_at<=?`).bind(time)),
      env.DB.prepare(`UPDATE billing_orders SET status='cancelled', updated_at=? WHERE status='created' AND expires_at<=?`).bind(time, time),
    ]);
  }
};
export default worker;
