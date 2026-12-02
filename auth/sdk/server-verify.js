/**
 * ArcherLab 서버 측 세션·유료 이용권 검증 SDK
 *
 * 각 서비스 Worker / Pages Function에서 `ACCOUNT_AUTH` 서비스 바인딩
 * (`{ "binding": "ACCOUNT_AUTH", "service": "archerlab-account", "entrypoint": "AccountService" }`)
 * 을 연결한 뒤, 프론트의 `await window.archerlabAccount.getSessionToken()` 으로 받은
 * Bearer 토큰을 이 헬퍼에 전달해 검증한다.
 */

/**
 * Authorization: Bearer <token> 헤더에서 토큰 추출 후 중앙 계정 서버 RPC로 검증
 * @param {Request} request
 * @param {{ ACCOUNT_AUTH?: { verifyServiceToken: (token: string, serviceKey?: string) => Promise<any> } }} env
 * @param {string} serviceKey - 예: 'karma', 'golf', 'webtoon', 'game'
 */
export async function verifyArcherLabRequest(request, env, serviceKey) {
  if (!env || !env.ACCOUNT_AUTH || typeof env.ACCOUNT_AUTH.verifyServiceToken !== 'function') {
    return { valid: false, reason: 'account_binding_missing' };
  }
  const auth = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  if (!match) return { valid: false, reason: 'missing_token' };
  const token = match[1].trim();
  if (!token || token.length > 4096) return { valid: false, reason: 'invalid_token' };
  return env.ACCOUNT_AUTH.verifyServiceToken(token, serviceKey);
}

/**
 * 특정 서비스 기능(featureKey) 이용권 보유 여부 검사
 * @param {Request} request
 * @param {{ ACCOUNT_AUTH?: { verifyServiceToken: (token: string, serviceKey?: string) => Promise<any> } }} env
 * @param {string} serviceKey
 * @param {string} featureKey
 */
export async function requireArcherLabEntitlement(request, env, serviceKey, featureKey) {
  const verified = await verifyArcherLabRequest(request, env, serviceKey);
  if (!verified || verified.valid !== true) {
    return { ok: false, status: 401, reason: (verified && verified.reason) || 'unauthorized' };
  }
  const list = Array.isArray(verified.entitlements) ? verified.entitlements : [];
  const hit = list.some(item => item && item.feature_key === featureKey && (item.service_key === serviceKey || item.service_key === 'shared'));
  if (!hit) {
    return { ok: false, status: 403, reason: 'entitlement_required', user: verified.user };
  }
  return { ok: true, status: 200, user: verified.user, entitlements: list };
}
