import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import { harness, Browser, emailLogin, account } from '../harness.mjs';
import { SESSIONS } from '../../src/services.js';

const repo = path.resolve(import.meta.dirname, '../../..');
const hub = 'https://archerlab.dev';
let fixture; let engine; let visitor = 0;
before(async () => {
  fixture = await harness();
  engine = await ({ chromium, firefox, webkit }[process.env.ACCOUNT_TEST_BROWSER || 'chromium']).launch({ headless: true });
});
after(async () => { await engine?.close(); await fixture?.close(); });

// Service pages come from the harness upstream with the injected SDK; hub pages come from the repo.
// `respond` may return a Playwright fulfil object to replace one response.
async function open(url, { signedIn = true, language = 'ko' } = {}) {
  const id = ++visitor;
  const subnets = ['198.51.100', '203.0.113', '192.0.2'];
  const member = new Browser(fixture.mf, `${subnets[id % subnets.length]}.${id}`);
  if (signedIn) await emailLogin(member, fixture, `session-${id}@gmail.com`);
  const ctx = await engine.newContext({ locale: language === 'ko' ? 'ko-KR' : 'en-US', viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  if (signedIn) await ctx.addCookies([...member.cookies.get(account)].map(([name, value]) => ({ name, value, domain: 'account.archerlab.dev', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })));
  const state = { respond: null };
  await ctx.route('**/*', async route => {
    const request = route.request(); const target = new URL(request.url());
    const replaced = state.respond?.(target);
    if (replaced === 'abort') return route.abort();
    if (replaced) {
      const origin = await request.headerValue('origin');
      return route.fulfill({ ...replaced, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' } });
    }
    if (target.origin === hub) {
      const file = path.resolve(repo, '.' + (target.pathname === '/' ? '/index.html' : target.pathname));
      const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
      try { return await route.fulfill({ status: 200, contentType: types[path.extname(file)] || 'application/octet-stream', body: await fs.readFile(file) }); }
      catch { return route.fulfill({ status: 404, body: '' }); }
    }
    if (!target.hostname.endsWith('.archerlab.dev')) return route.abort();
    const headers = await request.allHeaders(); headers['CF-Connecting-IP'] = member.ip;
    if (!headers.cookie) headers.cookie = (await ctx.cookies(request.url())).map(c => `${c.name}=${c.value}`).join('; ');
    const response = await fixture.mf.dispatchFetch(request.url(), { method: request.method(), headers, ...(request.postDataBuffer() ? { body: request.postDataBuffer() } : {}), redirect: 'manual' });
    const output = Object.fromEntries(response.headers); const cookies = response.headers.getSetCookie();
    if (cookies.length) output['set-cookie'] = cookies.join('\n');
    return route.fulfill({ status: response.status, headers: output, body: Buffer.from(await response.arrayBuffer()) });
  });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    window.sessionEvents = [];
    window.addEventListener('archerlab:session', event => window.sessionEvents.push(event.detail && event.detail.id));
  });
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  if (url.startsWith(hub) || url.startsWith(account)) {
    if (signedIn) await page.locator('[data-account-state="member"]').waitFor();
  } else await page.evaluate(() => window.archerlabAccount.ready);
  return {
    ctx, page, state,
    trigger: page.locator('archerlab-account-badge .trigger'),
    menu: page.locator('archerlab-account-portal .menu'),
    // Same outcome as the 30-minute lifetime running out while the tab is idle.
    expireProof: () => ctx.clearCookies({ name: /^__Host-al_browser/ }),
    serverUser: async () => {
      const jar = await ctx.cookies(account);
      const response = await fixture.mf.dispatchFetch(account + '/api/status', { headers: { Cookie: jar.map(c => `${c.name}=${c.value}`).join('; ') } });
      return (await response.json()).user;
    },
  };
}
const tabReturn = page => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
const appendNode = page => page.evaluate(async () => {
  document.body.append(document.createElement('p'));
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))));
});

test('an expired browser proof is renewed for service tokens, the display name and sign-out', async () => {
  const s = await open('https://harem.archerlab.dev/');
  try {
    await s.expireProof();
    assert.ok(await s.page.evaluate(() => window.archerlabAccount.getSessionToken()));

    await s.expireProof();
    await s.trigger.click(); await s.menu.locator('[data-action="edit-name"]').click();
    await s.menu.locator('.name-input').fill('새이름'); await s.menu.locator('[data-action="save-name"]').click();
    await s.page.waitForFunction(() => window.archerlabAccount.user.name === '새이름');

    await s.expireProof();
    await s.page.evaluate(() => window.archerlabAccount.logout());
    assert.equal(await s.page.evaluate(() => window.archerlabAccount.user), null);
    assert.equal(await s.serverUser(), null);
    assert.match(await s.trigger.textContent(), /로그인/);
  } finally { await s.ctx.close(); }
});

test('an unconfirmed sign-out keeps the member state on services and the hub', async () => {
  const s = await open('https://harem.archerlab.dev/');
  try {
    s.state.respond = url => url.pathname === '/api/logout' ? { status: 503, body: '{"error":"temporarily_unavailable"}' } : null;
    await s.page.evaluate(() => window.archerlabAccount.logout());
    assert.ok(await s.page.evaluate(() => window.archerlabAccount.user));
    assert.ok(await s.serverUser());
    s.state.respond = null;
    await s.page.evaluate(() => window.archerlabAccount.logout());
    assert.equal(await s.serverUser(), null);
  } finally { await s.ctx.close(); }

  const h = await open(hub + '/');
  try {
    const link = h.page.locator('[data-account-link]'); const menu = h.page.locator('[data-archerlab-hub-popover] .menu');
    const signOut = async () => {
      await link.click(); await menu.locator('[data-action="logout"]').click(); await menu.locator('[data-action="logout"]').click();
    };
    h.state.respond = url => url.pathname === '/api/logout' ? { status: 503, body: '{"error":"temporarily_unavailable"}' } : null;
    const checked = h.page.waitForResponse(response => response.url() === account + '/api/status');
    await signOut(); await checked;
    assert.equal(await link.getAttribute('data-account-state'), 'member');
    h.state.respond = null; await h.expireProof();
    await signOut();
    await h.page.locator('[data-account-state="guest"]').waitFor();
    assert.equal(await h.serverUser(), null);
  } finally { await h.ctx.close(); }
});

test('a failed name save asks for a retry and keeps the typed name; only a rejected name mentions the length', async () => {
  const s = await open('https://harem.archerlab.dev/');
  try {
    await s.trigger.click(); await s.menu.locator('[data-action="edit-name"]').click();
    for (const [status, error, message] of [[503, 'temporarily_unavailable', /저장하지 못했어요/], [400, 'invalid_name', /1~40자/]]) {
      s.state.respond = url => url.pathname === '/api/profile' ? { status, body: JSON.stringify({ error }) } : null;
      await s.menu.locator('.name-input').fill('보관할 이름'); await s.menu.locator('[data-action="save-name"]').click();
      await s.menu.locator('.name-msg', { hasText: message }).waitFor();
      assert.equal(await s.menu.locator('.name-input').inputValue(), '보관할 이름');
    }
  } finally { await s.ctx.close(); }

  const h = await open(hub + '/');
  try {
    await h.page.locator('[data-account-link]').click();
    const menu = h.page.locator('[data-archerlab-hub-popover] .menu');
    await menu.locator('[data-action="edit-name"]').click();
    h.state.respond = url => url.pathname === '/api/profile' ? { status: 429, body: '{"error":"rate_limited"}' } : null;
    await menu.locator('.name-input').fill('보관할 이름'); await menu.locator('.name-save').click();
    await menu.locator('.name-msg', { hasText: '저장하지 못했어요' }).waitFor();
    assert.equal(await menu.locator('.name-input').inputValue(), '보관할 이름');
  } finally { await h.ctx.close(); }
});

test('hub late billing data leaves the name being typed alone', async () => {
  const h = await open(hub + '/');
  try {
    let release; const held = new Promise(resolve => { release = resolve; });
    await h.page.route(account + '/api/billing/me', async route => { await held; await route.fallback(); });
    await h.page.locator('[data-account-link]').click();
    const menu = h.page.locator('[data-archerlab-hub-popover] .menu');
    await menu.locator('[data-action="edit-name"]').click();
    const input = menu.locator('.name-input');
    await input.fill('작성중');
    const billing = h.page.waitForResponse(response => response.url().endsWith('/api/billing/me'));
    release(); await billing;
    await h.page.keyboard.type('이름');
    assert.equal(await input.inputValue(), '작성중이름');
    await menu.locator('[data-action="cancel-name"]').click();
    assert.doesNotMatch(await menu.textContent(), /불러오는 중/);
  } finally { await h.ctx.close(); }
});

test('the central account page retries once with a fresh CSRF token after proof expiry', async () => {
  const s = await open(account + '/');
  try {
    await s.expireProof();
    await s.page.locator('#edit-name-btn').click();
    await s.page.locator('#name-input').fill('중앙새이름');
    await s.page.locator('#name-form button[type="submit"]').click();
    await s.page.waitForFunction(() => document.getElementById('member-name').textContent === '중앙새이름');

    await s.expireProof();
    await s.page.locator('#logout').click();
    await s.page.locator('#sign-in').waitFor({ state: 'visible' });
    assert.equal(await s.serverUser(), null);
  } finally { await s.ctx.close(); }
});

test('page changes, late billing data and tab returns leave the name being typed alone', async () => {
  const s = await open('https://harem.archerlab.dev/');
  try {
    let release; const held = new Promise(resolve => { release = resolve; });
    await s.page.route(account + '/api/billing/me', async route => { await held; await route.fallback(); });
    await s.trigger.click(); await s.menu.locator('[data-action="edit-name"]').click();
    const input = s.menu.locator('.name-input');
    await input.fill('작성중'); await appendNode(s.page);
    const billing = s.page.waitForResponse(response => response.url().endsWith('/api/billing/me')); release(); await billing;
    await tabReturn(s.page); await s.page.evaluate(() => window.archerlabAccount.refresh());
    await s.page.keyboard.type('이름');
    assert.equal(await input.inputValue(), '작성중이름');
    await s.menu.locator('[data-action="cancel-name"]').click();
    assert.doesNotMatch(await s.menu.textContent(), /불러오는 중/);
  } finally { await s.ctx.close(); }
});

test('a tab return keeps keyboard focus on the same account menu item', async () => {
  const s = await open('https://harem.archerlab.dev/');
  try {
    const billing = s.page.waitForResponse(response => response.url().endsWith('/api/billing/me'));
    await s.trigger.click(); await billing;
    for (const selector of ['[data-action="edit-name"]', '[data-action="logout"]', '.menu-footer a:last-child']) {
      const item = s.menu.locator(selector);
      const label = await item.textContent();
      await item.focus();
      await item.evaluate(el => { el.dataset.before = '1'; });
      await tabReturn(s.page); await s.page.evaluate(() => window.archerlabAccount.refresh());
      assert.equal(await s.menu.locator('[data-before]').count(), 0);
      assert.equal(await s.page.evaluate(() => document.querySelector('archerlab-account-portal').shadowRoot.activeElement?.textContent), label);
    }
  } finally { await s.ctx.close(); }
});

test('the badge follows sign-in, sign-out and a language change without a layout change', async () => {
  const s = await open('https://harem.archerlab.dev/');
  try {
    assert.match(await s.trigger.getAttribute('aria-label'), /로그인됨/);
    await s.page.evaluate(() => { document.documentElement.lang = 'en'; }); await appendNode(s.page);
    assert.match(await s.trigger.getAttribute('aria-label'), /Signed in/);
    await s.page.evaluate(() => window.archerlabAccount.logout());
    assert.equal(await s.trigger.getAttribute('aria-label'), 'Sign in');
  } finally { await s.ctx.close(); }
});

test('a temporary failure on tab return keeps the member; a confirmed sign-out elsewhere does not', async () => {
  const s = await open('https://harem.archerlab.dev/');
  try {
    const failures = ['abort', { status: 503, body: '{}' }, { status: 429, body: '{}' }];
    for (const failure of failures) {
      s.state.respond = url => url.origin === account || url.origin === SESSIONS ? failure : null;
      await tabReturn(s.page); await s.page.evaluate(() => window.archerlabAccount.refresh());
      assert.ok(await s.page.evaluate(() => window.archerlabAccount.user));
    }
    assert.equal(await s.page.evaluate(() => window.sessionEvents.includes(null)), false);
    s.state.respond = null; await s.ctx.clearCookies({ name: '__Host-al_account' });
    await tabReturn(s.page); await s.page.evaluate(() => window.archerlabAccount.refresh());
    assert.equal(await s.page.evaluate(() => window.archerlabAccount.user), null);
  } finally { await s.ctx.close(); }
});

test('every service with a credits dialog offers it in the account menu', async () => {
  for (const [key, expected] of [['harem', 1], ['cupid', 1], ['chatbot', 1], ['karma', 1], ['golf', 1], ['itstory', 0]]) {
    const s = await open(`https://${key}.archerlab.dev/`);
    try {
      await s.page.evaluate(() => { window.HaremCredits = { open() { window.creditsOpened = true; } }; });
      await s.trigger.click(); await s.menu.waitFor();
      assert.equal(await s.menu.locator('[data-action="credits"]').count(), expected, key);
      if (expected) {
        await s.menu.locator('[data-action="credits"]').click();
        assert.equal(await s.page.evaluate(() => window.creditsOpened), true);
      }
    } finally { await s.ctx.close(); }
  }
});
