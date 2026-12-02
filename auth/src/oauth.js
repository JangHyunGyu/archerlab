import { ACCOUNT } from './services.js';
import { HttpError, boundedText, email } from './security.js';

/** @typedef {'kakao' | 'naver' | 'github' | 'discord' | 'line'} ExtraOAuthProvider */

/**
 * @typedef {{
 *   KAKAO_CLIENT_ID?: string,
 *   KAKAO_CLIENT_SECRET?: string,
 *   NAVER_CLIENT_ID?: string,
 *   NAVER_CLIENT_SECRET?: string,
 *   GITHUB_CLIENT_ID?: string,
 *   GITHUB_CLIENT_SECRET?: string,
 *   DISCORD_CLIENT_ID?: string,
 *   DISCORD_CLIENT_SECRET?: string,
 *   LINE_CLIENT_ID?: string,
 *   LINE_CLIENT_SECRET?: string
 * }} OAuthEnv
 */

const CONFIGS = {
  kakao: {
    authUrl: 'https://kauth.kakao.com/oauth/authorize',
    tokenUrl: 'https://kauth.kakao.com/oauth/token',
    scope: 'profile_nickname account_email',
  },
  naver: {
    authUrl: 'https://nid.naver.com/oauth2.0/authorize',
    tokenUrl: 'https://nid.naver.com/oauth2.0/token',
    scope: '',
  },
  github: {
    authUrl: 'https://github.com/login/oauth/authorize',
    tokenUrl: 'https://github.com/login/oauth/access_token',
    scope: 'read:user user:email',
  },
  discord: {
    authUrl: 'https://discord.com/oauth2/authorize',
    tokenUrl: 'https://discord.com/api/oauth2/token',
    scope: 'identify email',
  },
  line: {
    authUrl: 'https://access.line.me/oauth2/v2.1/authorize',
    tokenUrl: 'https://api.line.me/oauth2/v2.1/token',
    scope: 'profile openid email',
  },
};

/** @param {unknown} raw */
function safeEmail(raw) {
  try {
    return email(raw);
  } catch (err) {
    if (err instanceof HttpError && err.message === 'invalid_email') {
      throw new HttpError(400, 'oauth_email_required');
    }
    throw err;
  }
}

/** @param {OAuthEnv} env @param {ExtraOAuthProvider} provider */
export function oauthCredentials(env, provider) {
  if (provider === 'kakao') {
    return { id: env.KAKAO_CLIENT_ID || '', secret: env.KAKAO_CLIENT_SECRET || '' };
  }
  if (provider === 'naver') {
    return { id: env.NAVER_CLIENT_ID || '', secret: env.NAVER_CLIENT_SECRET || '' };
  }
  if (provider === 'discord') {
    return { id: env.DISCORD_CLIENT_ID || '', secret: env.DISCORD_CLIENT_SECRET || '' };
  }
  if (provider === 'line') {
    return { id: env.LINE_CLIENT_ID || '', secret: env.LINE_CLIENT_SECRET || '' };
  }
  return { id: env.GITHUB_CLIENT_ID || '', secret: env.GITHUB_CLIENT_SECRET || '' };
}

/** @param {OAuthEnv} env @param {ExtraOAuthProvider} provider */
export function oauthEnabled(env, provider) {
  const { id, secret } = oauthCredentials(env, provider);
  return Boolean(id && secret);
}

/** @param {OAuthEnv} env @param {ExtraOAuthProvider} provider @param {string} state @param {string} [nonce] */
export function buildOAuthAuthorizeUrl(env, provider, state, nonce = '') {
  if (!oauthEnabled(env, provider)) throw new HttpError(503, `${provider}_unavailable`);
  const { id } = oauthCredentials(env, provider);
  const cfg = CONFIGS[provider];
  const url = new URL(cfg.authUrl);
  url.searchParams.set('client_id', id);
  url.searchParams.set('redirect_uri', `${ACCOUNT}/auth/${provider}/callback`);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('state', state);
  if (cfg.scope) url.searchParams.set('scope', cfg.scope);
  if (provider === 'line' && nonce) url.searchParams.set('nonce', nonce);
  return url.href;
}

/**
 * @param {OAuthEnv} env
 * @param {ExtraOAuthProvider} provider
 * @param {string} code
 * @param {string} state
 * @param {string} [nonce]
 * @param {typeof fetch} [fetcher]
 */
export async function exchangeOAuthIdentity(env, provider, code, state, nonce = '', fetcher = fetch) {
  if (!oauthEnabled(env, provider)) throw new HttpError(503, `${provider}_unavailable`);
  const { id, secret } = oauthCredentials(env, provider);
  const cfg = CONFIGS[provider];

  const params = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: id,
    client_secret: secret,
    redirect_uri: `${ACCOUNT}/auth/${provider}/callback`,
    code,
  });
  if (provider === 'naver') params.set('state', state);

  const tokenRes = await fetcher(cfg.tokenUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(10000),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: params,
  });
  if (!tokenRes.ok) throw new HttpError(400, `${provider}_invalid`);
  /** @type {Record<string, unknown>} */
  const tokenData = JSON.parse(await boundedText(tokenRes, 32768));

  if (provider === 'line') {
    const idToken = typeof tokenData.id_token === 'string' ? tokenData.id_token : '';
    if (!idToken) throw new HttpError(400, 'line_invalid');
    const verifyParams = new URLSearchParams({ id_token: idToken, client_id: id });
    if (nonce) verifyParams.set('nonce', nonce);
    const verifyRes = await fetcher('https://api.line.me/oauth2/v2.1/verify', {
      method: 'POST',
      signal: AbortSignal.timeout(10000),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: verifyParams,
    });
    if (!verifyRes.ok) throw new HttpError(400, 'line_invalid');
    /** @type {any} */
    const verified = JSON.parse(await boundedText(verifyRes, 32768));
    if (
      verified?.iss !== 'https://access.line.me' ||
      String(verified?.aud || '') !== id ||
      (nonce && verified?.nonce !== nonce) ||
      typeof verified?.sub !== 'string' ||
      !verified.sub
    ) {
      throw new HttpError(400, 'line_invalid');
    }
    if (typeof verified?.email !== 'string' || !verified.email) {
      throw new HttpError(400, 'oauth_email_required');
    }
    const cleanEmail = safeEmail(verified.email);
    const localPart = cleanEmail.split('@')[0];
    const rawName = typeof verified.name === 'string' ? verified.name.trim() : '';
    return {
      provider: /** @type {'line'} */ ('line'),
      subject: verified.sub,
      email: cleanEmail,
      name: (rawName || localPart).slice(0, 80),
      authoritative: false,
    };
  }

  const accessToken = typeof tokenData.access_token === 'string' ? tokenData.access_token : '';
  if (!accessToken) throw new HttpError(400, `${provider}_invalid`);

  if (provider === 'discord') {
    const profileRes = await fetcher('https://discord.com/api/users/@me', {
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!profileRes.ok) throw new HttpError(400, 'discord_invalid');
    /** @type {any} */
    const profile = JSON.parse(await boundedText(profileRes, 32768));
    const subject = profile?.id !== undefined && profile?.id !== null ? String(profile.id) : '';
    if (!subject || profile?.verified !== true || typeof profile?.email !== 'string' || !profile.email) {
      throw new HttpError(400, 'oauth_email_required');
    }
    const cleanEmail = safeEmail(profile.email);
    const localPart = cleanEmail.split('@')[0];
    const rawName = String(profile.global_name || profile.username || localPart).trim();
    return {
      provider: /** @type {'discord'} */ ('discord'),
      subject,
      email: cleanEmail,
      name: (rawName || localPart).slice(0, 80),
      authoritative: false,
    };
  }

  if (provider === 'kakao') {
    const profileRes = await fetcher('https://kapi.kakao.com/v2/user/me', {
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!profileRes.ok) throw new HttpError(400, 'kakao_invalid');
    /** @type {any} */
    const profile = JSON.parse(await boundedText(profileRes, 32768));
    const subject = profile?.id !== undefined && profile?.id !== null ? String(profile.id) : '';
    const acct = profile?.kakao_account || {};
    if (!subject || !acct.email || acct.is_email_valid === false || acct.is_email_verified !== true) {
      throw new HttpError(400, 'oauth_email_required');
    }
    const cleanEmail = safeEmail(acct.email);
    const rawName = String(acct.profile?.nickname || cleanEmail.split('@')[0]).trim();
    return {
      provider: /** @type {'kakao'} */ ('kakao'),
      subject,
      email: cleanEmail,
      name: (rawName || cleanEmail.split('@')[0]).slice(0, 80),
      authoritative: cleanEmail.endsWith('@kakao.com') || cleanEmail.endsWith('@daum.net') || cleanEmail.endsWith('@hanmail.net'),
    };
  }

  if (provider === 'naver') {
    const profileRes = await fetcher('https://openapi.naver.com/v1/nid/me', {
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
    });
    if (!profileRes.ok) throw new HttpError(400, 'naver_invalid');
    /** @type {any} */
    const payload = JSON.parse(await boundedText(profileRes, 32768));
    const info = payload?.response;
    if (payload?.resultcode !== '00' || !info?.id || !info?.email) {
      throw new HttpError(400, 'oauth_email_required');
    }
    const cleanEmail = safeEmail(info.email);
    const rawName = String(info.nickname || info.name || cleanEmail.split('@')[0]).trim();
    return {
      provider: /** @type {'naver'} */ ('naver'),
      subject: String(info.id),
      email: cleanEmail,
      name: (rawName || cleanEmail.split('@')[0]).slice(0, 80),
      authoritative: cleanEmail.endsWith('@naver.com'),
    };
  }

  // GitHub
  const ghHeaders = {
    Authorization: `Bearer ${accessToken}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'ArcherLab-Account',
  };
  const [userRes, emailsRes] = await Promise.all([
    fetcher('https://api.github.com/user', { signal: AbortSignal.timeout(10000), headers: ghHeaders }),
    fetcher('https://api.github.com/user/emails', { signal: AbortSignal.timeout(10000), headers: ghHeaders }),
  ]);
  if (!userRes.ok || !emailsRes.ok) throw new HttpError(400, 'github_invalid');
  /** @type {any} */
  const ghUser = JSON.parse(await boundedText(userRes, 32768));
  /** @type {Array<{ email?: string, primary?: boolean, verified?: boolean }>} */
  const ghEmails = JSON.parse(await boundedText(emailsRes, 32768));
  if (!ghUser?.id || !Array.isArray(ghEmails)) throw new HttpError(400, 'github_invalid');
  const candidates = ghEmails.filter(item => item && item.verified === true && typeof item.email === 'string');
  candidates.sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)));
  let cleanEmail = '';
  for (const item of candidates) {
    try { cleanEmail = email(item.email); break; } catch { /* skip non-whitelisted domain */ }
  }
  if (!cleanEmail) throw new HttpError(400, 'oauth_email_required');
  const rawName = String(ghUser.name || ghUser.login || cleanEmail.split('@')[0]).trim();
  return {
    provider: /** @type {'github'} */ ('github'),
    subject: String(ghUser.id),
    email: cleanEmail,
    name: (rawName || cleanEmail.split('@')[0]).slice(0, 80),
    authoritative: false,
  };
}
