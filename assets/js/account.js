(() => {
  'use strict';

  const ACCOUNT = 'https://account.archerlab.dev';
  const HINT_KEY = 'al_auth_hint_v1';

  function initials(name) {
    const graphemes = text => typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), part => part.segment)
      : Array.from(text);
    const words = String(name || 'A').trim().split(/\s+/u);
    const first = graphemes(words[0])[0] || 'A';
    const last = words.length > 1 ? graphemes(words[words.length - 1])[0] : '';
    const letters = /^\p{Script=Latin}\p{Mark}*$/u;
    const text = first + (letters.test(first) && letters.test(last) ? last : '');
    return graphemes(text.toLocaleUpperCase()).slice(0, 2).join('');
  }

  function createEl(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function writeHint(user) {
    try {
      if (user && user.name) sessionStorage.setItem(HINT_KEY, JSON.stringify({ n: String(user.name), t: Date.now() }));
      else sessionStorage.removeItem(HINT_KEY);
    } catch (_err) {}
  }

  function initialize() {
    const link = document.querySelector('[data-account-link]');
    if (!link) return;
    const label = link.querySelector('[data-account-label]');
    const avatar = link.querySelector('[data-account-avatar]');
    const korean = document.documentElement.lang.startsWith('ko');
    let checking = false;
    let currentUser = null;
    let centralCsrf = '';
    let billingState = null;
    let billingLoadedAt = 0;
    let billingPending = null;
    let menuOpen = false;
    let editingName = false;
    let savingName = false;
    let nameFeedback = '';
    let nameFeedbackError = false;
    let logoutConfirm = false;
    let logoutTimer = null;

    let portalHost = null;
    let portalRoot = null;
    let backdropEl = null;
    let menuEl = null;

    const copy = korean ? {
      signedIn: '로그인됨 · ArcherLab',
      edit: '이름 변경', save: '저장', cancel: '취소',
      nameSaved: '이름을 바꿨어요.', nameError: '1~40자로 입력해 주세요.',
      nameFailed: '저장하지 못했어요. 다시 시도해 주세요.',
      creditsLabel: '공용 크레딧', passesLabel: '이용권', subLabel: '월간 구독',
      creditsEmpty: '아직 없음 (+1,000 크레딧)', creditsFail: '확인 불가',
      noPasses: '보유 이용권 없음', loading: '불러오는 중...',
      account: '내 계정 · 이용권 · 패스키',
      accountBilling: '내 계정 · 구독 · 크레딧',
      signOut: '모든 서비스에서 로그아웃',
      signOutConfirm: '한 번 더 누르면 모든 서비스에서 로그아웃돼요',
      latestOrder: '최근 결제', terms: '유료·환불', privacy: '개인정보', close: '닫기',
      providers: { google: 'Google', email: '이메일', kakao: '카카오', naver: '네이버', discord: 'Discord', line: 'LINE', github: 'GitHub', passkey: '패스키' }
    } : {
      signedIn: 'Signed in · ArcherLab',
      edit: 'Edit', save: 'Save', cancel: 'Cancel',
      nameSaved: 'Display name updated.', nameError: 'Enter 1 to 40 characters.',
      nameFailed: 'Could not save. Please try again.',
      creditsLabel: 'Shared credits', passesLabel: 'Service passes', subLabel: 'Monthly plan',
      creditsEmpty: 'Not created (+1,000 Credits)', creditsFail: 'Unavailable',
      noPasses: 'No active passes', loading: 'Loading...',
      account: 'Account · Passes · Passkeys',
      accountBilling: 'Account · Plans · Credits',
      signOut: 'Sign out everywhere',
      signOutConfirm: 'Tap again to confirm sign-out everywhere',
      latestOrder: 'Latest order', terms: 'Paid & refunds', privacy: 'Privacy', close: 'Close',
      providers: { google: 'Google', email: 'Email', kakao: 'Kakao', naver: 'Naver', discord: 'Discord', line: 'LINE', github: 'GitHub', passkey: 'Passkey' }
    };

    const POPOVER_CSS = `
      *{box-sizing:border-box}
      [hidden]{display:none!important}
      :host{position:fixed;inset:0;z-index:2147483000;pointer-events:none;font-family:Manrope,"Pretendard Variable",Pretendard,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;line-height:1.35}
      .backdrop{position:fixed;inset:0;pointer-events:auto;background:transparent}
      .menu{position:fixed;pointer-events:auto;width:320px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px);overflow-y:auto;padding:14px;border-radius:16px;border:1px solid rgba(208,160,91,0.42);background:rgba(14,17,24,0.98);color:#f3f0e8;box-shadow:0 18px 48px rgba(0,0,0,0.58);font-size:12px}
      .menu a:focus-visible,.menu button:focus-visible,.menu input:focus-visible{outline:2px solid #d0a05b;outline-offset:2px}
      .sheet-grab{display:none;width:36px;height:4px;border-radius:999px;background:rgba(255,255,255,0.16);margin:0 auto 10px}
      .status-row{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 10px}
      .status-pill{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:650;color:#34d399}
      .dot{width:7px;height:7px;border-radius:50%;background:#34d399;box-shadow:0 0 6px #34d399;flex:none}
      .close-btn{display:inline-flex;align-items:center;justify-content:center;min-width:44px;min-height:44px;margin:-8px -8px -8px 0;padding:0;border:0;border-radius:10px;background:transparent;color:#aaa599;font-size:16px;cursor:pointer}
      .close-btn:hover{color:#f3f0e8;background:rgba(255,255,255,0.06)}
      .profile-card{display:flex;align-items:flex-start;gap:10px;padding:10px;border:1px solid rgba(255,255,255,0.1);border-radius:12px;background:rgba(255,255,255,0.04);margin-bottom:10px}
      .profile-avatar{display:grid;place-items:center;width:36px;height:36px;border-radius:50%;background:rgba(208,160,91,0.18);border:1px solid rgba(208,160,91,0.48);color:#f1d79e;font-size:14px;font-weight:700;flex:none}
      .profile-info{min-width:0;flex:1}
      .profile-name-row{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
      .member-name{margin:0;font-size:14px;font-weight:700;color:#f3f0e8;overflow-wrap:anywhere;min-width:0}
      .edit-btn{min-height:44px;padding:6px 10px;border:1px solid rgba(255,255,255,0.14);border-radius:8px;background:transparent;color:#c4bfb3;font-size:11px;font-weight:600;cursor:pointer}
      .edit-btn:hover{color:#d0a05b;border-color:#d0a05b}
      .member-email{margin:2px 0 0;font-size:11px;color:#aaa599;overflow-wrap:anywhere}
      .provider-row{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}
      .provider-chip{display:inline-flex;align-items:center;padding:2px 7px;border-radius:999px;border:1px solid rgba(255,255,255,0.1);background:rgba(255,255,255,0.04);color:#c4bfb3;font-size:10px;font-weight:600}
      .name-form{display:flex;flex-direction:column;gap:8px;margin-top:8px}
      .name-input{width:100%;min-width:0;min-height:44px;padding:8px 10px;border:1px solid rgba(208,160,91,0.45);border-radius:8px;background:#080a0f;color:#f3f0e8;font:inherit;font-size:13px}
      .name-btns{display:flex;gap:6px}
      .name-save,.name-cancel{flex:1;min-height:44px;padding:8px 10px;border-radius:8px;font:inherit;font-size:12px;font-weight:650;cursor:pointer}
      .name-save{border:1px solid #d0a05b;background:#d0a05b;color:#16120b}
      .name-cancel{border:1px solid rgba(255,255,255,0.14);background:transparent;color:#aaa599}
      .name-msg{margin:4px 0 0;font-size:11px;color:#34d399}
      .name-msg[data-error="1"]{color:#fca5a5}
      .summary-card{padding:10px;border:1px solid rgba(255,255,255,0.1);border-radius:12px;background:rgba(255,255,255,0.04);margin-bottom:10px;display:flex;flex-direction:column;gap:6px}
      .summary-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
      .summary-label{font-size:11px;color:#aaa599}
      .summary-value{font-size:12px;font-weight:700;color:#f3f0e8;text-align:right;overflow-wrap:anywhere}
      .summary-order{border-top:1px solid rgba(255,255,255,0.1);padding-top:6px;display:flex;justify-content:space-between;gap:8px;font-size:11px;color:#aaa599;flex-wrap:wrap}
      .menu-actions{display:flex;flex-direction:column;gap:4px}
      .menu-btn,.menu-link{display:flex;align-items:center;justify-content:space-between;width:100%;min-height:44px;padding:8px 10px;border:1px solid transparent;border-radius:10px;background:transparent;font:inherit;font-size:12px;font-weight:600;text-align:left;text-decoration:none;cursor:pointer}
      .menu-link{color:#d0a05b}
      .menu-btn{color:#f3f0e8}
      .menu-btn:hover,.menu-link:hover{background:rgba(255,255,255,0.06);border-color:rgba(255,255,255,0.12)}
      .menu-btn--logout[data-armed="1"]{background:rgba(239,68,68,0.14);border-color:#fca5a5;color:#fca5a5}
      .menu-footer{display:flex;flex-wrap:wrap;gap:4px 12px;border-top:1px solid rgba(255,255,255,0.1);margin-top:8px;padding-top:6px}
      .menu-footer a{display:inline-flex;align-items:center;min-height:44px;font-size:11px;color:#aaa599;text-decoration:none}
      .menu-footer a:hover{color:#d0a05b}
      @media (max-width:639px),(max-height:479px){
        .backdrop{background:rgba(0,0,0,0.55);backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px)}
        .menu{left:0!important;right:0!important;bottom:0!important;top:auto!important;width:100%!important;max-width:540px!important;margin:0 auto;border-radius:18px 18px 0 0;border-bottom:0;max-height:calc(100dvh - 16px);padding:10px 16px max(16px,env(safe-area-inset-bottom))}
        .sheet-grab{display:block}
      }
    `;

    function formatCredits(amount) {
      const n = Number(amount || 0).toLocaleString(korean ? 'ko-KR' : 'en-US');
      return korean ? `${n} 크레딧` : `${n} Credits`;
    }
    function formatPrice(amount, currency) {
      const cur = String(currency || 'KRW').toUpperCase();
      if (cur === 'USD') return `$${(Number(amount || 0) / 100).toFixed(2)}`;
      const n = Number(amount || 0).toLocaleString(korean ? 'ko-KR' : 'en-US');
      return korean ? `${n}원` : `₩${n}`;
    }

    function applyLinkUI(member) {
      const accountLabel = member ? (korean ? '내 계정' : 'My account') : (korean ? '로그인' : 'Sign in');
      const name = (member && member.name ? member.name.trim() : '') || 'ArcherLab';
      label.textContent = member ? name : accountLabel;
      link.setAttribute('aria-label', member ? name : accountLabel);
      link.title = member ? `${accountLabel} · ${name}` : accountLabel;
      link.dataset.accountState = member ? 'member' : 'guest';
      if (member) {
        link.setAttribute('aria-haspopup', 'dialog');
        link.setAttribute('aria-expanded', menuOpen ? 'true' : 'false');
      } else {
        link.removeAttribute('aria-haspopup');
        link.removeAttribute('aria-expanded');
      }
      if (avatar) {
        avatar.textContent = member ? initials(name) : '';
        avatar.hidden = !member;
      }
    }

    function clearLogoutArm() {
      logoutConfirm = false;
      if (logoutTimer !== null) {
        clearTimeout(logoutTimer);
        logoutTimer = null;
      }
    }

    function closeMenu() {
      menuOpen = false;
      editingName = false;
      nameFeedback = '';
      nameFeedbackError = false;
      clearLogoutArm();
      if (menuEl) menuEl.hidden = true;
      if (backdropEl) backdropEl.hidden = true;
      link.setAttribute('aria-expanded', 'false');
    }

    function positionMenu() {
      if (!menuOpen || !menuEl) return;
      const vw = window.innerWidth || document.documentElement.clientWidth || 360;
      const vh = window.innerHeight || document.documentElement.clientHeight || 640;
      if (vw <= 639 || vh <= 479) {
        menuEl.style.left = '';
        menuEl.style.right = '';
        menuEl.style.top = '';
        menuEl.style.bottom = '';
        return;
      }
      const menuW = Math.min(320, vw - 24);
      menuEl.style.width = `${menuW}px`;
      menuEl.style.bottom = 'auto';
      menuEl.style.right = 'auto';
      const rect = link.getBoundingClientRect();
      const desiredLeft = rect.right - menuW;
      const clampedLeft = Math.max(12, Math.min(desiredLeft, vw - menuW - 12));
      const mH = menuEl.getBoundingClientRect().height || 300;
      const belowTop = rect.bottom + 8;
      const desiredTop = belowTop + mH <= vh - 12 ? belowTop : Math.max(12, vh - mH - 12);
      menuEl.style.left = `${Math.round(clampedLeft)}px`;
      menuEl.style.top = `${Math.round(desiredTop)}px`;
    }

    function ensurePortal() {
      if (portalHost || !document.body) return;
      portalHost = document.createElement('div');
      portalHost.setAttribute('data-archerlab-hub-popover', '');
      portalRoot = typeof portalHost.attachShadow === 'function' ? portalHost.attachShadow({ mode: 'open' }) : portalHost;
      const st = document.createElement('style');
      st.textContent = POPOVER_CSS;
      backdropEl = createEl('div', 'backdrop');
      backdropEl.hidden = true;
      backdropEl.addEventListener('click', closeMenu);
      menuEl = createEl('div', 'menu');
      menuEl.setAttribute('role', 'dialog');
      menuEl.hidden = true;
      portalRoot.append(st, backdropEl, menuEl);
      document.body.appendChild(portalHost);
    }

    async function loadBillingSummary() {
      if (!currentUser) return;
      if (billingState && (Date.now() - billingLoadedAt) < 30000) return;
      if (billingPending) return;
      billingPending = fetch(`${ACCOUNT}/api/billing/me`, { credentials: 'include', cache: 'no-store' })
        .then(r => r.ok ? r.json() : Promise.reject(new Error('unavailable')))
        .then(data => {
          billingState = data;
          billingLoadedAt = Date.now();
          if (data && data.user && currentUser) {
            currentUser = { ...currentUser, ...data.user };
            applyLinkUI(currentUser);
            writeHint(currentUser);
          }
          refreshMenu();
        })
        .catch(() => {
          billingState = { credits: { available: false }, entitlements: [], orders: [] };
          refreshMenu();
        })
        .finally(() => { billingPending = null; });
    }

    async function post(path, body) {
      const response = await fetch(`${ACCOUNT}${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        credentials: 'include', cache: 'no-store'
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Object.assign(new Error(data.error || 'session_unavailable'), { status: response.status });
      return data;
    }

    async function fetchStatus() {
      const status = await post('/api/status', {});
      centralCsrf = String(status.csrf || '');
      return status;
    }

    // 브라우저 쿠키 만료로 CSRF가 거부된 경우에만 새 값으로 1회 재시도
    async function postWithCsrf(path, body) {
      if (!centralCsrf) await fetchStatus();
      try {
        return await post(path, { ...body, csrf: centralCsrf });
      } catch (err) {
        if (err.status !== 403 || err.message !== 'csrf_denied') throw err;
        await fetchStatus();
        return post(path, { ...body, csrf: centralCsrf });
      }
    }

    async function submitName(nextName) {
      if (savingName || !currentUser) return;
      const clean = String(nextName || '').replace(/[\x00-\x1f\x7f]/g, '').replace(/\s+/g, ' ').trim();
      if (!clean || clean.length > 40) {
        nameFeedback = copy.nameError;
        nameFeedbackError = true;
        renderMenu();
        return;
      }
      savingName = true;
      try {
        const data = await postWithCsrf('/api/profile', { name: clean });
        if (data && data.user && data.user.name) {
          currentUser = { ...currentUser, name: String(data.user.name) };
          applyLinkUI(currentUser);
          writeHint(currentUser);
          window.dispatchEvent(new CustomEvent('archerlab:session', { detail: { id: currentUser.id, name: currentUser.name } }));
        }
        editingName = false;
        nameFeedback = copy.nameSaved;
        nameFeedbackError = false;
      } catch (err) {
        nameFeedback = err.status === 400 ? copy.nameError : copy.nameFailed;
        nameFeedbackError = true;
      } finally {
        savingName = false;
        if (menuOpen) renderMenu();
      }
    }

    async function performLogout() {
      closeMenu();
      try {
        await postWithCsrf('/api/logout', {});
      } catch (_err) {
        // 로그아웃 미확인: 서버 세션이 끝난 경우에만 비회원 상태로 전환
        const status = await fetchStatus().catch(() => null);
        if (!status || status.user) return;
      }
      currentUser = null;
      billingState = null;
      billingLoadedAt = 0;
      writeHint(null);
      applyLinkUI(null);
      window.dispatchEvent(new CustomEvent('archerlab:session', { detail: null }));
    }

    function isTypingName() {
      if (!editingName || !menuEl || !portalRoot) return false;
      const active = 'activeElement' in portalRoot ? portalRoot.activeElement : document.activeElement;
      return Boolean(active && active === menuEl.querySelector('.name-input'));
    }

    function menuItemKey(el) {
      return el.getAttribute('data-action') || el.getAttribute('href') || '';
    }

    // 이름 입력 중에는 백그라운드 갱신을 미뤄 작성값과 초점을 보존
    function refreshMenu() {
      if (!menuOpen || isTypingName()) return;
      const active = portalRoot && 'activeElement' in portalRoot ? portalRoot.activeElement : null;
      const focusKey = active && menuEl.contains(active) ? menuItemKey(active) : '';
      renderMenu();
      if (!focusKey) return;
      const items = menuEl.querySelectorAll('button, a');
      for (const item of items) {
        if (menuItemKey(item) === focusKey) {
          item.focus({ preventScroll: true });
          return;
        }
      }
    }

    function renderMenu() {
      if (!menuEl || !currentUser) return;
      const typedInput = editingName ? menuEl.querySelector('.name-input') : null;
      const typedName = typedInput ? typedInput.value : null;
      menuEl.replaceChildren();
      menuEl.append(createEl('div', 'sheet-grab'));

      const statusRow = createEl('div', 'status-row');
      const pill = createEl('div', 'status-pill');
      pill.append(createEl('span', 'dot'), createEl('span', '', copy.signedIn));
      const closeBtn = createEl('button', 'close-btn', '✕');
      closeBtn.type = 'button';
      closeBtn.setAttribute('aria-label', copy.close);
      closeBtn.setAttribute('data-action', 'close');
      closeBtn.addEventListener('click', closeMenu);
      statusRow.append(pill, closeBtn);
      menuEl.append(statusRow);

      const profileCard = createEl('div', 'profile-card');
      profileCard.append(createEl('span', 'profile-avatar', initials(currentUser.name)));
      const pInfo = createEl('div', 'profile-info');
      const pRow = createEl('div', 'profile-name-row');
      pRow.append(createEl('p', 'member-name', currentUser.name || 'ArcherLab'));
      if (!editingName) {
        const editBtn = createEl('button', 'edit-btn', copy.edit);
        editBtn.type = 'button';
        editBtn.setAttribute('data-action', 'edit-name');
        editBtn.addEventListener('click', () => {
          editingName = true;
          nameFeedback = '';
          renderMenu();
          const inp = menuEl.querySelector('.name-input');
          if (inp) inp.focus();
        });
        pRow.append(editBtn);
      }
      pInfo.append(pRow);

      if (editingName) {
        const form = createEl('form', 'name-form');
        const inp = createEl('input', 'name-input');
        inp.type = 'text';
        inp.maxLength = 40;
        inp.value = typedName !== null ? typedName : (currentUser.name || '');
        const btns = createEl('div', 'name-btns');
        const saveBtn = createEl('button', 'name-save', copy.save);
        saveBtn.type = 'submit';
        saveBtn.setAttribute('data-action', 'save-name');
        const cancelBtn = createEl('button', 'name-cancel', copy.cancel);
        cancelBtn.type = 'button';
        cancelBtn.setAttribute('data-action', 'cancel-name');
        cancelBtn.addEventListener('click', () => { editingName = false; nameFeedback = ''; renderMenu(); });
        form.addEventListener('submit', ev => { ev.preventDefault(); void submitName(inp.value); });
        btns.append(saveBtn, cancelBtn);
        form.append(inp, btns);
        pInfo.append(form);
      }

      if (nameFeedback) {
        const msg = createEl('p', 'name-msg', nameFeedback);
        if (nameFeedbackError) msg.setAttribute('data-error', '1');
        pInfo.append(msg);
      }
      if (currentUser.email) pInfo.append(createEl('p', 'member-email', currentUser.email));
      if (Array.isArray(currentUser.providers) && currentUser.providers.length) {
        const provRow = createEl('div', 'provider-row');
        for (const p of currentUser.providers) {
          provRow.append(createEl('span', 'provider-chip', copy.providers[p] || p));
        }
        pInfo.append(provRow);
      }
      profileCard.append(pInfo);
      menuEl.append(profileCard);

      const sumCard = createEl('div', 'summary-card');
      const credRow = createEl('div', 'summary-row');
      credRow.append(createEl('span', 'summary-label', copy.creditsLabel));
      let credText = copy.loading;
      if (billingState && billingState.credits) {
        credText = billingState.credits.available
          ? (billingState.credits.exists ? formatCredits(billingState.credits.balance) : copy.creditsEmpty)
          : copy.creditsFail;
      }
      credRow.append(createEl('strong', 'summary-value', credText));
      sumCard.append(credRow);

      if (billingState && Array.isArray(billingState.subscriptions)) {
        const activeSub = billingState.subscriptions.find(s => s.status === 'active' || s.status === 'past_due');
        if (activeSub) {
          const subRow = createEl('div', 'summary-row');
          subRow.append(createEl('span', 'summary-label', copy.subLabel));
          subRow.append(createEl('span', 'summary-value', korean ? activeSub.titleKo : activeSub.titleEn));
          sumCard.append(subRow);
        }
      }

      const passRow = createEl('div', 'summary-row');
      passRow.append(createEl('span', 'summary-label', copy.passesLabel));
      let passText = copy.loading;
      if (billingState) {
        const ents = Array.isArray(billingState.entitlements) ? billingState.entitlements : [];
        passText = ents.length ? ents.map(e => `${e.service_key}:${e.feature_key}`).join(', ') : copy.noPasses;
      }
      passRow.append(createEl('span', 'summary-value', passText));
      sumCard.append(passRow);

      if (billingState && Array.isArray(billingState.orders) && billingState.orders.length) {
        const ord = billingState.orders[0];
        const ordRow = createEl('div', 'summary-order');
        ordRow.append(createEl('span', '', `${copy.latestOrder}: ${korean ? ord.titleKo : ord.titleEn}`));
        const statusLabel = korean
          ? ({ fulfilled: '지급 완료', paid: '결제 완료', refunded: '환불됨', created: '결제 대기', cancelled: '취소됨', failed: '실패' }[ord.status] || ord.status)
          : ord.status;
        ordRow.append(createEl('span', '', `${formatPrice(ord.amount, ord.currency)} · ${statusLabel}`));
        sumCard.append(ordRow);
      }
      menuEl.append(sumCard);

      const actions = createEl('div', 'menu-actions');
      const billingOpen = Boolean(billingState && (billingState.checkoutAvailable || billingState.billingKeyAvailable || billingState.isTestUser));
      const accLink = createEl('a', 'menu-link', billingOpen ? copy.accountBilling : copy.account);
      accLink.href = billingOpen ? `${link.href}#billing-card` : link.href;
      accLink.setAttribute('data-action', 'manage');
      const outBtn = createEl('button', 'menu-btn menu-btn--logout', logoutConfirm ? copy.signOutConfirm : copy.signOut);
      outBtn.type = 'button';
      outBtn.setAttribute('data-action', 'logout');
      if (logoutConfirm) outBtn.setAttribute('data-armed', '1');
      outBtn.addEventListener('click', () => {
        if (!logoutConfirm) {
          clearLogoutArm();
          logoutConfirm = true;
          logoutTimer = setTimeout(() => { logoutConfirm = false; refreshMenu(); }, 5000);
          renderMenu();
          return;
        }
        clearLogoutArm();
        void performLogout();
      });
      actions.append(accLink, outBtn);
      menuEl.append(actions);

      const footer = createEl('div', 'menu-footer');
      const tA = createEl('a', '', copy.terms); tA.href = '/terms#paid-services';
      const pA = createEl('a', '', copy.privacy); pA.href = '/privacy';
      footer.append(tA, pA);
      menuEl.append(footer);

      menuEl.hidden = !menuOpen;
      if (backdropEl) backdropEl.hidden = !menuOpen;
      if (menuOpen) positionMenu();
    }

    async function refresh() {
      if (checking) return;
      checking = true;
      try {
        const controller = typeof AbortController === 'function' ? new AbortController() : null;
        const timeoutId = controller ? setTimeout(() => controller.abort(), 8000) : null;
        let response;
        try {
          response = await fetch(`${ACCOUNT}/api/status`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
            credentials: 'include', cache: 'no-store', ...(controller ? { signal: controller.signal } : {})
          });
        } finally {
          if (timeoutId !== null) clearTimeout(timeoutId);
        }
        if (!response.ok) return;
        const status = await response.json();
        if (status && status.csrf) centralCsrf = String(status.csrf);
        currentUser = status.user ? { ...status.user } : null;
        writeHint(currentUser);
        applyLinkUI(currentUser);
        if (!currentUser && menuOpen) closeMenu();
        window.dispatchEvent(new CustomEvent('archerlab:session', {
          detail: status.user ? { id: status.user.id, name: status.user.name } : null
        }));
      } catch (_err) {
        // The static link remains available if the status request cannot complete.
      } finally {
        checking = false;
      }
    }

    link.addEventListener('click', ev => {
      if (!currentUser) return;
      ev.preventDefault();
      ev.stopPropagation();
      ensurePortal();
      menuOpen = !menuOpen;
      link.setAttribute('aria-expanded', menuOpen ? 'true' : 'false');
      if (menuOpen) {
        void loadBillingSummary();
        renderMenu();
      } else {
        closeMenu();
      }
    });
    document.addEventListener('keydown', ev => {
      if (menuOpen && ev.key === 'Escape') { closeMenu(); link.focus(); }
    });
    window.addEventListener('resize', positionMenu);
    window.addEventListener('orientationchange', positionMenu);

    void refresh();
    window.addEventListener('pageshow', event => { if (event.persisted) void refresh(); });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void refresh(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
  else initialize();
})();
