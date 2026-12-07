import { Miniflare } from 'miniflare';
import { build } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';

export const root = path.resolve(import.meta.dirname, '..');
export async function harness(options = {}) {
  const mail = []; const upstream = [];
  const mockCredits = options.credits || new Map();
  const compiled = await build({
    stdin: { contents: `import worker, { AccountService } from './src/worker.js'; export { AccountService }; export default {
      fetch(request, env) { return worker.fetch(request, { ...env, EMAIL: { async send(message) {
        const response = await env.TEST_MAIL.fetch('https://mail.test', {method:'POST',body:JSON.stringify(message)});
        if (!response.ok) throw new Error('mail failed'); return { messageId:'local' };
      } }, CREDITS: {
        async getWalletSummary(userId) {
          const response = await env.TEST_CREDITS.fetch('https://credits.test/summary', { method: 'POST', body: JSON.stringify({ userId }) });
          return response.json();
        },
        async grantPaidCredits(userId, orderId, amount, provider) {
          const response = await env.TEST_CREDITS.fetch('https://credits.test/grant', { method: 'POST', body: JSON.stringify({ userId, orderId, amount, provider }) });
          return response.json();
        },
        async grantSubscriptionCredits(userId, orderId, amount, periodEndMs, provider) {
          const response = await env.TEST_CREDITS.fetch('https://credits.test/grant-sub', { method: 'POST', body: JSON.stringify({ userId, orderId, amount, periodEndMs, provider }) });
          return response.json();
        },
        async revokePaidCredits(userId, orderId, amount, reason) {
          const response = await env.TEST_CREDITS.fetch('https://credits.test/revoke', { method: 'POST', body: JSON.stringify({ userId, orderId, amount, reason }) });
          return response.json();
        }
      } }); }, scheduled(controller, env) { return worker.scheduled(controller, env); }
    };`, resolveDir: root, sourcefile: 'test-entry.mjs' },
    bundle: true, format: 'esm', platform: 'browser', external: ['cloudflare:workers'], write: false
  });
  const mf = new Miniflare({
    modules: true, script: compiled.outputFiles[0].text, compatibilityDate: '2026-07-30', compatibilityFlags: ['nodejs_compat'],
    cf: {},
    d1Databases: { DB: 'account-test' },
    bindings: { SESSION_SECRET: 'test-only-secret-with-over-32-characters', EMAIL_ENABLED: 'true', EMAIL_FROM: 'login@archerlab.dev', GOOGLE_CLIENT_ID: 'google-test', GOOGLE_CLIENT_SECRET: 'test-only', BILLING_CHECKOUT_ENABLED: 'false', BILLING_PROVIDER: 'none', BILLING_MODE: 'off', BILLING_TERMS_VERSION: '2026-12-07', ADULT_GATE_ENFORCED: 'false', ...options.bindings },
    serviceBindings: {
      TEST_MAIL: async request => { mail.push(await request.json()); return new Response('', { status: options.mailFails ? 503 : 200 }); },
      TEST_CREDITS: async request => {
        const pathName = new URL(request.url).pathname;
        const body = await request.json();
        const uid = String(body.userId || '');
        const entry = mockCredits.get(uid) || { exists: false, balance: 0, subBalance: 0, subExpiresAt: null, orders: new Set(), subOrders: new Set(), spent: 0 };
        if (pathName === '/summary') {
          const total = entry.balance + (entry.subBalance || 0);
          return Response.json(entry.exists
            ? { exists: true, owner: 'al:' + uid, balance: total, permanentBalance: entry.balance, subscriptionBalance: entry.subBalance || 0, subscriptionExpiresAt: entry.subExpiresAt || null, currency: 'CREDITS' }
            : { exists: false, owner: 'al:' + uid, balance: 0, permanentBalance: 0, subscriptionBalance: 0, initialBonusAvailable: 1000, currency: 'CREDITS' });
        }
        if (pathName === '/grant') {
          if (!entry.exists) { entry.exists = true; entry.balance = 1000; }
          if (!entry.orders.has(body.orderId)) { entry.orders.add(body.orderId); entry.balance += Number(body.amount || 0); }
          mockCredits.set(uid, entry);
          return Response.json({ granted: true, eventKey: 'purchase:' + body.orderId, wallet: { balance: entry.balance + (entry.subBalance || 0) } });
        }
        if (pathName === '/grant-sub') {
          if (!entry.exists) { entry.exists = true; entry.balance = 1000; }
          if (!entry.subOrders) entry.subOrders = new Set();
          if (!entry.subOrders.has(body.orderId)) {
            entry.subOrders.add(body.orderId);
            entry.subBalance = Number(body.amount || 0);
            entry.subExpiresAt = Number(body.periodEndMs || 0);
          }
          mockCredits.set(uid, entry);
          return Response.json({ granted: true, eventKey: 'sub:' + body.orderId, wallet: { balance: entry.balance + (entry.subBalance || 0), subscriptionBalance: entry.subBalance } });
        }
        if (pathName === '/revoke') {
          const amt = Number(body.amount || 0);
          if (entry.balance < amt) return Response.json({ revoked: false, reason: 'ALREADY_SPENT', currentBalance: entry.balance });
          entry.balance -= amt;
          mockCredits.set(uid, entry);
          return Response.json({ revoked: true, eventKey: 'purchase_refund:' + body.orderId, wallet: { balance: entry.balance + (entry.subBalance || 0) } });
        }
        return new Response('Not found', { status: 404 });
      },
      ASSETS: async request => {
        const file = path.basename(new URL(request.url).pathname);
        try { return new Response(await fs.readFile(path.join(root, 'public', file)), { headers: { 'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.css') ? 'text/css; charset=utf-8' : 'application/javascript; charset=utf-8' } }); }
        catch { return new Response('missing', { status: 404 }); }
      }
    },
    outboundService: async request => {
      upstream.push({ url: request.url, cookie: request.headers.get('Cookie') });
      return new Response('<!doctype html><html><head><title>Guest</title></head><body><h1>Guest page</h1></body></html>', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60', ETag: 'original' } });
    }
  });
  const db = await mf.getD1Database('DB');
  for (const mig of ['migrations/0001_account.sql', 'migrations/0002_billing_foundation.sql', 'migrations/0003_passkeys_and_oauth.sql', 'migrations/0004_discord_line_oauth.sql', 'migrations/0005_subscriptions_and_identity.sql']) {
    const sql = await fs.readFile(path.join(root, mig), 'utf8');
    for (const statement of sql.split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  }
  return { mf, db, mail, upstream, mockCredits, close: () => mf.dispose() };
}

export class Browser {
  constructor(mf, ip = '203.0.113.7') { this.mf = mf; this.cookies = new Map(); this.ip = ip; }
  async request(url, body, extra = {}) {
    const origin = new URL(url).origin;
    const stored = this.cookies.get(origin) || new Map();
    const headers = { 'CF-Connecting-IP': this.ip, Cookie: [...stored].map(([key, value]) => `${key}=${value}`).join('; '), ...extra.headers };
    if (body !== undefined) { headers['Content-Type'] = 'application/json'; headers.Origin = extra.origin || origin; }
    const response = await this.mf.dispatchFetch(url, { redirect: 'manual', method: extra.method || (body !== undefined ? 'POST' : 'GET'), headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    for (const value of response.headers.getSetCookie()) {
      const part = value.split(';')[0]; const index = part.indexOf('='); const name = part.slice(0, index); const token = part.slice(index + 1);
      if (token) stored.set(name, token); else stored.delete(name);
    }
    this.cookies.set(origin, stored); return response;
  }
  async json(url, body, extra) {
    const response = await this.request(url, body, extra); return { response, data: await response.json() };
  }
}
export const account = 'https://account.archerlab.dev';
export const service = 'https://harem.archerlab.dev';
export async function emailLogin(browser, fixture, address = 'member@gmail.com') {
  const { data: status } = await browser.json(account + '/api/status');
  const { response: sent, data: challenge } = await browser.json(account + '/api/email/start', { csrf: status.csrf, email: address });
  if (sent.status !== 200) throw new Error(JSON.stringify(challenge));
  const code = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0];
  const result = await browser.json(account + '/api/email/verify', { csrf: status.csrf, challenge: challenge.challenge, code });
  return { ...result, csrf: status.csrf, challenge: challenge.challenge, code };
}
