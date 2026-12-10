export const EDIT_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

const TOKEN_DOMAIN_CONTEXT = 'metrics3d-lead-edit-v1';
const DEFAULT_BASE_URL = 'https://www.3dscanmetrics.co.za';
const encoder = new TextEncoder();

async function deriveSigningKey(env) {
  const rawSecret = env?.EDIT_TOKEN_SECRET || env?.RESEND_API_KEY;
  if (typeof rawSecret !== 'string' || !rawSecret.trim()) {
    return null;
  }

  const rootKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(rawSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const derivedBytes = await crypto.subtle.sign(
    'HMAC',
    rootKey,
    encoder.encode(TOKEN_DOMAIN_CONTEXT)
  );

  return crypto.subtle.importKey(
    'raw',
    derivedBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function createEditToken(env, leadId, ttlSeconds = EDIT_TOKEN_TTL_SECONDS) {
  const id = typeof leadId === 'string' ? leadId.trim() : '';
  if (!id || !Number.isFinite(ttlSeconds)) {
    return null;
  }

  const key = await deriveSigningKey(env);
  if (!key) {
    return null;
  }

  const exp = Math.floor(Date.now() / 1000) + Math.floor(ttlSeconds);
  if (!Number.isSafeInteger(exp) || exp <= 0) {
    return null;
  }

  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(`${exp}.${id}`));
  const sigBase64Url = bytesToBase64Url(new Uint8Array(signature));
  return `${exp}.${sigBase64Url}`;
}

export async function verifyEditToken(env, leadId, token) {
  const id = typeof leadId === 'string' ? leadId.trim() : '';
  if (!id || typeof token !== 'string' || !token) {
    return { valid: false };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false };
  }

  const [expStr, sigStr] = parts;
  if (!/^\d+$/.test(expStr) || !/^[A-Za-z0-9_-]+$/.test(sigStr)) {
    return { valid: false };
  }

  const exp = Number(expStr);
  if (!Number.isSafeInteger(exp) || exp <= 0) {
    return { valid: false };
  }

  const sigBytes = base64UrlToBytes(sigStr);
  if (!sigBytes || sigBytes.length !== 32) {
    return { valid: false };
  }

  const key = await deriveSigningKey(env);
  if (!key) {
    return { valid: false };
  }

  const isSignatureValid = await crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    encoder.encode(`${exp}.${id}`)
  );
  if (!isSignatureValid) {
    return { valid: false };
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (exp <= nowSeconds) {
    return { valid: false, expired: true };
  }

  return { valid: true };
}

export async function buildEditUrl(env, leadId, baseUrl = DEFAULT_BASE_URL) {
  const id = typeof leadId === 'string' ? leadId.trim() : '';
  if (!id) {
    return null;
  }

  const token = await createEditToken(env, id);
  if (!token) {
    return null;
  }

  const origin = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  return `${origin}/contact?edit=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}#estimator`;
}

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]+$/.test(str)) {
    return null;
  }
  const base64 = str.replaceAll('-', '+').replaceAll('_', '/');
  const padLen = (4 - (base64.length % 4)) % 4;
  if (padLen === 3) {
    return null;
  }
  try {
    const binary = atob(base64 + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}
