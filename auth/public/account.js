(() => {
  'use strict';
  const copy = {
    ko: {
      login: '로그인', description: 'Google 계정, 패스키, 이메일 중 편한 방법으로 시작해 보세요.',
      google: 'Google로 계속하기', kakao: '카카오로 계속하기', naver: '네이버로 계속하기', discord: 'Discord로 계속하기', line: 'LINE으로 계속하기', github: 'GitHub로 계속하기',
      passkeyLogin: '패스키로 로그인 (지문·Face ID)', or: '또는 이메일로', email: '이메일',
      send: '인증번호 받기', passwordless: '비밀번호 없이, 이메일로 받은 번호를 입력하면 돼요.',
      code: '인증번호', verify: '로그인하기', changeEmail: '다른 이메일 사용', resend: '다시 받기',
      expires: '인증번호는 10분 동안 유효해요.', continue: '서비스로 돌아가기', logout: '모든 서비스에서 로그아웃',
      guest: '로그인 없이 계속하기 ↗', privacy: '계정 개인정보 안내', help: '도움이 필요하신가요?',
      unavailable: '로그인을 준비하고 있어요. 잠시 후 다시 방문해 주세요.',
      pending: '계정을 연결하려면 이 이메일로 인증번호를 받아 주세요.',
      sent: '이메일을 확인해 주세요. 메일이 보이지 않으면 스팸함도 확인해 주세요.', waiting: '잠시만 기다려 주세요.',
      invalid_email: '이메일 주소를 확인해 주세요. 주요 이메일 서비스(Gmail, Naver, Kakao, iCloud, Outlook, Yahoo 등)만 사용할 수 있어요.',
      invalid_name: '이름은 1~40자 사이로 입력해 주세요.',
      code_invalid: '인증번호가 올바르지 않거나 만료됐어요. 다시 확인해 주세요.',
      rate_limited: '요청이 많아요. 잠시 후 다시 시도해 주세요.',
      email_unavailable: '인증메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.',
      google_unavailable: '지금은 Google 로그인을 사용할 수 없어요.', google_invalid: 'Google 로그인을 확인하지 못했어요. 다시 시도해 주세요.', google_cancelled: 'Google 로그인을 취소했어요.',
      kakao_unavailable: '카카오 로그인이 아직 설정되지 않았어요.', kakao_invalid: '카카오 로그인을 확인하지 못했어요. 다시 시도해 주세요.', kakao_cancelled: '카카오 로그인을 취소했어요.',
      naver_unavailable: '네이버 로그인이 아직 설정되지 않았어요.', naver_invalid: '네이버 로그인을 확인하지 못했어요. 다시 시도해 주세요.', naver_cancelled: '네이버 로그인을 취소했어요.',
      github_unavailable: 'GitHub 로그인이 아직 설정되지 않았어요.', github_invalid: 'GitHub 로그인을 확인하지 못했어요. 다시 시도해 주세요.', github_cancelled: 'GitHub 로그인을 취소했어요.',
      discord_unavailable: 'Discord 로그인이 아직 설정되지 않았어요.', discord_invalid: 'Discord 로그인을 확인하지 못했어요. 다시 시도해 주세요.', discord_cancelled: 'Discord 로그인을 취소했어요.',
      line_unavailable: 'LINE 로그인이 아직 설정되지 않았어요.', line_invalid: 'LINE 로그인을 확인하지 못했어요. 다시 시도해 주세요.', line_cancelled: 'LINE 로그인을 취소했어요.',
      oauth_email_required: '이 소셜 계정에서 인증된 이메일 주소를 가져오지 못했어요. 이메일 제공에 동의하거나 이메일로 로그인해 주세요.',
      passkey_invalid: '패스키 인증을 확인하지 못했어요. 다시 시도해 주세요.',
      passkey_unsupported: '이 기기나 브라우저에서는 쓸 수 없는 패스키 형식이에요.',
      passkey_limit: '패스키는 계정당 최대 10개까지 등록할 수 있어요.',
      passkey_exists: '이미 등록된 패스키예요.',
      passkeyCancelled: '패스키 인증을 취소했어요.',
      request_expired: '로그인 요청이 만료됐어요. 이용하던 서비스에서 다시 로그인해 주세요.',
      generic: '연결을 확인한 뒤 다시 시도해 주세요.', loggedOut: '연결된 서비스에서 로그아웃했어요.',
      creditsLabel: '공용 크레딧 (전 언어 · 전 서비스)', entitlementsLabel: '서비스 이용권',
      billingSoon: '로그인한 계정은 모든 ArcherLab 서비스와 연동돼요.',
      billingTestNote: '테스트 결제 모드예요. 허용된 테스트 계정에서만 결제할 수 있어요.',
      billingLiveNote: '월간 구독은 매월 자동 결제 후 크레딧이 새로 지급(리셋)되며, 단건 충전 크레딧은 영구 이월돼요.',
      paidTerms: '유료서비스 · 환불 안내', sitePrivacy: '개인정보처리방침',
      noEntitlements: '보유 이용권 없음', creditsNotJoined: '아직 없음 (첫 이용 시 +1,000 크레딧)', creditsUnavailable: '확인 불가',
      tabSub: '월간 구독 (리셋)', tabTopup: '단건 충전 (이월)',
      popularBadge: '추천',
      acceptTerms: '유료서비스 · 정기결제 · 환불 약관에 동의합니다.',
      terms_consent_required: '결제 전에 유료서비스·정기결제·환불 약관에 동의해 주세요.',
      billing_provider_not_configured: '결제 채널이 아직 준비 중이에요.',
      subscription_already_active: '이미 이용 중인 월간 구독이 있어요.',
      subscription_credits_unavailable: '구독 크레딧 지갑 연동이 아직 완료되지 않았어요.',
      subscribeBtn: '구독 시작', topupBtn: '충전하기', checkoutPreparingBtn: '결제 준비 중',
      subActiveTitle: '이용 중인 월간 구독',
      subCancelBtn: '자동결제 해지 예약', subResumeBtn: '구독 다시 켜기',
      subCancelledBadge: '해지 예약됨', subPastDueBadge: '결제 재시도 중', subActiveBadge: '구독 중',
      subActivated: '월간 구독이 시작됐어요.', subCancelled: '이번 기간이 끝나면 자동결제가 해지되도록 예약했어요.', subResumed: '자동결제를 다시 켰어요.',
      topupCompleted: '크레딧이 충전됐어요.',
      adultLabel: '성인 연령 확인', adultUnverified: '미인증',
      adultVerifiedPass: '만 19세 본인인증 완료', adultVerifiedAge: '18+ 연령 확인 완료',
      adultDescKr: '성인 수위 콘텐츠 이용 시 연 1회 휴대폰 PASS 본인인증이 필요해요. 일반 이용과 결제는 인증 없이 이용할 수 있어요.',
      adultDescKrSoon: 'PASS 본인인증 채널 연동 준비 중이에요. 일반 서비스와 결제는 인증 없이 이용할 수 있어요.',
      adultDescGlobal: '성인 수위 콘텐츠 이용을 위해 만 18세 이상 연령 확인이 필요해요.',
      adultPassBtn: '휴대폰 PASS 성인인증',
      adultConfirmText: '본인은 만 18세 이상임을 확인합니다.',
      adultSubmitBtn: '만 18세 이상 확인 완료',
      adultCompleted: '성인 확인을 마쳤어요.',
      adult_age_required: '성인 연령 기준에 맞지 않아 인증할 수 없어요.',
      adult_confirmation_required: '만 18세 이상 확인 항목에 체크해 주세요.',
      invalid_birthdate: '생년월일(YYYY / MM / DD)을 올바르게 입력해 주세요.',
      kr_pass_required: '한국 접속 환경에서는 휴대폰 PASS 본인인증이 필요해요.',
      identity_provider_not_configured: 'PASS 본인인증 채널이 아직 준비 중이에요.',
      editName: '이름 변경', saveName: '저장', cancelName: '취소', nameSaved: '표시 이름을 변경했어요.',
      passkeyTitle: '패스키 (지문 · Face ID · PIN)',
      passkeyDesc: '이 기기에 패스키를 등록해 두면 다음부터 원터치로 바로 로그인할 수 있어요.',
      passkeyAdd: '이 기기에 패스키 등록', passkeyAdded: '이 기기에 패스키를 등록했어요.', passkeyDeleted: '패스키를 삭제했어요.',
      passkeyDelete: '삭제', passkeyDefaultName: '이 기기의 패스키',
      providerNames: { google: 'Google', email: '이메일', kakao: '카카오', naver: '네이버', discord: 'Discord', line: 'LINE', github: 'GitHub', passkey: '패스키' }
    },
    en: {
      login: 'Sign in', description: 'Start with Google, a passkey, or your email address.',
      google: 'Continue with Google', kakao: 'Continue with Kakao', naver: 'Continue with Naver', discord: 'Continue with Discord', line: 'Continue with LINE', github: 'Continue with GitHub',
      passkeyLogin: 'Sign in with a passkey', or: 'or use your email', email: 'Email',
      send: 'Send a login code', passwordless: 'No password needed. Enter the code sent to your email.',
      code: 'Login code', verify: 'Sign in', changeEmail: 'Use another email', resend: 'Send again',
      expires: 'Your code is valid for 10 minutes.', continue: 'Back to your service', logout: 'Sign out of all services',
      guest: 'Continue as a guest ↗', privacy: 'Account privacy', help: 'Need a hand?',
      unavailable: 'Sign-in will be available soon. Please check back later.',
      pending: 'Verify this email address to connect your account.',
      sent: 'Check your inbox. If the email is missing, check your spam folder.', waiting: 'Please wait.',
      invalid_email: 'Check your email address. Only major email providers (Gmail, iCloud, Outlook, Yahoo, Naver, Kakao, etc.) are supported.',
      invalid_name: 'Display name must be between 1 and 40 characters.',
      code_invalid: 'This code is incorrect or has expired. Please check it again.',
      rate_limited: 'Too many requests. Please try again later.',
      email_unavailable: 'We could not send your code. Please try again later.',
      google_unavailable: 'Google sign-in is currently unavailable.', google_invalid: 'We could not verify your Google sign-in. Please try again.', google_cancelled: 'Google sign-in was cancelled.',
      kakao_unavailable: 'Kakao sign-in is not enabled yet.', kakao_invalid: 'Kakao sign-in could not be verified.', kakao_cancelled: 'Kakao sign-in was cancelled.',
      naver_unavailable: 'Naver sign-in is not enabled yet.', naver_invalid: 'Naver sign-in could not be verified.', naver_cancelled: 'Naver sign-in was cancelled.',
      github_unavailable: 'GitHub sign-in is not enabled yet.', github_invalid: 'GitHub sign-in could not be verified.', github_cancelled: 'GitHub sign-in was cancelled.',
      discord_unavailable: 'Discord sign-in is not enabled yet.', discord_invalid: 'Discord sign-in could not be verified.', discord_cancelled: 'Discord sign-in was cancelled.',
      line_unavailable: 'LINE sign-in is not enabled yet.', line_invalid: 'LINE sign-in could not be verified.', line_cancelled: 'LINE sign-in was cancelled.',
      oauth_email_required: 'We could not retrieve a verified email address from that provider. Please use another method or email sign-in.',
      passkey_invalid: 'We could not verify that passkey. Please try again.',
      passkey_unsupported: 'This passkey type is not supported on this device.',
      passkey_limit: 'You can register up to 10 passkeys per account.',
      passkey_exists: 'This passkey is already registered.',
      passkeyCancelled: 'Passkey prompt was cancelled.',
      request_expired: 'This request has expired. Start sign-in again from your service.',
      generic: 'Check your connection and try again.', loggedOut: 'You are signed out of the connected services.',
      creditsLabel: 'Shared credits (All languages · All apps)', entitlementsLabel: 'Service passes',
      billingSoon: 'Your signed-in account works across all ArcherLab services.',
      billingTestNote: 'Test checkout mode is active for allowlisted test accounts.',
      billingLiveNote: 'Monthly plan credits reset each billing cycle. Top-up credits never expire across languages.',
      paidTerms: 'Paid service & refund policy', sitePrivacy: 'Privacy policy',
      noEntitlements: 'No active passes', creditsNotJoined: 'Not created (+1,000 Credits on first visit)', creditsUnavailable: 'Unavailable',
      tabSub: 'Monthly plans (Reset)', tabTopup: 'Top-up (Rollover)',
      popularBadge: 'Popular',
      acceptTerms: 'I agree to the paid service, auto-renewal, and refund terms.',
      terms_consent_required: 'Please accept the paid service and refund terms before checkout.',
      billing_provider_not_configured: 'Payment checkout is not enabled yet.',
      subscription_already_active: 'You already have an active monthly subscription.',
      subscription_credits_unavailable: 'Subscription wallet bridge is not ready yet.',
      subscribeBtn: 'Subscribe', topupBtn: 'Top up', checkoutPreparingBtn: 'Coming soon',
      subActiveTitle: 'Active monthly plan',
      subCancelBtn: 'Cancel renewal', subResumeBtn: 'Resume renewal',
      subCancelledBadge: 'Cancels at period end', subPastDueBadge: 'Payment retry pending', subActiveBadge: 'Active',
      subActivated: 'Monthly subscription activated.', subCancelled: 'Auto-renewal will stop at the end of this period.', subResumed: 'Auto-renewal resumed.',
      topupCompleted: 'Credits added to your account.',
      adultLabel: 'Adult age verification', adultUnverified: 'Unverified',
      adultVerifiedPass: 'Verified (KR PASS 19+)', adultVerifiedAge: 'Verified (18+)',
      adultDescKr: 'Annual mobile PASS verification (19+) is required for adult-mode content in Korea. Standard features and billing require no verification.',
      adultDescKrSoon: 'PASS identity verification is being prepared. Standard access requires no verification.',
      adultDescGlobal: 'Confirm your date of birth (18+) to unlock adult-mode features.',
      adultPassBtn: 'Verify with PASS (19+)',
      adultConfirmText: 'I confirm that I am at least 18 years old.',
      adultSubmitBtn: 'Confirm 18+',
      adultCompleted: 'Adult age verification completed.',
      adult_age_required: 'You do not meet the minimum age requirement.',
      adult_confirmation_required: 'Please confirm that you are 18 years or older.',
      invalid_birthdate: 'Please enter a valid date of birth (YYYY / MM / DD).',
      kr_pass_required: 'Mobile PASS verification is required when accessing from Korea.',
      identity_provider_not_configured: 'Identity verification channel is not configured yet.',
      editName: 'Edit name', saveName: 'Save', cancelName: 'Cancel', nameSaved: 'Display name updated.',
      passkeyTitle: 'Passkeys (Face ID · Touch ID · PIN)',
      passkeyDesc: 'Save a passkey on this device for instant one-tap sign-in next time.',
      passkeyAdd: 'Add passkey on this device', passkeyAdded: 'Passkey saved on this device.', passkeyDeleted: 'Passkey removed.',
      passkeyDelete: 'Remove', passkeyDefaultName: 'Device passkey',
      providerNames: { google: 'Google', email: 'Email', kakao: 'Kakao', naver: 'Naver', discord: 'Discord', line: 'LINE', github: 'GitHub', passkey: 'Passkey' }
    }
  };
  const $ = id => document.getElementById(id);
  const b64uToBytes = str => {
    const pad = '='.repeat((4 - (str.length % 4)) % 4);
    const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  };
  const bufToB64u = buf => {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
  };
  function detectDeviceName() {
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iPhone / iPad';
    if (/Android/i.test(ua)) return 'Android';
    if (/Mac OS X|Macintosh/i.test(ua)) return 'Mac';
    if (/Windows/i.test(ua)) return 'Windows';
    return copy[language].passkeyDefaultName;
  }
  function initials(name) {
    const graphemes = text => typeof Intl.Segmenter === 'function'
      ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), part => part.segment)
      : Array.from(text);
    const words = name.trim().split(/\s+/u);
    const first = graphemes(words[0])[0] || 'A';
    const last = words.length > 1 ? graphemes(words[words.length - 1])[0] : '';
    const letters = /^\p{Script=Latin}\p{Mark}*$/u;
    const text = first + (letters.test(first) && letters.test(last) ? last : '');
    return graphemes(text.toLocaleUpperCase()).slice(0, 2).join('');
  }
  const accountCopy = {
    ko: { title: '내 계정', description: 'ArcherLab에서 사용 중인 계정이에요.', home: 'ArcherLab으로 돌아가기' },
    en: { title: 'My account', description: 'Your account for ArcherLab services.', home: 'Back to ArcherLab' }
  };
  const params = new URLSearchParams(location.search);
  let language = params.get('lang') || (navigator.language.startsWith('ko') ? 'ko' : 'en');
  if (!Object.prototype.hasOwnProperty.call(copy, language)) language = 'en';
  let state; let challenge; let resendAt = 0; let busy = false;
  let billingSummary = null;
  let catalogProducts = [];
  let selectedTab = 'subscription';
  let selectedCurrency = language === 'ko' ? 'KRW' : 'USD';
  let currencyPicked = false;
  let termsAccepted = false;
  let adultConfirmed = false;
  let portOneSdkPromise = null;

  function formatCredits(amount) {
    const n = Number(amount || 0).toLocaleString(language === 'ko' ? 'ko-KR' : 'en-US');
    return language === 'ko' ? `${n} 크레딧` : `${n} Credits`;
  }
  function formatPrice(amount, currency) {
    const cur = String(currency || 'KRW').toUpperCase();
    if (cur === 'USD') {
      return `$${(Number(amount || 0) / 100).toFixed(2)}`;
    }
    const n = Number(amount || 0).toLocaleString(language === 'ko' ? 'ko-KR' : 'en-US');
    return language === 'ko' ? `${n}원` : `₩${n}`;
  }
  function formatDate(sec) {
    if (!sec) return '-';
    return new Date(Number(sec) * 1000).toLocaleDateString(language === 'ko' ? 'ko-KR' : 'en-US');
  }
  function loadPortOneSdk() {
    if (window.PortOne) return Promise.resolve(window.PortOne);
    if (portOneSdkPromise) return portOneSdkPromise;
    portOneSdkPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.portone.io/v2/browser-sdk.js';
      s.async = true;
      s.onload = () => window.PortOne ? resolve(window.PortOne) : reject(new Error('generic'));
      s.onerror = () => reject(new Error('generic'));
      document.head.append(s);
    });
    return portOneSdkPromise;
  }

  function renderLinkedProviders() {
    const box = $('linked-providers');
    if (!box) return;
    const list = state && state.user && Array.isArray(state.user.providers) ? state.user.providers : [];
    if (!list.length) { box.hidden = true; box.replaceChildren(); return; }
    box.replaceChildren();
    for (const key of list) {
      const chip = document.createElement('span');
      chip.className = 'provider-chip';
      chip.textContent = copy[language].providerNames[key] || key;
      box.append(chip);
    }
    box.hidden = false;
  }
  function renderPasskeys() {
    const card = $('passkey-card');
    const listEl = $('passkey-list');
    if (!card || !listEl) return;
    if (!state || !state.user || typeof window.PublicKeyCredential !== 'function') {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    listEl.replaceChildren();
    const items = Array.isArray(state.passkeys) ? state.passkeys : [];
    for (const pk of items) {
      const row = document.createElement('div');
      row.className = 'passkey-row';
      const meta = document.createElement('div');
      meta.className = 'passkey-meta';
      const name = document.createElement('span');
      name.className = 'passkey-name';
      name.textContent = pk.deviceName || copy[language].passkeyDefaultName;
      const date = document.createElement('span');
      date.className = 'passkey-date';
      date.textContent = pk.createdAt ? formatDate(pk.createdAt) : '';
      meta.append(name, date);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'passkey-delete';
      del.textContent = copy[language].passkeyDelete;
      del.addEventListener('click', () => void action(async () => {
        await api('/api/passkey/delete', { id: pk.id });
        await load();
        notice(copy[language].passkeyDeleted);
      }));
      row.append(meta, del);
      listEl.append(row);
    }
  }

  async function startTopupCheckout(product) {
    if (!termsAccepted) throw new Error('terms_consent_required');
    const idem = `topup_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    const ord = await api('/api/billing/orders', {
      sku: product.sku,
      idempotencyKey: idem,
      termsAccepted: true,
      termsVersion: billingSummary.termsVersion,
      returnUrl: location.href,
    });
    if (!ord.checkout) throw new Error('billing_provider_not_configured');
    const PortOne = await loadPortOneSdk();
    const res = await PortOne.requestPayment(ord.checkout);
    if (res && res.code != null) {
      notice(res.message || copy[language].generic, true);
      return;
    }
    await api('/api/billing/confirm', {
      orderId: ord.orderId,
      paymentKey: (res && res.paymentId) || ord.orderId,
      amount: ord.amount,
    });
    await loadBilling();
    notice(copy[language].topupCompleted);
  }

  async function startSubscription(product) {
    if (!termsAccepted) throw new Error('terms_consent_required');
    const started = await api('/api/billing/subscriptions/start', {
      sku: product.sku,
      termsAccepted: true,
      termsVersion: billingSummary.termsVersion,
    });
    const PortOne = await loadPortOneSdk();
    const res = await PortOne.requestIssueBillingKey(started.billingSession);
    if (res && res.code != null) {
      notice(res.message || copy[language].generic, true);
      return;
    }
    if (!res || !res.billingKey) throw new Error('generic');
    await api('/api/billing/subscriptions/activate', {
      sku: product.sku,
      billingKey: res.billingKey,
      idempotencyKey: `sub_${started.issueId}`,
      termsAccepted: true,
      termsVersion: billingSummary.termsVersion,
    });
    await loadBilling();
    notice(copy[language].subActivated);
  }

  function renderSubscriptions() {
    const box = $('sub-active-box');
    if (!box) return;
    const list = billingSummary && Array.isArray(billingSummary.subscriptions) ? billingSummary.subscriptions : [];
    const activeSub = list.find(s => s.status === 'active' || s.status === 'past_due');
    if (!activeSub) {
      box.hidden = true;
      box.replaceChildren();
      return;
    }
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'sub-active-head';
    const title = document.createElement('span');
    title.className = 'sub-active-title';
    title.textContent = `${copy[language].subActiveTitle} · ${language === 'ko' ? activeSub.titleKo : activeSub.titleEn}`;
    const badge = document.createElement('span');
    badge.className = 'plan-badge';
    badge.textContent = activeSub.cancelAtPeriodEnd
      ? copy[language].subCancelledBadge
      : (activeSub.status === 'past_due' ? copy[language].subPastDueBadge : copy[language].subActiveBadge);
    head.append(title, badge);

    const cardLabel = activeSub.cardLast4 ? `${activeSub.cardName || (language === 'ko' ? '카드' : 'Card')} ****${activeSub.cardLast4}` : (language === 'ko' ? '카드' : 'Card');
    const dateLabel = formatDate(activeSub.cancelAtPeriodEnd ? activeSub.currentPeriodEnd : (activeSub.nextBillingAt || activeSub.currentPeriodEnd));
    const meta = document.createElement('p');
    meta.className = 'sub-active-meta';
    meta.textContent = language === 'ko'
      ? `${formatPrice(activeSub.amount, activeSub.currency)}/월 · ${cardLabel} · ${activeSub.cancelAtPeriodEnd ? '만료일' : '다음 결제일'}: ${dateLabel}`
      : `${formatPrice(activeSub.amount, activeSub.currency)}/mo · ${cardLabel} · ${activeSub.cancelAtPeriodEnd ? 'Ends' : 'Next billing'}: ${dateLabel}`;

    const actRow = document.createElement('div');
    actRow.className = 'sub-active-actions';
    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'inline-action-button';
    if (activeSub.cancelAtPeriodEnd) {
      toggleBtn.textContent = copy[language].subResumeBtn;
      toggleBtn.addEventListener('click', () => void action(async () => {
        await api('/api/billing/subscriptions/resume', { subscriptionId: activeSub.id });
        await loadBilling();
        notice(copy[language].subResumed);
      }));
    } else {
      toggleBtn.textContent = copy[language].subCancelBtn;
      toggleBtn.addEventListener('click', () => void action(async () => {
        await api('/api/billing/subscriptions/cancel', { subscriptionId: activeSub.id });
        await loadBilling();
        notice(copy[language].subCancelled);
      }));
    }
    actRow.append(toggleBtn);
    box.append(head, meta, actRow);
    box.hidden = false;
  }

  function renderPlans() {
    const controlsEl = $('billing-controls');
    const listEl = $('billing-plans');
    const tabSub = $('tab-sub');
    const tabTopup = $('tab-topup');
    const curKrw = $('cur-krw');
    const curUsd = $('cur-usd');
    const termsBtn = $('billing-terms-btn');
    if (!listEl || !tabSub || !tabTopup || !curKrw || !curUsd || !termsBtn) return;

    const storeVisible = Boolean(billingSummary && (billingSummary.checkoutAvailable || billingSummary.billingKeyAvailable || billingSummary.isTestUser));
    if (!storeVisible) {
      if (controlsEl) controlsEl.hidden = true;
      listEl.hidden = true;
      listEl.replaceChildren();
      termsBtn.hidden = true;
      return;
    }
    if (controlsEl) controlsEl.hidden = false;
    listEl.hidden = false;

    tabSub.setAttribute('aria-pressed', selectedTab === 'subscription' ? 'true' : 'false');
    tabTopup.setAttribute('aria-pressed', selectedTab === 'credits' ? 'true' : 'false');
    curKrw.setAttribute('aria-pressed', selectedCurrency === 'KRW' ? 'true' : 'false');
    curUsd.setAttribute('aria-pressed', selectedCurrency === 'USD' ? 'true' : 'false');

    const checkoutReady = Boolean(billingSummary && (selectedTab === 'subscription' ? billingSummary.billingKeyAvailable : billingSummary.checkoutAvailable));
    const hasActiveSub = Boolean(billingSummary && Array.isArray(billingSummary.subscriptions) && billingSummary.subscriptions.some(s => s.status === 'active' || s.status === 'past_due'));
    termsBtn.hidden = !checkoutReady;
    termsBtn.setAttribute('aria-checked', termsAccepted ? 'true' : 'false');

    const items = catalogProducts.filter(p => p.kind === selectedTab && p.currency === selectedCurrency);
    listEl.replaceChildren();
    for (const item of items) {
      const card = document.createElement('div');
      card.className = 'plan-card' + (item.featureKey === 'plus' ? ' plan-card--featured' : '');
      const head = document.createElement('div');
      head.className = 'plan-head';
      const titleWrap = document.createElement('div');
      titleWrap.className = 'plan-title-wrap';
      const title = document.createElement('span');
      title.className = 'plan-title';
      title.textContent = language === 'ko' ? item.titleKo : item.titleEn;
      titleWrap.append(title);
      if (item.featureKey === 'plus') {
        const pop = document.createElement('span');
        pop.className = 'plan-badge';
        pop.textContent = copy[language].popularBadge;
        titleWrap.append(pop);
      }
      const price = document.createElement('span');
      price.className = 'plan-price';
      price.textContent = formatPrice(item.amount, item.currency) + (selectedTab === 'subscription' ? (language === 'ko' ? '/월' : '/mo') : '');
      head.append(titleWrap, price);

      const desc = document.createElement('p');
      desc.className = 'plan-desc';
      const turns = Math.floor(Number(item.creditGrant || 0) / 10).toLocaleString(language === 'ko' ? 'ko-KR' : 'en-US');
      const rawDesc = language === 'ko' ? item.descriptionKo : item.descriptionEn;
      desc.textContent = `${rawDesc} (${language === 'ko' ? `약 ${turns}턴` : `~${turns} turns`})`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'plan-action';
      if (!checkoutReady) {
        btn.disabled = true;
        btn.textContent = copy[language].checkoutPreparingBtn;
      } else if (selectedTab === 'subscription' && hasActiveSub) {
        btn.disabled = true;
        btn.textContent = copy[language].subActiveBadge;
      } else {
        btn.textContent = selectedTab === 'subscription'
          ? `${formatPrice(item.amount, item.currency)} · ${copy[language].subscribeBtn}`
          : `${formatPrice(item.amount, item.currency)} · ${copy[language].topupBtn}`;
        btn.addEventListener('click', () => void action(async () => {
          if (selectedTab === 'subscription') await startSubscription(item);
          else await startTopupCheckout(item);
        }));
      }
      card.append(head, desc, btn);
      listEl.append(card);
    }
  }

  function renderAdultCard() {
    const card = $('adult-card');
    const statusEl = $('adult-status');
    const descEl = $('adult-desc');
    const krBox = $('adult-kr-box');
    const passBtn = $('adult-pass-btn');
    const overseasForm = $('adult-overseas-form');
    const confirmBtn = $('adult-confirm-btn');
    if (!card || !statusEl || !descEl || !krBox || !passBtn || !overseasForm || !confirmBtn) return;
    if (!state || !state.user || !billingSummary) {
      card.hidden = true;
      return;
    }
    const adult = billingSummary.adult || {};
    const adultVisible = Boolean(billingSummary.adultGateEnforced || billingSummary.identityAvailable || billingSummary.isTestUser || adult.verified);
    if (!adultVisible) {
      card.hidden = true;
      return;
    }
    card.hidden = false;
    if (adult.verified) {
      const label = adult.method === 'portone_pass' ? copy[language].adultVerifiedPass : copy[language].adultVerifiedAge;
      statusEl.textContent = `${label} (~${formatDate(adult.verifiedUntil)})`;
      descEl.textContent = '';
      descEl.hidden = true;
      krBox.hidden = true;
      overseasForm.hidden = true;
      return;
    }
    statusEl.textContent = copy[language].adultUnverified;
    descEl.hidden = false;
    const isKr = billingSummary.country === 'KR' || (!billingSummary.country && language === 'ko');
    if (isKr) {
      krBox.hidden = false;
      overseasForm.hidden = true;
      const idReady = Boolean(billingSummary.identityAvailable);
      passBtn.disabled = !idReady;
      descEl.textContent = idReady ? copy[language].adultDescKr : copy[language].adultDescKrSoon;
    } else {
      krBox.hidden = true;
      overseasForm.hidden = false;
      descEl.textContent = copy[language].adultDescGlobal;
      confirmBtn.setAttribute('aria-checked', adultConfirmed ? 'true' : 'false');
    }
  }

  function renderBilling() {
    const card = $('billing-card');
    if (!card) return;
    if (!state || !state.user) { card.hidden = true; renderAdultCard(); return; }
    card.hidden = false;
    const creditsEl = $('billing-credits');
    const breakdownEl = $('billing-credits-breakdown');
    const entEl = $('billing-entitlements');
    const noteEl = $('billing-note');
    const ordersEl = $('billing-orders');
    if (!billingSummary) {
      creditsEl.textContent = '...';
      entEl.textContent = '...';
      breakdownEl.hidden = true;
      ordersEl.hidden = true;
      renderAdultCard();
      return;
    }
    const credits = billingSummary.credits;
    if (credits && credits.available) {
      creditsEl.textContent = credits.exists ? formatCredits(credits.balance) : copy[language].creditsNotJoined;
      if (credits.exists && Number(credits.subscriptionBalance || 0) > 0) {
        breakdownEl.textContent = language === 'ko'
          ? `월간 구독 ${formatCredits(credits.subscriptionBalance)} · 영구 보유 ${formatCredits(credits.permanentBalance)}`
          : `Monthly ${formatCredits(credits.subscriptionBalance)} · Permanent ${formatCredits(credits.permanentBalance)}`;
        breakdownEl.hidden = false;
      } else {
        breakdownEl.hidden = true;
      }
    } else {
      creditsEl.textContent = copy[language].creditsUnavailable;
      breakdownEl.hidden = true;
    }
    if (noteEl) {
      noteEl.textContent = billingSummary.isTestUser
        ? copy[language].billingTestNote
        : ((billingSummary.checkoutAvailable || billingSummary.billingKeyAvailable) ? copy[language].billingLiveNote : copy[language].billingSoon);
    }
    const ents = Array.isArray(billingSummary.entitlements) ? billingSummary.entitlements : [];
    entEl.textContent = ents.length
      ? ents.map(e => `${e.service_key}:${e.feature_key}`).join(', ')
      : copy[language].noEntitlements;
    renderSubscriptions();
    renderPlans();
    renderAdultCard();
    const orders = Array.isArray(billingSummary.orders) ? billingSummary.orders : [];
    if (orders.length) {
      ordersEl.replaceChildren();
      for (const order of orders.slice(0, 5)) {
        const row = document.createElement('div');
        row.className = 'billing-order-item';
        const title = document.createElement('span');
        title.textContent = language === 'ko' ? order.titleKo : order.titleEn;
        const meta = document.createElement('span');
        const statusLabel = language === 'ko'
          ? ({ fulfilled: '지급 완료', paid: '결제 완료', refunded: '환불됨', created: '결제 대기', cancelled: '취소됨', failed: '실패' }[order.status] || order.status)
          : order.status;
        meta.textContent = `${formatPrice(order.amount, order.currency)} · ${statusLabel}`;
        row.append(title, meta);
        ordersEl.append(row);
      }
      ordersEl.hidden = false;
    } else {
      ordersEl.hidden = true;
    }
  }
  function updateProviderButtons() {
    if (!state || !state.providers) return;
    for (const p of ['kakao', 'naver']) {
      const btn = $(p);
      if (btn) btn.hidden = !(state.providers[p] && language === 'ko');
    }
    for (const p of ['discord', 'line', 'github']) {
      const btn = $(p);
      if (btn) btn.hidden = !state.providers[p];
    }
  }
  function translate() {
    document.documentElement.lang = language;
    for (const element of document.querySelectorAll('[data-i18n]')) {
      const value = copy[language][element.dataset.i18n];
      if (value !== undefined) element.textContent = value;
    }
    $('language').textContent = language === 'ko' ? 'EN' : '한국어';
    if (state && state.user) {
      $('form-title').textContent = accountCopy[language].title;
      document.querySelector('.form-description').textContent = accountCopy[language].description;
      if (!state.target) $('continue').querySelector('[data-i18n]').textContent = accountCopy[language].home;
    }
    updateProviderButtons();
    renderLinkedProviders();
    renderPasskeys();
    renderBilling();
  }
  function notice(text, error = false) {
    $('notice').textContent = text; $('notice').hidden = !text;
    $('notice').toggleAttribute('data-error', error);
  }
  // 30분 이상 유휴로 CSRF 토큰이 만료됐을 때 상태 API에서 새 값만 다시 받아 1회 재시도
  async function refreshCsrf() {
    const response = await fetch('/api/status', { credentials: 'same-origin', cache: 'no-store' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.csrf) return false;
    state = state ? { ...state, csrf: result.csrf } : result;
    return true;
  }
  async function api(path, body, retried = false) {
    const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store',
      ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, csrf: state && state.csrf }) } : {}) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (body && !retried && response.status === 403 && result.error === 'csrf_denied' && await refreshCsrf()) {
        return api(path, body, true);
      }
      throw new Error(result.error || 'generic');
    }
    return result;
  }
  async function action(callback) {
    if (busy) return;
    busy = true; document.querySelector('.form-panel').setAttribute('aria-busy', 'true');
    const active = document.activeElement;
    try { await callback(); }
    catch (error) { notice(copy[language][error.message] || copy[language].generic, true); }
    finally { busy = false; document.querySelector('.form-panel').removeAttribute('aria-busy'); if (active && active.isConnected) active.focus(); }
  }
  function go(url) {
    const target = new URL(url);
    const targetOrigin = state && state.target ? state.target.origin : '';
    const allowedOAuth = ['https://accounts.google.com', 'https://kauth.kakao.com', 'https://nid.naver.com', 'https://discord.com', 'https://access.line.me', 'https://github.com'];
    const approved = target.origin === 'https://account.archerlab.dev' || allowedOAuth.includes(target.origin) ||
      targetOrigin === target.origin;
    if (!approved) throw new Error('generic');
    location.assign(target.href);
  }
  async function loadBilling() {
    if (!state || !state.user) { billingSummary = null; catalogProducts = []; renderBilling(); return; }
    try {
      const [me, cat] = await Promise.all([
        api('/api/billing/me'),
        api('/api/billing/catalog').catch(() => ({ products: [] })),
      ]);
      billingSummary = me;
      catalogProducts = Array.isArray(cat.products) ? cat.products : [];
      if (!currencyPicked && me && me.defaultCurrency) {
        selectedCurrency = me.defaultCurrency === 'USD' ? 'USD' : 'KRW';
      }
    } catch (_err) {
      billingSummary = { credits: { available: false }, entitlements: [], orders: [], subscriptions: [], adult: { verified: false } };
      catalogProducts = [];
    }
    renderBilling();
  }
  async function load() {
    const q = new URLSearchParams();
    if (params.get('request')) q.set('request', params.get('request'));
    if (params.get('return')) q.set('return', params.get('return'));
    const qs = q.toString();
    state = await api('/api/status' + (qs ? '?' + qs : ''));
    $('google').disabled = !state.providers.google;
    updateProviderButtons();
    const pkBtn = $('passkey-login');
    if (pkBtn) pkBtn.hidden = !(state.providers.passkey && typeof window.PublicKeyCredential === 'function');
    $('send').disabled = !state.providers.email;
    $('email').disabled = !state.providers.email;
    $('signed-in').hidden = !state.user; $('sign-in').hidden = Boolean(state.user);
    document.body.dataset.accountState = state.user ? 'member' : 'guest';
    if (state.user) {
      $('member-name').textContent = state.user.name; $('member-email').textContent = state.user.email;
      $('member-initial').textContent = initials(state.user.name);
      $('name-form').hidden = true;
      $('edit-name-btn').hidden = false;
      void loadBilling();
    } else {
      billingSummary = null;
      catalogProducts = [];
    }
    $('guest').hidden = Boolean(state.user);
    if (state.target) { $('service-name').textContent = state.target.name; $('guest').href = state.target.returnUrl; }
    if (state.pendingEmail) { $('email').value = state.pendingEmail; notice(copy[language].pending); }
    else if (!state.user && !state.providers.google && !state.providers.email) notice(copy[language].unavailable);
    translate();
  }
  async function send() {
    if (Date.now() < resendAt) return;
    const result = await api('/api/email/start', { email: $('email').value, request: params.get('request'), returnUrl: params.get('return'), lang: language });
    challenge = result.challenge; resendAt = Date.now() + 60000;
    $('email-form').hidden = true; $('code-form').hidden = false;
    $('sent-to').textContent = $('email').value; $('code').value = ''; $('code').focus();
    notice(copy[language].sent);
  }
  async function passkeySignIn() {
    const opts = await api('/api/passkey/login/start', { request: params.get('request'), returnUrl: params.get('return') });
    let cred;
    try {
      cred = await navigator.credentials.get({
        publicKey: {
          challenge: b64uToBytes(opts.challenge),
          rpId: opts.rpId,
          timeout: opts.timeout || 60000,
          userVerification: opts.userVerification || 'preferred',
        }
      });
    } catch (_err) {
      notice(copy[language].passkeyCancelled, true);
      return;
    }
    if (!cred || !cred.response) throw new Error('passkey_invalid');
    const resp = cred.response;
    const res = await api('/api/passkey/login/finish', {
      rawId: bufToB64u(cred.rawId),
      clientDataJSON: bufToB64u(resp.clientDataJSON),
      authenticatorData: bufToB64u(resp.authenticatorData),
      signature: bufToB64u(resp.signature),
    });
    go(res.redirect);
  }
  async function passkeyRegister() {
    const opts = await api('/api/passkey/register/start', {});
    let cred;
    try {
      cred = await navigator.credentials.create({
        publicKey: {
          rp: opts.rp,
          user: { id: b64uToBytes(opts.user.id), name: opts.user.name, displayName: opts.user.displayName },
          challenge: b64uToBytes(opts.challenge),
          pubKeyCredParams: opts.pubKeyCredParams,
          timeout: opts.timeout || 60000,
          attestation: opts.attestation || 'none',
          authenticatorSelection: opts.authenticatorSelection,
          excludeCredentials: (opts.excludeCredentials || []).map(item => ({ id: b64uToBytes(item.id), type: item.type })),
        }
      });
    } catch (_err) {
      notice(copy[language].passkeyCancelled, true);
      return;
    }
    if (!cred || !cred.response) throw new Error('passkey_invalid');
    const resp = cred.response;
    await api('/api/passkey/register/finish', {
      rawId: bufToB64u(cred.rawId),
      clientDataJSON: bufToB64u(resp.clientDataJSON),
      attestationObject: bufToB64u(resp.attestationObject),
      transports: typeof resp.getTransports === 'function' ? resp.getTransports() : [],
      deviceName: detectDeviceName(),
    });
    await load();
    notice(copy[language].passkeyAdded);
  }

  $('language').addEventListener('click', () => { language = language === 'ko' ? 'en' : 'ko'; translate(); });
  $('email-form').addEventListener('submit', event => { event.preventDefault(); void action(send); });
  $('resend').addEventListener('click', () => void action(send));
  $('change-email').addEventListener('click', () => { $('email-form').hidden = false; $('code-form').hidden = true; challenge = null; notice(''); $('email').focus(); });
  $('code-form').addEventListener('submit', event => { event.preventDefault(); void action(async () => go((await api('/api/email/verify', { code: $('code').value, challenge })).redirect)); });
  $('google').addEventListener('click', () => void action(async () => go((await api('/auth/google/start', { request: params.get('request'), returnUrl: params.get('return') })).redirect)));
  for (const p of ['kakao', 'naver', 'discord', 'line', 'github']) {
    const btn = $(p);
    if (btn) btn.addEventListener('click', () => void action(async () => go((await api(`/auth/${p}/start`, { request: params.get('request'), returnUrl: params.get('return') })).redirect)));
  }
  if ($('passkey-login')) $('passkey-login').addEventListener('click', () => void action(passkeySignIn));
  if ($('passkey-add')) $('passkey-add').addEventListener('click', () => void action(passkeyRegister));
  if ($('tab-sub')) $('tab-sub').addEventListener('click', () => { selectedTab = 'subscription'; renderPlans(); });
  if ($('tab-topup')) $('tab-topup').addEventListener('click', () => { selectedTab = 'credits'; renderPlans(); });
  if ($('cur-krw')) $('cur-krw').addEventListener('click', () => { selectedCurrency = 'KRW'; currencyPicked = true; renderPlans(); });
  if ($('cur-usd')) $('cur-usd').addEventListener('click', () => { selectedCurrency = 'USD'; currencyPicked = true; renderPlans(); });
  if ($('billing-terms-btn')) {
    $('billing-terms-btn').addEventListener('click', () => {
      termsAccepted = !termsAccepted;
      $('billing-terms-btn').setAttribute('aria-checked', termsAccepted ? 'true' : 'false');
    });
  }
  if ($('adult-confirm-btn')) {
    $('adult-confirm-btn').addEventListener('click', () => {
      adultConfirmed = !adultConfirmed;
      $('adult-confirm-btn').setAttribute('aria-checked', adultConfirmed ? 'true' : 'false');
    });
  }
  if ($('adult-pass-btn')) {
    $('adult-pass-btn').addEventListener('click', () => void action(async () => {
      const started = await api('/api/identity/start', {});
      const PortOne = await loadPortOneSdk();
      const res = await PortOne.requestIdentityVerification({
        storeId: started.storeId,
        channelKey: started.channelKey,
        identityVerificationId: started.identityVerificationId,
        customer: started.customer,
      });
      if (res && res.code != null) {
        notice(res.message || copy[language].generic, true);
        return;
      }
      await api('/api/identity/complete', { identityVerificationId: started.identityVerificationId });
      await loadBilling();
      notice(copy[language].adultCompleted);
    }));
  }
  if ($('adult-overseas-form')) {
    $('adult-overseas-form').addEventListener('submit', event => {
      event.preventDefault();
      void action(async () => {
        await api('/api/identity/age-gate', {
          birthYear: Number($('birth-year').value),
          birthMonth: Number($('birth-month').value),
          birthDay: Number($('birth-day').value),
          confirmedAdult: adultConfirmed,
          countryHint: language === 'ko' ? 'KR' : 'GLOBAL',
        });
        await loadBilling();
        notice(copy[language].adultCompleted);
      });
    });
  }
  $('edit-name-btn').addEventListener('click', () => {
    $('name-input').value = state && state.user ? state.user.name : '';
    $('name-form').hidden = false;
    $('edit-name-btn').hidden = true;
    $('name-input').focus();
  });
  $('name-cancel').addEventListener('click', () => {
    $('name-form').hidden = true;
    $('edit-name-btn').hidden = false;
  });
  $('name-form').addEventListener('submit', event => {
    event.preventDefault();
    void action(async () => {
      const updated = await api('/api/profile', { name: $('name-input').value });
      state.user.name = updated.user.name;
      $('member-name').textContent = state.user.name;
      $('member-initial').textContent = initials(state.user.name);
      $('name-form').hidden = true;
      $('edit-name-btn').hidden = false;
      notice(copy[language].nameSaved);
    });
  });
  $('logout').addEventListener('click', () => void action(async () => {
    await api('/api/logout', {});
    challenge = null; resendAt = 0; $('code').value = '';
    $('email-form').hidden = false; $('code-form').hidden = true;
    await load(); notice(copy[language].loggedOut);
  }));
  $('continue').addEventListener('click', () => {
    const returnUrl = state && state.target ? state.target.returnUrl : '';
    location.assign(returnUrl || 'https://archerlab.dev/');
  });
  setInterval(() => { const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000)); $('resend').disabled = busy || remaining > 0; $('resend').textContent = copy[language].resend + (remaining ? ` (${remaining}s)` : ''); }, 1000);
  translate(); void action(async () => { await load(); if (params.get('error')) notice(copy[language][params.get('error')] || copy[language].generic, true); });
})();
