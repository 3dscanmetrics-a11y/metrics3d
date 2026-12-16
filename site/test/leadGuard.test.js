import test from 'node:test';
import assert from 'node:assert/strict';

import { classifyEmail, evaluateLeadSubmission, sha256Hex } from '../src/leadGuard.js';

test('classifyEmail identifies disposable domains, Apple Hide My Email burners, personal domains, and corporate domains', () => {
  // Disposable / relay domains
  for (const addr of [
    'probe@mailinator.com',
    'temp@yopmail.com',
    'alias@privaterelay.appleid.com',
    'masked@simplelogin.co',
    'test@example.com',
    'relay@mozmail.com',
    'sub@inbox.mailinator.com',
  ]) {
    const res = classifyEmail(addr);
    assert.equal(res.kind, 'disposable', `Expected disposable for ${addr}, got ${res.kind}`);
    assert.ok(res.reason);
  }

  // Apple Hide My Email random alias patterns
  for (const addr of [
    'modeller_spawns_09@icloud.com',
    'glacier.trails.04@icloud.com',
    'cobalt-fern-08@icloud.com',
    'amber_042_ridge@me.com',
    'velvet.spruce.12a@mac.com',
  ]) {
    const res = classifyEmail(addr);
    assert.equal(res.kind, 'burner', `Expected burner for ${addr}, got ${res.kind}`);
    assert.ok(res.reason);
  }

  // Normal iCloud and personal domains
  for (const addr of [
    'john.smith@icloud.com',
    'thabo.mokoena@gmail.com',
    'sarah@outlook.co.za',
    'pieter@mweb.co.za',
    'info@telkomsa.net',
    'jane@proton.me',
  ]) {
    const res = classifyEmail(addr);
    assert.equal(res.kind, 'personal', `Expected personal for ${addr}, got ${res.kind}`);
  }

  // Corporate / business domains
  for (const addr of [
    'admin@mc-architects.co.za',
    'projects@newspaceprojects.co.za',
    'isaiah@3dscanmetrics.co.za',
    'survey@kglpdc.co.zm',
  ]) {
    const res = classifyEmail(addr);
    assert.equal(res.kind, 'business', `Expected business for ${addr}, got ${res.kind}`);
    assert.equal(res.reason, undefined);
  }
});

test('evaluateLeadSubmission flags the real spy submission (Jane Doe / Ta dah / modeller_spawns_09@icloud.com / Estimate calculation)', () => {
  const result = evaluateLeadSubmission({
    email: 'modeller_spawns_09@icloud.com',
    phone: '0821234567',
    contact: 'Jane Doe',
    company: 'Ta dah',
    project: 'Estimate calculation',
    location: 'Johannesburg',
    formElapsedMs: 25000,
  });

  assert.equal(result.tier, 'flagged');
  assert.equal(result.emailKind, 'burner');
  assert.equal(result.botTrapped, false);
  assert.ok(result.reasons.length >= 4, `Expected multiple reasons, got ${JSON.stringify(result.reasons)}`);
  assert.ok(result.reasons.some((r) => /burner|hide my email/i.test(r)));
  assert.ok(result.reasons.some((r) => /contact/i.test(r)));
  assert.ok(result.reasons.some((r) => /company/i.test(r)));
  assert.ok(result.reasons.some((r) => /project/i.test(r)));
  assert.ok(result.reasons.some((r) => /phone/i.test(r)));
});

test('evaluateLeadSubmission routes clean personal Gmail lead to manual_review', () => {
  const result = evaluateLeadSubmission({
    email: 'thabo.mokoena@gmail.com',
    phone: '+27 82 555 0144',
    contact: 'Thabo Mokoena',
    company: 'TM Renovations',
    project: 'Sandton Office As-Built',
    location: 'Sandton, Gauteng',
    formElapsedMs: 42000,
  });

  assert.equal(result.tier, 'manual_review');
  assert.equal(result.emailKind, 'personal');
  assert.equal(result.botTrapped, false);
  assert.equal(result.reasons.length, 1);
  assert.match(result.reasons[0], /personal email domain/i);
});

test('evaluateLeadSubmission approves clean corporate lead for instant pricing without false positives', () => {
  const clinton = evaluateLeadSubmission({
    email: 'admin@mc-architects.co.za',
    phone: '+27 82 555 0199',
    contact: 'Clinton',
    company: 'McLellan Architects',
    project: 'Large As-built Industrial',
    location: 'Johannesburg, Gauteng',
    formElapsedMs: 38000,
  });

  assert.equal(clinton.tier, 'instant');
  assert.equal(clinton.emailKind, 'business');
  assert.equal(clinton.botTrapped, false);
  assert.deepEqual(clinton.reasons, []);

  // Ensure non-exact names containing "Demo" or "Test" are NOT falsely flagged
  const isaiahDemo = evaluateLeadSubmission({
    email: 'isaiah@3dscanmetrics.co.za',
    phone: '+27 82 733 6873',
    contact: 'Isaiah Demo',
    company: '3D Scan Metrics',
    project: 'Centurion Plant Verification',
    formElapsedMs: 15000,
  });
  assert.equal(isaiahDemo.tier, 'instant');
  assert.deepEqual(isaiahDemo.reasons, []);
});

test('evaluateLeadSubmission traps bots on honeypot fill or unrealistically fast submission (< 6s)', () => {
  const hpResult = evaluateLeadSubmission({
    email: 'admin@mc-architects.co.za',
    contact: 'Clinton',
    company: 'McLellan Architects',
    project: 'Warehouse Survey',
    websiteHoneypot: 'https://spam-bot.invalid',
    formElapsedMs: 20000,
  });
  assert.equal(hpResult.tier, 'flagged');
  assert.equal(hpResult.botTrapped, true);
  assert.ok(hpResult.reasons.some((r) => /honeypot/i.test(r)));

  const fastResult = evaluateLeadSubmission({
    email: 'admin@mc-architects.co.za',
    contact: 'Clinton',
    company: 'McLellan Architects',
    project: 'Warehouse Survey',
    formElapsedMs: 2400,
  });
  assert.equal(fastResult.tier, 'flagged');
  assert.equal(fastResult.botTrapped, true);
  assert.ok(fastResult.reasons.some((r) => /< 6s/i.test(r)));

  // Boundary: exactly 6000ms is allowed
  const boundaryResult = evaluateLeadSubmission({
    email: 'admin@mc-architects.co.za',
    contact: 'Clinton',
    company: 'McLellan Architects',
    project: 'Warehouse Survey',
    formElapsedMs: 6000,
  });
  assert.equal(boundaryResult.tier, 'instant');
  assert.equal(boundaryResult.botTrapped, false);

  // Hardened formElapsedMs bypass checks: 0, negative, fast numeric string, non-numeric string
  for (const badElapsed of [0, -100, '1500', 'not-a-number', NaN]) {
    const trapped = evaluateLeadSubmission({
      email: 'admin@mc-architects.co.za',
      contact: 'Clinton',
      company: 'McLellan Architects',
      project: 'Warehouse Survey',
      formElapsedMs: badElapsed,
    });
    assert.equal(trapped.tier, 'flagged', `Expected formElapsedMs=${String(badElapsed)} to be flagged`);
    assert.equal(trapped.botTrapped, true, `Expected formElapsedMs=${String(badElapsed)} to be botTrapped`);
  }

  // Valid numeric string >= 6000ms passes
  const validStrElapsed = evaluateLeadSubmission({
    email: 'admin@mc-architects.co.za',
    contact: 'Clinton',
    company: 'McLellan Architects',
    project: 'Warehouse Survey',
    formElapsedMs: '12000',
  });
  assert.equal(validStrElapsed.tier, 'instant');
  assert.equal(validStrElapsed.botTrapped, false);
});

test('evaluateLeadSubmission handles diacritic names and short alphanumeric brands while rejecting pure-digit or punctuation companies', () => {
  const accentedAndShortBrand = evaluateLeadSubmission({
    email: 'ole@3m.co.za',
    phone: '+27 82 555 0177',
    contact: 'Olé Smith',
    company: '3M',
    project: 'Isando Manufacturing Line Scan',
    formElapsedMs: 18000,
  });
  assert.equal(accentedAndShortBrand.tier, 'instant');
  assert.deepEqual(accentedAndShortBrand.reasons, []);

  for (const badCompany of ['12345', '.', '---', 'X']) {
    const res = evaluateLeadSubmission({
      email: 'ops@realcompany.co.za',
      contact: 'Olé Smith',
      company: badCompany,
      project: 'Isando Manufacturing Line Scan',
    });
    assert.equal(res.tier, 'flagged', `Expected company="${badCompany}" to be flagged`);
  }
});

test('evaluateLeadSubmission flags fake phone numbers and gibberish inputs', () => {
  for (const fakePhone of ['0821234567', '+27 82 123 4567', '0000000000', '1234567890', '0820000000', '12345']) {
    const res = evaluateLeadSubmission({
      email: 'ops@realcompany.co.za',
      phone: fakePhone,
      contact: 'Lerato',
      company: 'Real Company',
      project: 'Durban Harbour Scan',
    });
    assert.equal(res.tier, 'flagged', `Expected fake phone ${fakePhone} to be flagged`);
  }

  const repeatedLetters = evaluateLeadSubmission({
    email: 'ops@realcompany.co.za',
    contact: 'Aaaaaa',
    company: 'Real Company',
    project: 'Durban Harbour Scan',
  });
  assert.equal(repeatedLetters.tier, 'flagged');

  const shortContact = evaluateLeadSubmission({
    email: 'ops@realcompany.co.za',
    contact: 'X',
    company: 'Real Company',
    project: 'Durban Harbour Scan',
  });
  assert.equal(shortContact.tier, 'flagged');

  const disposableEmail = evaluateLeadSubmission({
    email: 'buyer@mailinator.com',
    contact: 'Lerato',
    company: 'Real Company',
    project: 'Durban Harbour Scan',
  });
  assert.equal(disposableEmail.tier, 'flagged');
  assert.equal(disposableEmail.emailKind, 'disposable');
});

test('sha256Hex returns deterministic lowercase 64-char hex digest', async () => {
  const hash1 = await sha256Hex('198.51.100.42');
  const hash2 = await sha256Hex('198.51.100.42');
  const hash3 = await sha256Hex('198.51.100.43');
  assert.equal(hash1, hash2);
  assert.notEqual(hash1, hash3);
  assert.match(hash1, /^[0-9a-f]{64}$/);
});
