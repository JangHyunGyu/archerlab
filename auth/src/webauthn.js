import { HttpError } from './security.js';

export const RP_ID = 'account.archerlab.dev';
export const RP_NAME = 'ArcherLab';
export const ORIGIN = 'https://account.archerlab.dev';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });

/** @param {Uint8Array | ArrayBuffer} input */
export function b64uEncode(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** @param {string} value */
export function b64uDecode(value) {
  if (typeof value !== 'string' || !value || value.length > 32768 || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) {
    throw new HttpError(400, 'passkey_invalid');
  }
  const padLen = (4 - (value.length % 4)) % 4;
  const base64 = value.replaceAll('-', '+').replaceAll('_', '/') + '='.repeat(padLen);
  let bin;
  try { bin = atob(base64); } catch { throw new HttpError(400, 'passkey_invalid'); }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** @param {Uint8Array} a @param {Uint8Array} b */
export function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** @param {Uint8Array} bytes @param {number} [offset] @returns {{ value: unknown, next: number }} */
export function decodeCbor(bytes, offset = 0, depth = 0) {
  if (depth > 12 || offset >= bytes.length) throw new HttpError(400, 'passkey_invalid');
  const head = bytes[offset++];
  const mt = head >> 5;
  const ai = head & 0x1f;

  /** @param {number} info */
  const readCount = info => {
    if (info < 24) return info;
    if (info === 24) {
      if (offset + 1 > bytes.length) throw new HttpError(400, 'passkey_invalid');
      return bytes[offset++];
    }
    if (info === 25) {
      if (offset + 2 > bytes.length) throw new HttpError(400, 'passkey_invalid');
      const v = (bytes[offset] << 8) | bytes[offset + 1];
      offset += 2;
      return v;
    }
    if (info === 26) {
      if (offset + 4 > bytes.length) throw new HttpError(400, 'passkey_invalid');
      const v = ((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
      offset += 4;
      return v;
    }
    if (info === 27) {
      if (offset + 8 > bytes.length) throw new HttpError(400, 'passkey_invalid');
      let v = 0n;
      for (let i = 0; i < 8; i++) v = (v << 8n) | BigInt(bytes[offset++]);
      if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new HttpError(400, 'passkey_invalid');
      return Number(v);
    }
    throw new HttpError(400, 'passkey_invalid');
  };

  if (mt === 0) return { value: readCount(ai), next: offset };
  if (mt === 1) return { value: -1 - readCount(ai), next: offset };
  if (mt === 2) {
    const len = readCount(ai);
    if (offset + len > bytes.length) throw new HttpError(400, 'passkey_invalid');
    return { value: bytes.slice(offset, offset + len), next: offset + len };
  }
  if (mt === 3) {
    const len = readCount(ai);
    if (offset + len > bytes.length) throw new HttpError(400, 'passkey_invalid');
    return { value: decoder.decode(bytes.slice(offset, offset + len)), next: offset + len };
  }
  if (mt === 4) {
    const len = readCount(ai);
    if (len > 1024) throw new HttpError(400, 'passkey_invalid');
    /** @type {unknown[]} */
    const arr = [];
    for (let i = 0; i < len; i++) {
      const item = decodeCbor(bytes, offset, depth + 1);
      arr.push(item.value);
      offset = item.next;
    }
    return { value: arr, next: offset };
  }
  if (mt === 5) {
    const len = readCount(ai);
    if (len > 1024) throw new HttpError(400, 'passkey_invalid');
    const map = new Map();
    for (let i = 0; i < len; i++) {
      const k = decodeCbor(bytes, offset, depth + 1);
      const v = decodeCbor(bytes, k.next, depth + 1);
      map.set(k.value, v.value);
      offset = v.next;
    }
    return { value: map, next: offset };
  }
  if (mt === 6) {
    readCount(ai);
    return decodeCbor(bytes, offset, depth + 1);
  }
  if (mt === 7) {
    if (ai === 20) return { value: false, next: offset };
    if (ai === 21) return { value: true, next: offset };
    if (ai === 22) return { value: null, next: offset };
    if (ai === 23) return { value: undefined, next: offset };
    if (ai === 25) { offset += 2; return { value: 0, next: offset }; }
    if (ai === 26) { offset += 4; return { value: 0, next: offset }; }
    if (ai === 27) { offset += 8; return { value: 0, next: offset }; }
  }
  throw new HttpError(400, 'passkey_invalid');
}

/** @param {Map<unknown, unknown>} cose */
function coseToJwk(cose) {
  if (!(cose instanceof Map)) throw new HttpError(400, 'passkey_invalid');
  const kty = cose.get(1);
  const alg = cose.get(3);
  if (kty === 2 && alg === -7 && cose.get(-1) === 1) {
    const x = cose.get(-2);
    const y = cose.get(-3);
    if (!(x instanceof Uint8Array) || !(y instanceof Uint8Array) || x.length !== 32 || y.length !== 32) {
      throw new HttpError(400, 'passkey_invalid');
    }
    return { alg: -7, jwk: { kty: 'EC', crv: 'P-256', x: b64uEncode(x), y: b64uEncode(y), ext: true } };
  }
  if (kty === 3 && alg === -257) {
    const n = cose.get(-1);
    const e = cose.get(-2);
    if (!(n instanceof Uint8Array) || !(e instanceof Uint8Array) || n.length < 128 || e.length < 1) {
      throw new HttpError(400, 'passkey_invalid');
    }
    return { alg: -257, jwk: { kty: 'RSA', n: b64uEncode(n), e: b64uEncode(e), ext: true } };
  }
  throw new HttpError(400, 'passkey_unsupported');
}

/** @param {Uint8Array} der */
export function derToP1363(der) {
  let pos = 0;
  if (der[pos++] !== 0x30) throw new HttpError(401, 'passkey_invalid');
  let seqLen = der[pos++];
  if (seqLen & 0x80) {
    const count = seqLen & 0x7f;
    if (count === 0 || count > 2 || pos + count > der.length) throw new HttpError(401, 'passkey_invalid');
    seqLen = 0;
    for (let i = 0; i < count; i++) seqLen = (seqLen << 8) | der[pos++];
  }
  if (pos + seqLen !== der.length) throw new HttpError(401, 'passkey_invalid');

  const readInt = () => {
    if (der[pos++] !== 0x02) throw new HttpError(401, 'passkey_invalid');
    const len = der[pos++];
    if (!len || pos + len > der.length) throw new HttpError(401, 'passkey_invalid');
    let slice = der.slice(pos, pos + len);
    pos += len;
    while (slice.length > 32 && slice[0] === 0) slice = slice.slice(1);
    if (slice.length > 32) throw new HttpError(401, 'passkey_invalid');
    const out = new Uint8Array(32);
    out.set(slice, 32 - slice.length);
    return out;
  };

  const r = readInt();
  const s = readInt();
  if (pos !== der.length) throw new HttpError(401, 'passkey_invalid');
  const raw = new Uint8Array(64);
  raw.set(r, 0);
  raw.set(s, 32);
  return raw;
}

/** @param {Uint8Array} bytes @param {boolean} requireAttested */
export function parseAuthData(bytes, requireAttested) {
  if (bytes.length < 37) throw new HttpError(400, 'passkey_invalid');
  const rpIdHash = bytes.slice(0, 32);
  const flags = bytes[32];
  const signCount = ((bytes[33] << 24) >>> 0) + (bytes[34] << 16) + (bytes[35] << 8) + bytes[36];
  if (!requireAttested) return { rpIdHash, flags, signCount, credentialId: null, cose: null };
  if (!(flags & 0x40) || bytes.length < 55) throw new HttpError(400, 'passkey_invalid');
  const credLen = (bytes[53] << 8) | bytes[54];
  const credStart = 55;
  const credEnd = credStart + credLen;
  if (!credLen || credEnd >= bytes.length) throw new HttpError(400, 'passkey_invalid');
  const credentialId = bytes.slice(credStart, credEnd);
  const { value: cose } = decodeCbor(bytes, credEnd);
  if (!(cose instanceof Map)) throw new HttpError(400, 'passkey_invalid');
  return { rpIdHash, flags, signCount, credentialId, cose };
}

/** @param {string} clientDataB64u @param {string} expectedType @param {string} expectedChallenge */
function verifyClientData(clientDataB64u, expectedType, expectedChallenge) {
  const bytes = b64uDecode(clientDataB64u);
  /** @type {Record<string, unknown>} */
  let data;
  try {
    data = JSON.parse(decoder.decode(bytes));
  } catch {
    throw new HttpError(400, 'passkey_invalid');
  }
  if (data.type !== expectedType || data.challenge !== expectedChallenge || data.origin !== ORIGIN) {
    throw new HttpError(400, 'passkey_invalid');
  }
  if (data.crossOrigin === true) throw new HttpError(400, 'passkey_invalid');
  return bytes;
}

/** @param {JsonWebKey} jwk @param {number} alg */
async function importVerifyKey(jwk, alg) {
  if (alg === -7) {
    return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  }
  if (alg === -257) {
    return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  }
  throw new HttpError(400, 'passkey_unsupported');
}

/**
 * @param {{
 *   expectedChallenge: string,
 *   clientDataJSON: string,
 *   attestationObject: string,
 *   rawId: string
 * }} params
 */
export async function verifyRegistration({ expectedChallenge, clientDataJSON, attestationObject, rawId }) {
  verifyClientData(clientDataJSON, 'webauthn.create', expectedChallenge);
  const attBytes = b64uDecode(attestationObject);
  const { value: att } = decodeCbor(attBytes, 0);
  if (!(att instanceof Map)) throw new HttpError(400, 'passkey_invalid');
  const authData = att.get('authData');
  if (!(authData instanceof Uint8Array)) throw new HttpError(400, 'passkey_invalid');

  const parsed = parseAuthData(authData, true);
  const expectedRpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(RP_ID)));
  if (!timingSafeEqual(parsed.rpIdHash, expectedRpHash)) throw new HttpError(400, 'passkey_invalid');
  if (!(parsed.flags & 0x01) || !parsed.credentialId || !parsed.cose) throw new HttpError(400, 'passkey_invalid');
  if (b64uEncode(parsed.credentialId) !== rawId) throw new HttpError(400, 'passkey_invalid');

  const { alg, jwk } = coseToJwk(parsed.cose);
  try {
    await importVerifyKey(jwk, alg);
  } catch {
    throw new HttpError(400, 'passkey_unsupported');
  }
  return {
    credentialId: rawId,
    publicKeyJwk: JSON.stringify(jwk),
    alg,
    counter: parsed.signCount,
  };
}

/**
 * @param {{
 *   expectedChallenge: string,
 *   clientDataJSON: string,
 *   authenticatorData: string,
 *   signature: string,
 *   storedPublicKeyJwk: string,
 *   storedAlg: number,
 *   storedCounter: number
 * }} params
 */
export async function verifyAuthentication({
  expectedChallenge, clientDataJSON, authenticatorData, signature, storedPublicKeyJwk, storedAlg, storedCounter
}) {
  const clientBytes = verifyClientData(clientDataJSON, 'webauthn.get', expectedChallenge);
  const authBytes = b64uDecode(authenticatorData);
  const sigBytes = b64uDecode(signature);
  const parsed = parseAuthData(authBytes, false);

  const expectedRpHash = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(RP_ID)));
  if (!timingSafeEqual(parsed.rpIdHash, expectedRpHash)) throw new HttpError(401, 'passkey_invalid');
  if (!(parsed.flags & 0x01)) throw new HttpError(401, 'passkey_invalid');
  // Synced cloud passkeys keep counter=0 across devices; only reject counter regressions when non-zero.
  if ((storedCounter > 0 || parsed.signCount > 0) && parsed.signCount <= storedCounter) {
    throw new HttpError(401, 'passkey_invalid');
  }

  const clientHash = new Uint8Array(await crypto.subtle.digest('SHA-256', clientBytes));
  const signedData = new Uint8Array(authBytes.length + clientHash.length);
  signedData.set(authBytes, 0);
  signedData.set(clientHash, authBytes.length);

  /** @type {JsonWebKey} */
  let jwk;
  try { jwk = JSON.parse(storedPublicKeyJwk); } catch { throw new HttpError(401, 'passkey_invalid'); }
  const key = await importVerifyKey(jwk, storedAlg);

  let ok = false;
  if (storedAlg === -7) {
    const rawSig = derToP1363(sigBytes);
    ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, rawSig, signedData);
  } else if (storedAlg === -257) {
    ok = await crypto.subtle.verify({ name: 'RSASSA-PKCS1-v1_5' }, key, sigBytes, signedData);
  }
  if (!ok) throw new HttpError(401, 'passkey_invalid');
  return { newCounter: parsed.signCount };
}
