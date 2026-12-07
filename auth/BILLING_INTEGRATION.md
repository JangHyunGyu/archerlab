# ArcherLab Billing, Subscription & PortOne V2 Integration Guide

`archerlab-account`는 **PortOne V2(KRW 국내카드·간편결제 + USD 해외카드 + PASS 본인인증)** 기반 월간 구독(빌링키), 단건 크레딧 충전, 웹훅 검증, 성인 연령 확인 게이트를 모두 내장하고 있습니다.

## 1. 요금제 및 크레딧 구조 (`0005_subscriptions_and_identity.sql`)

- **전 언어·전 서비스 공용 재화**: 단위 표기를 `원`/`₩` 대신 `크레딧 / Credits`로 통일해 한국어/영어/일본어 등 모든 언어 페이지에서 1계정 잔액을 그대로 공유합니다.
- **월간 구독 (매월 리셋 · 30일 자동결제)**:
  - `sub_starter_krw` (4,900원) / `sub_starter_usd` ($3.99) → 월 **6,800 Credits** + 페르소나 4번 슬롯
  - `sub_plus_krw` (9,900원) / `sub_plus_usd` ($7.99) → 월 **15,000 Credits** + 전 서비스 Pro 번들(`karma`, `golf`, `webtoon`) + 페르소나 4번 슬롯
  - `sub_pro_krw` (19,900원) / `sub_pro_usd` ($15.99) → 월 **32,000 Credits** + 전 서비스 Pro 번들 + 페르소나 4·5번 슬롯
- **단건 충전 (영구 이월)**:
  - `credits_3000`/`_usd` (3,000원 / $2.49 → 3,000 Credits)
  - `credits_5000`/`_usd` (5,000원 / $3.99 → 5,300 Credits)
  - `credits_10000`/`_usd` (10,000원 / $7.99 → 11,000 Credits)
  - `credits_30000`/`_usd` (30,000원 / $22.99 → 34,500 Credits)
  - `credits_50000`/`_usd` (50,000원 / $37.99 → 60,000 Credits)
- **해외 통화 단위**: PortOne V2 ISO 4217 최소 단위 기준에 따라 USD 금액은 센트 정수(`399` = `$3.99`)로 저장·전달합니다.

## 2. 운영 안전 게이트 (`BILLING_MODE` & `BILLING_TEST_ALLOWLIST`)

라이브 유저에게 미완성 결제창이 노출되지 않도록 3단계 모드를 지원합니다:

- `BILLING_MODE = "off"` (`BILLING_CHECKOUT_ENABLED = "false"`): 기본 배포 상태. 카탈로그·내 구독·성인인증 UI 틀만 노출되고 결제·충전 호출은 `503`으로 차단됩니다.
- `BILLING_MODE = "test"` (`BILLING_CHECKOUT_ENABLED = "true"`): **`BILLING_TEST_ALLOWLIST`**(쉼표 구분 소문자 이메일 목록)에 포함된 운영자/PG 심사 계정에서만 PortOne V2 테스트 채널 결제가 동작하며, 일반 유저 화면에서는 계속 준비 중으로 잠깁니다.
- `BILLING_MODE = "live"` (`BILLING_CHECKOUT_ENABLED = "true"`): 전체 로그인 사용자에게 실결제가 개방됩니다.

## 3. PortOne V2 테스트 모드 → 실서비스 전환 절차

1. **PortOne V2 콘솔에서 웹훅 URL 등록**:
   - Endpoint: `https://account.archerlab.dev/api/billing/webhook/portone`
   - 구독 이벤트: `Transaction.Paid`, `Transaction.Cancelled`, `Transaction.Failed`, `BillingKey.Issued`, `BillingKey.Deleted`
2. **시크릿 등록 (`D:\workspace\archerlab\auth`에서 실행)**:
   ```powershell
   npx wrangler secret put PORTONE_STORE_ID
   npx wrangler secret put PORTONE_API_SECRET
   npx wrangler secret put PORTONE_WEBHOOK_SECRET
   npx wrangler secret put PORTONE_CHANNEL_KEY_KRW
   npx wrangler secret put PORTONE_CHANNEL_KEY_USD
   npx wrangler secret put PORTONE_BILLING_CHANNEL_KEY_KRW
   npx wrangler secret put PORTONE_BILLING_CHANNEL_KEY_USD
   npx wrangler secret put PORTONE_IDENTITY_CHANNEL_KEY
   ```
3. **테스트 모드 활성화 (`auth/wrangler.jsonc`)**:
   - `BILLING_PROVIDER = "portone"`
   - `BILLING_CHECKOUT_ENABLED = "true"`
   - `BILLING_MODE = "test"`
   - `BILLING_TEST_ALLOWLIST = "owner@gmail.com,pg-reviewer@portone.io"`
4. **PG 심사 통과 후 라이브 전환**:
   - PortOne 채널키를 실운영 채널키로 교체하고 `BILLING_MODE = "live"`로 변경 후 `npx wrangler deploy`.

## 4. 후속 연동 체크리스트 (`harem-room`)

월간 구독 크레딧의 매월 리셋 2버킷(구독 버킷 우선 차감 → 영구 버킷 차감)을 위해, `D:\workspace\harem` 작업 트리가 정리되면 `harem-room`의 `BillingService`에 `grantSubscriptionCredits(userId, orderId, amount, periodEndMs, provider)` RPC 및 2버킷 지갑 컬럼을 추가·배포하세요. (`archerlab-account`는 해당 RPC가 배포되기 전까지 구독 충전을 `503 subscription_credits_unavailable`로 안전 차단하며, 기존 단건 충전 `grantPaidCredits`와 100% 호환됩니다.)
