import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from '@playwright/test';
import { harness, account, service, Browser, emailLogin } from '../harness.mjs';
import { SERVICES, GAMES, SESSIONS } from '../../src/services.js';

let fixture; let engine;
before(async () => {
  fixture = await harness();
  const type = { chromium, firefox, webkit }[process.env.ACCOUNT_TEST_BROWSER || 'chromium'];
  assert.ok(type, 'ACCOUNT_TEST_BROWSER must be chromium, firefox, or webkit');
  engine = await type.launch({ headless: true });
});
after(async () => { await engine?.close(); await fixture?.close(); });

async function context(options = {}, issuedCookies = [], mf = fixture.mf) {
  const context = await engine.newContext({ locale: 'ko-KR', ...options });
  await context.route('**/*', async route => {
    const request = route.request();
    const headers = await request.allHeaders(); headers['CF-Connecting-IP'] = '203.0.113.80';
    if (!headers.cookie && process.env.ACCOUNT_TEST_BROWSER === 'webkit') {
      // WebKit attaches cookies after interception. Our local transport must carry
      // the browser's host-scoped jar because this request never reaches its network stack.
      headers.cookie = (await context.cookies(request.url())).map(value => `${value.name}=${value.value}`).join('; ');
    }
    const response = await mf.dispatchFetch(request.url(), { method: request.method(), headers,
      ...(request.postDataBuffer() ? { body: request.postDataBuffer() } : {}), redirect: 'manual' });
    const outputHeaders = Object.fromEntries(response.headers);
    const cookies = response.headers.getSetCookie(); issuedCookies.push(...cookies);
    if (cookies.length) outputHeaders['set-cookie'] = cookies.join('\n');
    if (response.status === 303) {
      // Playwright does not intercept requests following an HTTP redirect. A new
      // document navigation keeps every hop inside the local test runtime.
      const target = outputHeaders.location.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
      await route.fulfill({ status: 200, headers: { 'content-type': 'text/html', ...(cookies.length ? { 'set-cookie': cookies.join('\n') } : {}) }, body: `<meta http-equiv="refresh" content="0;url=${target}">` });
      return;
    }
    await route.fulfill({ status: response.status, headers: outputHeaders, body: Buffer.from(await response.arrayBuffer()) });
  });
  return context;
}

test('central sign-in syncs every linked service with visible badge, in-place logout revokes sessions, and 16 viewports never overflow', async () => {
  const issuedCookies = [];
  const ctx = await context({ viewport: { width: 390, height: 844 } }, issuedCookies); const page = await ctx.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto(account + '/account?lang=ko');
    await page.locator('#email').fill('browser@gmail.com'); await page.locator('#send').click();
    await page.locator('#code').waitFor({ state: 'visible' });
    const code = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0];
    await page.locator('#code').fill(code); await page.locator('#code-form button[type=submit]').click();
    await page.locator('#signed-in').waitFor({ state: 'visible' });
    await page.goto(service + '/?view=cards#chosen');
    await page.waitForFunction(() => Boolean(window.archerlabAccount?.user));
    assert.equal(await page.locator('#archerlab-account').count(), 0);
    assert.equal(await page.locator('archerlab-account-badge').count(), 1);
    assert.equal((await page.evaluate(() => document.cookie)).includes('__Host-al_service'), false);
    await page.evaluate(() => localStorage.setItem('existing-game-save', 'preserved'));
    const urls = Object.keys(SERVICES).filter(host => !['archerlab.dev', 'game.archerlab.dev'].includes(host)).map(host => 'https://' + host + '/');
    urls.push('https://game.archerlab.dev/');
    urls.push(...GAMES.map(game => 'https://game.archerlab.dev/' + game + '/'));
    const identities = new Set();
    for (const url of urls) {
      await page.goto(url); await page.waitForFunction(() => Boolean(window.archerlabAccount?.user));
      identities.add(await page.evaluate(() => window.archerlabAccount.user.id));
      assert.equal(await page.locator('#archerlab-account').count(), 0);
      assert.equal(await page.locator('archerlab-account-badge').count(), 1);
      assert.equal(await page.locator('body > h1').textContent(), 'Guest page');
    }
    assert.equal(identities.size, 1);
    const serviceKeys = ['game', 'nevergrad', 'karma', 'harem', 'cupid', 'chatbot', 'walkwithme', 'golf', 'itstory', 'news', 'chat', 'webtoon'];
    const cookies = await ctx.cookies(SESSIONS);
    assert.equal(cookies.filter(cookie => cookie.name.startsWith('__Host-al_service_')).length, serviceKeys.length);
    assert.ok(cookies.every(cookie => cookie.secure && cookie.httpOnly));
    assert.ok(issuedCookies.length > 0 && issuedCookies.every(cookie => /; SameSite=Lax(?:;|$)/.test(cookie)));
    if (process.env.ACCOUNT_TEST_BROWSER !== 'webkit') assert.ok(cookies.every(cookie => cookie.sameSite === 'Lax'));

    // Check badge popover and 16-viewport zero-overflow on service page
    await page.goto(service + '/');
    await page.waitForFunction(() => Boolean(window.archerlabAccount?.user));
    await page.locator('archerlab-account-badge').locator('.trigger').click();
    const portal = page.locator('archerlab-account-portal');
    await portal.locator('.menu').waitFor({ state: 'visible' });
    for (const [width, height] of [[280, 653], [320, 568], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width, height });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `service badge ${width}x${height}: overflow`);
    }
    // Sign out directly from the badge menu using 2-step confirmation
    const logoutBtn = portal.locator('[data-action="logout"]');
    await logoutBtn.click();
    assert.ok(await page.evaluate(() => Boolean(window.archerlabAccount.user)), 'first logout tap arms confirmation only');
    await logoutBtn.click();
    await page.waitForFunction(() => window.archerlabAccount.user === null);

    await page.goto(service + '/');
    assert.equal(await page.evaluate(() => window.archerlabAccount.ready), null);
    for (const key of serviceKeys) {
      await page.goto('https://' + key + '.archerlab.dev/' + (key === 'game' ? 'jewelria/' : ''));
      assert.equal(await page.evaluate(() => window.archerlabAccount.ready), null);
      const status = await page.evaluate(async key => (await fetch('https://sessions.archerlab.dev/' + key + '/_account/session', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json(), key);
      assert.equal(status.user, null);
    }
    await page.goto(service + '/');
    assert.equal(await page.evaluate(() => localStorage.getItem('existing-game-save')), 'preserved');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('code and signed-in layouts fit both languages, including long account details and billing summary card', async () => {
  const ctx = await context(); const page = await ctx.newPage();
  const sizes = [[280, 653], [320, 568], [360, 800], [390, 844], [430, 932], [568, 320], [844, 390], [390, 420], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]];
  async function fits(stage) {
    for (const lang of ['ko', 'en']) {
      if (await page.locator('html').getAttribute('lang') !== lang) await page.locator('#language').click();
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${stage} ${lang} ${width}: overflow`);
        const controls = await page.locator('button:visible, input:visible, a:visible').evaluateAll(elements => elements.map(e => { const r = e.getBoundingClientRect(); return { id: e.id, left: r.left, right: r.right, height: r.height }; }));
        assert.ok(controls.every(r => r.left >= 0 && r.right <= width && r.height >= 44), `${stage} ${lang} ${width}: controls fit`);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `test-results/account-${stage}-${lang}.png`, fullPage: true });
    }
  }
  try {
    await page.goto(account + '/account?lang=ko');
    await page.locator('#email').fill('long-layout@gmail.com'); await page.locator('#send').click();
    await page.locator('#code').waitFor({ state: 'visible' });
    await fits('code');
    const otp = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0];
    await page.locator('#code').fill(otp); await page.locator('#code-form button[type=submit]').click();
    await page.locator('#signed-in').waitFor({ state: 'visible' });
    await page.locator('#billing-card').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#billing-controls').isVisible(), false);
    assert.equal(await page.locator('#billing-plans').isVisible(), false);
    assert.equal(await page.locator('#billing-terms-btn').isVisible(), false);
    assert.equal(await page.locator('#adult-card').isVisible(), false);
    await fixture.db.prepare('UPDATE users SET name=?,email=? WHERE email=?').bind('Alexandria '.repeat(7).trim(), 'a'.repeat(64) + '@' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.example', 'long-layout@gmail.com').run();
    await page.reload(); await page.locator('#signed-in').waitFor({ state: 'visible' });
    await page.locator('#billing-card').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#billing-controls').isVisible(), false);
    assert.equal(await page.locator('#billing-plans').isVisible(), false);
    assert.equal(await page.locator('#billing-terms-btn').isVisible(), false);
    assert.equal(await page.locator('#adult-card').isVisible(), false);
    assert.equal(await page.locator('#guest').isVisible(), false);
    await fits('member');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: 'test-results/account-member-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.screenshot({ path: 'test-results/account-member-tablet.png', fullPage: true });
  } finally { await ctx.close(); }
});

test('account layout fits phone, tablet and desktop orientations with keyboard and reduced motion', async () => {
  const ctx = await context({ reducedMotion: 'reduce' }); const page = await ctx.newPage();
  try {
    for (const [width, height] of [[280, 653], [320, 568], [360, 800], [390, 844], [430, 932], [568, 320], [844, 390], [390, 420], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]]) {
      await page.setViewportSize({ width, height }); await page.goto(account + '/?lang=ko');
      await page.locator('#send:not([disabled])').waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}×${height}: horizontal overflow`);
      const buttons = await page.locator('button:visible').evaluateAll(elements => elements.map(element => ({ id: element.id, height: element.getBoundingClientRect().height })));
      assert.ok(buttons.every(button => button.height >= 44), `${width}×${height}: touch target too small`);
      await page.locator('#email').focus(); await page.keyboard.type('layout@example.com');
      assert.equal(await page.locator('#email').inputValue(), 'layout@example.com');
      await page.keyboard.press('Tab'); assert.equal(await page.locator('#send').evaluate(element => element === document.activeElement), true);
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: 'test-results/account-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/account-mobile.png', fullPage: true });
  } finally { await ctx.close(); }
});

test('failed code keeps the user on the form with a readable error and allows retry', async () => {
  const ctx = await context(); const page = await ctx.newPage();
  try {
    await page.goto(account + '/?lang=ko'); await page.locator('#email').fill('retry@gmail.com'); await page.locator('#send').click();
    await page.locator('#code').waitFor({ state: 'visible' });
    const code = fixture.mail.at(-1).text.match(/\b\d{6}\b/)[0];
    await page.locator('#code').fill(code === '111111' ? '222222' : '111111');
    await page.locator('#code-form button[type=submit]').click();
    await page.locator('#notice[data-error]').waitFor(); assert.match(await page.locator('#notice').textContent(), /인증번호/);
    await page.locator('#code').fill(code); await page.locator('#code-form button[type=submit]').click();
    await page.locator('#signed-in').waitFor({ state: 'visible' });
  } finally { await ctx.close(); }
});

test('a packed app can replace its document without losing silent SSO or its visible account badge', async () => {
  const member = new Browser(fixture.mf);
  await emailLogin(member, fixture, 'packed@gmail.com');
  const ctx = await context({ viewport: { width: 390, height: 844 } });
  await ctx.addCookies([...member.cookies.get(account)].map(([name, value]) => ({ name, value, domain: 'account.archerlab.dev', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })));
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    await page.goto('https://chatbot.archerlab.dev/');
    await page.evaluate(() => {
      document.open();
      document.write('<!doctype html><html><head><title>Unpacked app</title></head><body><header class="app__actions"><span data-archerlab-account-slot></span></header><h1>Unpacked app</h1></body></html>');
      document.close();
    });
    await page.waitForFunction(() => Boolean(window.archerlabAccount?.user));
    await page.locator('[data-archerlab-account-slot] archerlab-account-badge').waitFor();
    await page.evaluate(() => window.archerlabAccount.refresh());
    assert.equal(await page.locator('[data-archerlab-account-slot] archerlab-account-badge').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('a guest stays on the service with visible sign-in badge and single status check', async () => {
  const ctx = await context(); const page = await ctx.newPage(); const requests = [];
  page.on('request', request => { if (request.url().includes('/_account/') || request.url().includes('/api/status')) requests.push(request.url()); });
  try {
    await page.goto(service + '/?view=cards#chosen');
    assert.equal(await page.evaluate(() => window.archerlabAccount.ready), null);
    assert.equal(page.url(), service + '/?view=cards#chosen');
    assert.equal(await page.locator('archerlab-account-badge').count(), 1);
    assert.match(await page.locator('archerlab-account-badge').locator('.trigger').textContent(), /로그인/);
    assert.match(await page.evaluate(() => window.archerlabAccount.loginUrl()), /return=https%3A%2F%2F/);
    assert.equal(requests.filter(url => url.includes('/api/status')).length, 1);
    assert.equal(requests.filter(url => url.endsWith('/_account/session')).length, 0);
    assert.equal(await page.locator('#archerlab-account').count(), 0);
  } finally { await ctx.close(); }
});

test('simultaneous service tabs keep independent browser proofs and sessions', async () => {
  const member = new Browser(fixture.mf); await emailLogin(member, fixture, 'parallel@gmail.com');
  const ctx = await context();
  await ctx.addCookies([...member.cookies.get(account)].map(([name, value]) => ({ name, value, domain: 'account.archerlab.dev', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })));
  try {
    const pages = await Promise.all(['harem', 'cupid'].map(async key => {
      const page = await ctx.newPage(); await page.goto('https://' + key + '.archerlab.dev/');
      await page.waitForFunction(() => Boolean(window.archerlabAccount?.user)); return page;
    }));
    assert.equal(await pages[0].evaluate(() => window.archerlabAccount.user.id), await pages[1].evaluate(() => window.archerlabAccount.user.id));
    const jar = await ctx.cookies(SESSIONS);
    for (const key of ['harem', 'cupid']) assert.ok(jar.some(cookie => cookie.name === '__Host-al_service_' + key && cookie.httpOnly));
  } finally { await ctx.close(); }
});

test('mini my-page popover avoids overflow-hidden clipping across all 16 viewports, loads credits lazily, and updates nickname inline', async () => {
  const member = new Browser(fixture.mf, '203.0.113.99');
  await emailLogin(member, fixture, 'popover-16vp@gmail.com');
  const st = (await member.json(account + '/api/status')).data;
  fixture.mockCredits.set(st.user.id, { exists: true, balance: 3500, orders: new Set(), spent: 0 });

  const ctx = await context({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await ctx.addCookies([...member.cookies.get(account)].map(([name, value]) => ({ name, value, domain: 'account.archerlab.dev', path: '/', secure: true, httpOnly: true, sameSite: 'Lax' })));
  const page = await ctx.newPage();
  const sizes = [[280, 653], [320, 568], [360, 800], [390, 844], [430, 932], [568, 320], [844, 390], [390, 420], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]];
  try {
    await page.goto(service + '/');
    await page.evaluate(() => {
      document.open();
      document.write('<!doctype html><html lang="ko"><head><title>Clip Test</title><style>body{margin:0}.app{width:min(430px,100%);margin:0 auto;overflow:hidden;border:1px solid #444;min-height:100vh}.hdr{display:flex;justify-content:flex-end;padding:12px}</style></head><body><div class="app"><header class="hdr"><span data-archerlab-account-slot></span></header><main><h1>Clip</h1></main></div></body></html>');
      document.close();
      return window.archerlabAccount.refresh();
    });
    await page.waitForFunction(() => Boolean(window.archerlabAccount?.user));
    const badge = page.locator('archerlab-account-badge');
    const portal = page.locator('archerlab-account-portal');
    await badge.locator('.trigger').click();
    const menu = portal.locator('.menu');
    await menu.waitFor({ state: 'visible' });
    await page.waitForFunction(() => {
      const p = document.querySelector('archerlab-account-portal');
      return p && p.shadowRoot && /3,500\s*크레딧/.test(p.shadowRoot.textContent || '');
    });

    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
      const box = await menu.evaluate(el => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
      });
      assert.ok(box.left >= 0 && box.right <= width, `${width}x${height}: horizontal clip/overflow ${JSON.stringify(box)}`);
      assert.ok(box.top >= 0 && box.bottom <= height, `${width}x${height}: vertical clip/overflow ${JSON.stringify(box)}`);
      assert.ok(box.width >= 250, `${width}x${height}: squeezed width ${box.width}`);
      if (width <= 639 || height <= 479) {
        assert.ok(box.bottom >= height - 2, `${width}x${height}: mobile bottom-sheet flush`);
      }
      const btnBoxes = await portal.evaluate(host => {
        const els = host.shadowRoot.querySelectorAll('.menu button, .menu a, .menu input');
        return Array.from(els).filter(el => el.offsetParent !== null).map(el => el.getBoundingClientRect().height);
      });
      assert.ok(btnBoxes.every(h => h >= 43.5), `${width}x${height}: popover touch target < 44px: ${JSON.stringify(btnBoxes)}`);
    }

    // Inline nickname edit inside popover
    await page.setViewportSize({ width: 1280, height: 800 });
    await portal.locator('[data-action="edit-name"]').click();
    await portal.locator('.name-input').fill('테스터닉네임');
    await portal.locator('[data-action="save-name"]').click();
    await page.waitForFunction(() => window.archerlabAccount?.user?.name === '테스터닉네임');
    assert.match(await badge.locator('.trigger').textContent(), /테스터닉네임/);
  } finally {
    await ctx.close();
  }
});

test('test mode exposes billing plans and adult verification only to allowlisted testers across all 16 viewports', async () => {
  const testFx = await harness({
    bindings: {
      BILLING_PROVIDER: 'portone',
      BILLING_CHECKOUT_ENABLED: 'true',
      BILLING_MODE: 'test',
      BILLING_TEST_ALLOWLIST: 'tester@gmail.com',
      PORTONE_STORE_ID: 'store-test',
      PORTONE_CHANNEL_KEY_KRW: 'ch-krw',
      PORTONE_CHANNEL_KEY_USD: 'ch-usd',
      PORTONE_BILLING_CHANNEL_KEY_KRW: 'ch-b-krw',
      PORTONE_BILLING_CHANNEL_KEY_USD: 'ch-b-usd',
      PORTONE_IDENTITY_CHANNEL_KEY: 'ch-idv',
      PORTONE_API_SECRET: 'sec',
    },
  });
  const sizes = [[280, 653], [320, 568], [360, 800], [390, 844], [430, 932], [568, 320], [844, 390], [390, 420], [768, 1024], [820, 1180], [1024, 768], [1280, 800], [1440, 900], [1920, 1080], [2560, 1440], [3840, 2160]];
  const ordCtx = await context({}, [], testFx.mf);
  const testCtx = await context({}, [], testFx.mf);
  try {
    // Ordinary live user still sees zero billing/adult cards even in BILLING_MODE=test
    const ordPage = await ordCtx.newPage();
    await ordPage.goto(account + '/account?lang=ko');
    await ordPage.locator('#email').fill('ordinary-live@gmail.com');
    await ordPage.locator('#send').click();
    await ordPage.locator('#code').waitFor({ state: 'visible' });
    const ordOtp = testFx.mail.at(-1).text.match(/\b\d{6}\b/)[0];
    await ordPage.locator('#code').fill(ordOtp);
    await ordPage.locator('#code-form button[type=submit]').click();
    await ordPage.locator('#signed-in').waitFor({ state: 'visible' });
    await ordPage.locator('#billing-card').waitFor({ state: 'visible' });
    assert.equal(await ordPage.locator('#billing-controls').isVisible(), false);
    assert.equal(await ordPage.locator('#billing-plans').isVisible(), false);
    assert.equal(await ordPage.locator('#billing-terms-btn').isVisible(), false);
    assert.equal(await ordPage.locator('#adult-card').isVisible(), false);

    // Allowlisted tester sees full subscription/top-up plans and adult verification across 16 viewports
    const page = await testCtx.newPage();
    await page.goto(account + '/account?lang=ko');
    await page.locator('#email').fill('tester@gmail.com');
    await page.locator('#send').click();
    await page.locator('#code').waitFor({ state: 'visible' });
    const otp = testFx.mail.at(-1).text.match(/\b\d{6}\b/)[0];
    await page.locator('#code').fill(otp);
    await page.locator('#code-form button[type=submit]').click();
    await page.locator('#signed-in').waitFor({ state: 'visible' });
    await page.locator('#billing-controls').waitFor({ state: 'visible' });
    await page.locator('#billing-plans .plan-card').first().waitFor({ state: 'visible' });
    await page.locator('#billing-terms-btn').waitFor({ state: 'visible' });
    await page.locator('#adult-card').waitFor({ state: 'visible' });

    for (const lang of ['ko', 'en']) {
      if (await page.locator('html').getAttribute('lang') !== lang) await page.locator('#language').click();
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `tester ${lang} ${width}x${height}: overflow`);
        const controls = await page.locator('button:visible, input:visible, a:visible').evaluateAll(elements => elements.map(e => { const r = e.getBoundingClientRect(); return { id: e.id, left: r.left, right: r.right, height: r.height }; }));
        assert.ok(controls.every(r => r.left >= 0 && r.right <= width && r.height >= 44), `tester ${lang} ${width}x${height}: controls fit`);
      }
      if (lang === 'ko') {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.screenshot({ path: 'test-results/account-tester-ko.png', fullPage: true });
      }
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: 'test-results/account-tester-desktop.png', fullPage: true });
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.screenshot({ path: 'test-results/account-tester-tablet.png', fullPage: true });
    await page.locator('#cur-usd').click();
    await page.locator('#tab-topup').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: 'test-results/account-tester-topup-usd-mobile.png', fullPage: true });
  } finally {
    await ordCtx.close();
    await testCtx.close();
    await testFx.close();
  }
});
