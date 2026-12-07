import { SignJWT, jwtVerify } from 'jose';
import { ACCOUNT } from './services.js';
import { HttpError } from './security.js';
import { getUserEntitlements } from './billing.js';

const encoder = new TextEncoder();

/** @param {string} secret */
async function serviceSigningKey(secret) {
  if (!secret || secret.length < 32) throw new HttpError(503, 'setup_required');
  const raw = await crypto.subtle.digest('SHA-256', encoder.encode(`${secret}|service-token-v1`));
  return new Uint8Array(raw);
}

/**
 * 발급: 서비스 백엔드 검증용 단기(기본 15분) JWT 토큰 생성
 * @param {string} secret
 * @param {{ user: { id: string, name: string }, serviceKey: string, sessionHash: string, entitlements?: Array<{ service_key: string, feature_key: string }>, ttlSeconds?: number }} options
 */
export async function issueServiceToken(secret, { user, serviceKey, sessionHash, entitlements = [], ttlSeconds = 900 }) {
  const key = await serviceSigningKey(secret);
  const nowSec = Math.floor(Date.now() / 1000);
  const expiresAt = nowSec + ttlSeconds;
  const ent = entitlements
    .filter(item => item && (item.service_key === serviceKey || item.service_key === 'shared'))
    .map(item => `${item.service_key}:${item.feature_key}`);
  const token = await new SignJWT({
    name: String(user.name || '').slice(0, 80),
    sid: String(sessionHash || '').slice(0, 24),
    ent,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(ACCOUNT)
    .setAudience(serviceKey)
    .setSubject(user.id)
    .setIssuedAt(nowSec)
    .setExpirationTime(expiresAt)
    .sign(key);
  return { token, expiresAt };
}

/**
 * 검증: 서비스 토큰 서명·만료·중앙 세션 생존 여부·이용권 실시간 조회
 * @param {string} secret
 * @param {D1DatabaseSession} db
 * @param {string} token
 * @param {string} [expectedService]
 */
export async function verifyServiceToken(secret, db, token, expectedService = '') {
  if (typeof token !== 'string' || !token || token.length > 4096) {
    return { valid: false, reason: 'invalid_token' };
  }
  const key = await serviceSigningKey(secret);
  let payload;
  try {
    const verified = await jwtVerify(token, key, {
      issuer: ACCOUNT,
      ...(expectedService ? { audience: expectedService } : {}),
      algorithms: ['HS256'],
      clockTolerance: 5,
      requiredClaims: ['sub', 'aud', 'exp', 'iat'],
    });
    payload = verified.payload;
  } catch {
    return { valid: false, reason: 'invalid_token' };
  }
  const userId = typeof payload.sub === 'string' ? payload.sub : '';
  const sidPrefix = typeof payload.sid === 'string' ? payload.sid : '';
  const audience = typeof payload.aud === 'string' ? payload.aud : (Array.isArray(payload.aud) ? String(payload.aud[0] || '') : '');
  if (!userId || !/^[0-9a-f]{24}$/.test(sidPrefix) || !audience) {
    return { valid: false, reason: 'invalid_claims' };
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const activeSession = await db.prepare(
    `SELECT s.user_id, u.email, u.name, u.adult_verified_until FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.user_id = ? AND s.origin = ? AND s.parent_hash IS NULL
       AND s.expires_at > ? AND substr(s.hash, 1, 24) = ?
     LIMIT 1`
  ).bind(userId, ACCOUNT, nowSec, sidPrefix).first();
  if (!activeSession) {
    return { valid: false, reason: 'session_revoked' };
  }
  const entitlements = await getUserEntitlements(db, userId, audience, nowSec);
  const adultVerified = Boolean(activeSession.adult_verified_until && Number(activeSession.adult_verified_until) > nowSec);
  return {
    valid: true,
    user: {
      id: String(activeSession.user_id),
      email: String(activeSession.email),
      name: String(activeSession.name),
    },
    service: audience,
    entitlements,
    adultVerified,
  };
}
