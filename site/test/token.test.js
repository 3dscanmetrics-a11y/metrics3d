import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EDIT_TOKEN_TTL_SECONDS,
  createEditToken,
  verifyEditToken,
  buildEditUrl,
} from '../src/token.js';

const ENV_PRIMARY = { EDIT_TOKEN_SECRET: 'super-secret-edit-key-32-bytes-minimum' };
const ENV_FALLBACK = { RESEND_API_KEY: 're_live_fallback_secret_key_value' };

test('EDIT_TOKEN_TTL_SECONDS is 7 days', () => {
  assert.equal(EDIT_TOKEN_TTL_SECONDS, 7 * 24 * 60 * 60);
});

test('createEditToken and verifyEditToken round-trip with EDIT_TOKEN_SECRET and RESEND_API_KEY fallback', async () => {
  const leadId = '9f8e7d6c-1234-4abc-9def-0123456789ab';

  const token = await createEditToken(ENV_PRIMARY, leadId);
  assert.ok(token, 'Expected token string');
  assert.match(token, /^\d+\.[A-Za-z0-9_-]+$/);

  const verified = await verifyEditToken(ENV_PRIMARY, leadId, token);
  assert.deepEqual(verified, { valid: true });

  const fallbackToken = await createEditToken(ENV_FALLBACK, leadId);
  assert.ok(fallbackToken);
  assert.deepEqual(await verifyEditToken(ENV_FALLBACK, leadId, fallbackToken), { valid: true });

  // EDIT_TOKEN_SECRET takes precedence over RESEND_API_KEY when both are set
  const bothEnv = { ...ENV_PRIMARY, ...ENV_FALLBACK };
  const bothToken = await createEditToken(bothEnv, leadId);
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, leadId, bothToken), { valid: true });
  assert.deepEqual(await verifyEditToken(ENV_FALLBACK, leadId, bothToken), { valid: false });
});

test('verifyEditToken rejects tampered signature, tampered expiry, and wrong leadId', async () => {
  const leadId = 'lead-abc-123';
  const token = await createEditToken(ENV_PRIMARY, leadId);
  assert.ok(token);

  const [exp, sig] = token.split('.');
  const flippedChar = sig[0] === 'A' ? 'B' : 'A';
  const tamperedSig = `${exp}.${flippedChar}${sig.slice(1)}`;
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, leadId, tamperedSig), { valid: false });

  const tamperedExp = `${Number(exp) + 60}.${sig}`;
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, leadId, tamperedExp), { valid: false });

  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, 'lead-different-999', token), { valid: false });
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, '', token), { valid: false });
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, leadId, 'not-a-valid-token'), { valid: false });
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, leadId, `${exp}.abc.def`), { valid: false });
});

test('verifyEditToken marks validly signed expired tokens as expired and rejects forged expired tokens', async () => {
  const leadId = 'lead-expired-1';
  const expiredToken = await createEditToken(ENV_PRIMARY, leadId, -60);
  assert.ok(expiredToken);

  const result = await verifyEditToken(ENV_PRIMARY, leadId, expiredToken);
  assert.deepEqual(result, { valid: false, expired: true });

  const [exp, sig] = expiredToken.split('.');
  const forged = `${exp}.${sig[0] === 'a' ? 'b' : 'a'}${sig.slice(1)}`;
  const forgedResult = await verifyEditToken(ENV_PRIMARY, leadId, forged);
  assert.deepEqual(forgedResult, { valid: false });
});

test('missing secret returns null and never falls back to a hardcoded key', async () => {
  const leadId = 'lead-no-secret';

  assert.equal(await createEditToken({}, leadId), null);
  assert.equal(await createEditToken({ EDIT_TOKEN_SECRET: '', RESEND_API_KEY: '   ' }, leadId), null);
  assert.equal(await createEditToken(undefined, leadId), null);
  assert.equal(await buildEditUrl({}, leadId), null);
  assert.deepEqual(await verifyEditToken({}, leadId, '1999999999.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'), {
    valid: false,
  });
});

test('domain separation prevents raw-secret HMAC signatures from verifying', async () => {
  const leadId = 'lead-domain-sep';
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const enc = new TextEncoder();
  const rawKey = await crypto.subtle.importKey(
    'raw',
    enc.encode(ENV_PRIMARY.EDIT_TOKEN_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const rawSig = new Uint8Array(await crypto.subtle.sign('HMAC', rawKey, enc.encode(`${exp}.${leadId}`)));
  let bin = '';
  for (const b of rawSig) bin += String.fromCharCode(b);
  const b64url = btoa(bin).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');

  const rawToken = `${exp}.${b64url}`;
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, leadId, rawToken), { valid: false });
});

test('buildEditUrl constructs a properly encoded edit URL with #estimator hash', async () => {
  const leadId = 'lead/with spaces&id';
  const urlStr = await buildEditUrl(ENV_PRIMARY, leadId, 'https://www.3dscanmetrics.co.za/');
  assert.ok(urlStr);
  assert.ok(urlStr.startsWith('https://www.3dscanmetrics.co.za/contact?'));
  assert.ok(urlStr.endsWith('#estimator'));

  const parsed = new URL(urlStr);
  assert.equal(parsed.pathname, '/contact');
  assert.equal(parsed.hash, '#estimator');
  assert.equal(parsed.searchParams.get('edit'), leadId);

  const token = parsed.searchParams.get('token');
  assert.ok(token);
  assert.deepEqual(await verifyEditToken(ENV_PRIMARY, leadId, token), { valid: true });
});
