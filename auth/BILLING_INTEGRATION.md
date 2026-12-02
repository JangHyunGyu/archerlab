# ArcherLab Pre-Payment & Per-Service Monetization Guide

`archerlab-account`와 `harem-room`은 실제 PG(Toss Payments / PortOne / Stripe 등) 연동 전 필요한 인증·주문·멱등성·이용권·크레딧 브리지·약관 동의 인프라를 모두 갖추고 있습니다.

## 1. 아키텍처 요약

1. **브라우저 ↔ `sessions.archerlab.dev/<service>/_account/*`**:
   - 모든 등록 서브도메인은 `archerlab-session.js`로 중앙 세션을 동기화하고 `POST /_account/token`으로 단기 JWT(15분, `aud=<service>`)를 발급받습니다.
   - `window.archerlabAccount.getSessionToken()` 호출 시 메모리에 캐시된 유효 토큰을 반환하며 로그아웃·세션 만료 시 즉시 폐기됩니다.
2. **서비스 Worker / Pages Function ↔ `archerlab-account#AccountService` (Service Binding)**:
   - 각 서비스 백엔드 `wrangler.toml` / `wrangler.jsonc`에 아래 바인딩을 추가합니다:
     ```jsonc
     { "binding": "ACCOUNT_AUTH", "service": "archerlab-account", "entrypoint": "AccountService" }
     ```
   - `auth/sdk/server-verify.js`의 `verifyArcherLabRequest(request, env, '<service>')` 또는 `requireArcherLabEntitlement(request, env, '<service>', '<feature>')`를 호출하면:
     - JWT 서명(`SESSION_SECRET`) 및 `aud === '<service>'` 검증
     - D1 `sessions` 테이블에서 중앙 세션 생존 여부 실시간 확인(로그아웃 즉시 차단)
     - `user_entitlements` 테이블에서 활성 유료 이용권 목록 조회
3. **주문·웹훅·크레딧 충전 브리지 (`archerlab-account` ↔ `harem-room#BillingService`)**:
   - `products`: 공용 크레딧(`shared`, `credits_1000`/`5000`/`10000`) 및 서비스별 이용권(`karma_pro_30d`, `golf_pro_30d`, `webtoon_pass_30d` — 유료화 오픈 전 `active=0`)
   - `billing_orders` + `billing_consents`: 서버 가격 고정, `idempotency_key` 중복 결제 방지, 약관 버전(`2026-12-02`) 동의 이력 저장
   - `payment_webhook_events`: `(provider, event_id)` 복합 PK로 웹훅 재전송 멱등 처리
   - `credit_fulfillments` + `harem-room#BillingService`:
     - `grantPaidCredits(userId, orderId, amount, provider)` → `purchase:<orderId>` 고유 키로 1회만 크레딧 지급
     - `revokePaidCredits(userId, orderId, amount, reason)` → 미사용 잔액 확인 후 `purchase_refund:<orderId>` 차감(기사용 시 `ALREADY_SPENT` 차단, 음수 전환 방지)

## 2. 실제 PG 연동 시 남은 3단계 작업

현재 `BILLING_CHECKOUT_ENABLED = "false"` / `BILLING_PROVIDER = "none"` 상태라 주문 생성 이후 실제 결제 승인·웹훅 엔드포인트는 안전하게 `503`으로 잠겨 있습니다.

PG 계약을 마친 뒤 아래 3가지만 추가하면 즉시 유료 결제가 열립니다:

1. **`auth/src/payment-adapter.js`에 실 PG 어댑터 구현**:
   - 예: Toss Payments (`confirmPayment`: `POST https://api.tosspayments.com/v1/payments/confirm`, `verifyWebhook`: 시크릿 서명 검증) 또는 PortOne V2 / Stripe.
   - `getPaymentAdapter(env)`에서 `env.BILLING_PROVIDER` 분기 추가.
2. **시크릿 및 환경 변수 활성화 (`auth/wrangler.jsonc`)**:
   - `npx wrangler secret put PG_SECRET_KEY` / `PG_WEBHOOK_SECRET` 등록
   - `BILLING_PROVIDER = "toss"` (또는 `"portone"` / `"stripe"`), `BILLING_CHECKOUT_ENABLED = "true"` 변경
3. **서비스별 유료 상품 활성화 및 체크아웃 UI 연결**:
   - D1 `archerlab-account`의 `products`에서 개시할 상품 `active = 1` 설정
   - `account.archerlab.dev/account` 또는 각 서비스 결제 버튼에서 `POST /api/billing/orders` → PG SDK 결제창 호출 → `POST /api/billing/confirm` 연결
