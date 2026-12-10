import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clientEstimateHtml,
  leadNotifyHtml,
  leadNotifyText,
  sendResendEmail,
  parseSafeEmail,
} from '../src/email.js';

test('customer estimate uses the current brand and email-safe structure', () => {
  const html = clientEstimateHtml({
    project: 'Warehouse survey',
    area: 1250,
    complexity: 'Industrial',
    estimate: 'R 45 000 – R 52 000',
  });

  assert.match(html, /<!doctype html>/i);
  assert.match(html, /role="presentation"/);
  assert.match(html, /https:\/\/www\.3dscanmetrics\.co\.za\/logo\.png/);
  assert.match(html, /#ff3b30/i);
  assert.match(html, /#f97316/i);
  assert.match(html, /Warehouse survey/);
  assert.match(html, /R 45 000 – R 52 000/);
  assert.doesNotMatch(html, /#00e5ff|#10b981/i);
});

test('customer estimate escapes all supplied fields', () => {
  const html = clientEstimateHtml({
    project: '<img src=x onerror=alert(1)>',
    area: '<script>1</script>',
    complexity: 'A & B',
    estimate: '"quoted"',
  });

  assert.doesNotMatch(html, /<script>|<img src=x/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;script&gt;1&lt;\/script&gt;/);
  assert.match(html, /A &amp; B/);
  assert.match(html, /&quot;quoted&quot;/);
});

test('internal notification handles missing fields and escapes payload data without raw JSON', () => {
  const html = leadNotifyHtml({
    leadId: 'lead-123',
    email: 'lead@example.com',
    project: 'Plant & Office',
    estimate: 'R 10 000',
    payload: { notes: '<script>alert("x")</script>' },
  });

  assert.match(html, /New Instant Estimate Lead/);
  assert.match(html, /lead-123/);
  assert.match(html, /Plant &amp; Office/);
  assert.match(html, /Submitted questionnaire/);
  assert.match(html, /Additional Details/);
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /<script>alert/);
  assert.doesNotMatch(html, /<pre\b/i);
  assert.doesNotMatch(html, />undefined</);
  assert.match(html, /crm-admin/);
});

test('internal notification renders structured questionnaire and CTA links for standard lead', () => {
  const lead = {
    leadId: '9f8e7d6c-1234-4abc-9def-0123456789ab',
    email: 'admin@mc-architects.co.za',
    phone: '+27 82 555 0199',
    project: 'Large As-built Industrial',
    company: 'McLellan Architects',
    estimate: 'R 189 000,00 – R 255 000,00',
    payload: {
      email: 'admin@mc-architects.co.za',
      phone: '+27 82 555 0199',
      project: 'Large As-built Industrial',
      location: 'Johannesburg, Gauteng',
      company: 'McLellan Architects',
      contact: 'Clinton',
      contact_name: 'Clinton',
      area: '25000',
      areaUnknown: false,
      complexity: 'Industrial Facility / Plant',
      purpose: 'As-Built Documentation',
      access: 'Standard business hours only',
      safety: 'Standard PPE (Hard hat, steel toes, high-vis)',
      power: 'Yes, fully powered and lit',
      accuracy: 'Standard',
      deliverables: ['raw', 'cad'],
      systems: [],
      reference: 'https://drive.google.com/drive/folders/abc123?usp=sharing',
      dateMob: '2026-12-10',
      dateDue: '2027-01-31',
      publicEstimate: 'R 189 000,00 – R 255 000,00',
      publicLow: 189000,
      publicMid: 222000,
      publicHigh: 255000,
    },
  };

  const html = leadNotifyHtml(lead);
  const text = leadNotifyText(lead);

  assert.doesNotMatch(html, /<pre\b/i);
  assert.doesNotMatch(html, /publicEstimate|publicLow|publicMid|publicHigh/);
  assert.match(html, /Clinton/);
  assert.match(html, /McLellan Architects/);
  assert.match(html, /25,000 sqm/);
  assert.match(html, /10 Dec 2026/);
  assert.match(html, /31 Jan 2027/);
  assert.match(html, /Raw Point Cloud \(\.RCP \/ \.E57\)/);
  assert.match(html, /2D CAD Drawings/);
  assert.doesNotMatch(html, /BIM Level of Development/);
  assert.doesNotMatch(html, /BIM Systems to Model/);
  assert.doesNotMatch(html, /Additional Details/);
  assert.match(html, /#dc2626/i);
  assert.match(html, /Reply to Clinton by Email/);
  assert.match(html, /Call Client/);
  assert.match(html, /href="tel:\+27825550199"/);
  assert.match(
    html,
    /href="https:\/\/drive\.google\.com\/drive\/folders\/abc123\?usp=sharing"/
  );

  const mailtoMatch = html.match(/href="(mailto:admin@mc-architects\.co\.za\?[^"]+)"/);
  assert.ok(mailtoMatch, 'Expected encoded mailto CTA link');
  assert.ok(mailtoMatch[1].length < 1500, `mailto link too long: ${mailtoMatch[1].length}`);
  assert.match(mailtoMatch[1], /subject=Re%3A%20Your%203D%20Laser%20Scanning%20Estimate/);

  assert.match(text, /LEAD SUMMARY/);
  assert.match(text, /1\. PROJECT SCOPE & SITE/);
  assert.match(text, /Site Size \/ Area: 25,000 sqm/);
  assert.match(text, /Target Mobilisation Date: 10 Dec 2026/);
  assert.match(text, /Target Delivery Date: 31 Jan 2027/);
  assert.doesNotMatch(text, /"publicEstimate"/);
});

test('internal notification handles areaUnknown bucket, BIM specs, and blocks unsafe URLs/XSS', () => {
  const lead = {
    leadId: 'lead-edge-1',
    email: 'engineer@plant.co.za',
    phone: '',
    project: 'Refinery <script>alert(1)</script>',
    company: 'Apex & Co',
    estimate: 'R 320 000 – R 980 000',
    payload: {
      contact_name: 'Thabo',
      areaUnknown: true,
      areaBucket: '5000',
      area: '5000',
      complexity: 'Industrial Facility / Plant',
      purpose: 'Scan-to-BIM',
      deliverables: ['raw', 'viewer', 'topo', 'bim'],
      bimLevel: '300',
      systems: ['architectural', 'structural', 'mep'],
      reference: 'javascript:alert(1)',
      extraNote: '<b>Urgent</b> site induction',
    },
  };

  const html = leadNotifyHtml(lead);
  const text = leadNotifyText(lead);

  assert.match(html, /Massive \(~5,000\+ sqm — e\.g\. entire plant \/ mining pit\)/);
  assert.match(html, /3D BIM Model \(LOD 300\)/);
  assert.match(html, /BIM Level of Development/);
  assert.match(html, /LOD 300 — Precise geometry/);
  assert.match(html, /BIM Systems to Model/);
  assert.match(html, /Architectural, Structural, MEP Services/);
  assert.match(html, /5\.<\/span> Additional Details/);
  assert.match(html, /Extra Note/);
  assert.match(html, /&lt;b&gt;Urgent&lt;\/b&gt; site induction/);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.match(html, /javascript:alert\(1\)/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /Call Client/);

  assert.match(text, /Massive \(~5,000\+ sqm/);
  assert.match(text, /BIM Systems to Model: Architectural, Structural, MEP Services/);
  assert.match(text, /5\. ADDITIONAL DETAILS/);
});

test('sendResendEmail includes reply_to and text when supplied', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return { ok: true, json: async () => ({ id: 'email-1' }) };
  };

  try {
    await sendResendEmail({
      apiKey: 're_test',
      from: '3D Scan Metrics <isaiah@3dscanmetrics.co.za>',
      to: 'admin@3dscanmetrics.co.za',
      replyTo: 'client@example.com',
      subject: 'Test',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(capturedBody.reply_to, 'client@example.com');
  assert.equal(capturedBody.text, 'Hi');
});

test('internal notification blocks data: URLs, handles null/undefined/array payloads, and avoids double LOD/sqm', () => {
  const nullHtml = leadNotifyHtml({
    leadId: 'lead-null',
    email: 'a@b.co.za',
    project: 'Null Payload',
    estimate: 'R 5 000',
    payload: null,
  });
  assert.match(nullHtml, /Null Payload/);
  assert.doesNotMatch(nullHtml, />undefined</);
  assert.doesNotMatch(nullHtml, /Additional Details/);

  const undefHtml = leadNotifyHtml({
    leadId: 'lead-undef',
    email: 'a@b.co.za',
    project: 'Undef Payload',
    estimate: 'R 5 000',
  });
  assert.match(undefHtml, /Undef Payload/);
  assert.doesNotMatch(undefHtml, />undefined</);

  const arrayHtml = leadNotifyHtml({
    leadId: 'lead-arr',
    email: 'a@b.co.za',
    project: 'Array Payload',
    estimate: 'R 5 000',
    payload: ['item0', 'item1'],
  });
  assert.doesNotMatch(arrayHtml, /Additional Details/);
  assert.doesNotMatch(arrayHtml, /item0/);

  const edgeHtml = leadNotifyHtml({
    leadId: 'lead-data-url',
    email: 'client@example.com',
    phone: '+27 82 111 2222',
    project: 'BIM Upgrade',
    estimate: 'R 80 000',
    payload: {
      areaUnknown: true,
      areaBucket: '',
      area: '2500 sqm',
      deliverables: ['bim'],
      bimLevel: 'LOD 300',
      systems: 'architectural, mep, custom_piping',
      reference: 'data:text/html,<script>alert(1)</script>',
      dateMob: '2026-02-30',
      dateDue: 'ASAP',
    },
  });

  assert.doesNotMatch(edgeHtml, /href="data:/i);
  assert.match(edgeHtml, /data:text\/html,&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(edgeHtml, /Approximate bucket \(2500 sqm\)/);
  assert.doesNotMatch(edgeHtml, /sqm sqm/i);
  assert.match(edgeHtml, /3D BIM Model \(LOD 300\)/);
  assert.doesNotMatch(edgeHtml, /LOD LOD/i);
  assert.match(edgeHtml, /Architectural, MEP Services, Custom Piping/);
  assert.match(edgeHtml, /2026-02-30/);
  assert.match(edgeHtml, /ASAP/);
  assert.match(edgeHtml, /mso-padding-alt:12px 20px;/);
  assert.match(edgeHtml, /mso-padding-alt:12px 18px;/);
  assert.match(edgeHtml, /#c2410c/i);

  const nonStringSysHtml = leadNotifyHtml({
    leadId: 'lead-sys-num',
    email: 'client@example.com',
    project: 'Non-string systems',
    estimate: 'R 20 000',
    payload: {
      areaUnknown: true,
      areaBucket: '750',
      deliverables: ['bim'],
      systems: 12345,
    },
  });
  assert.match(nonStringSysHtml, /Approximate bucket \(750 sqm\)/);
  assert.match(nonStringSysHtml, /BIM Systems to Model/);
  assert.match(nonStringSysHtml, /Not specified/);
});

test('mailto CTA handles long contact names, long Unicode projects, and special chars safely', () => {
  const longUnicodeProject = '🏗️'.repeat(80) + ' & "Quote"\nInjected\r\nHeader';
  const html = leadNotifyHtml({
    leadId: 'lead-long',
    email: 'client@example.co.za',
    phone: '+27 82 000 0000',
    project: longUnicodeProject,
    estimate: 'R 50 000\nExtra',
    payload: {
      contact_name: 'Bartholomew-Alexander-Wellington-Smythe III',
    },
  });

  assert.match(html, />Reply by Email</);
  const mailtoMatch = html.match(/href="(mailto:client@example\.co\.za\?[^"]+)"/);
  assert.ok(mailtoMatch, 'Expected mailto CTA link');
  const rawHref = mailtoMatch[1].replaceAll('&amp;', '&');
  assert.ok(rawHref.length <= 1800, `Expected mailto <= 1800, got ${rawHref.length}`);

  const subjectPart = rawHref.split('subject=')[1].split('&body=')[0];
  assert.doesNotMatch(subjectPart, /%0A|%0D/i);

  const specialHtml = leadNotifyHtml({
    leadId: 'lead-special',
    email: 'client@example.co.za',
    project: `Site A & B "North" 'Wing'\nLine2\tTab`,
    estimate: 'R 30 000',
    payload: {
      contact_name: 'Jane\nDoe',
    },
  });
  const specialMatch = specialHtml.match(/href="(mailto:client@example\.co\.za\?[^"]+)"/);
  assert.ok(specialMatch);
  const specialHref = specialMatch[1].replaceAll('&amp;', '&');
  assert.ok(specialHref.length <= 1800);
  const specialSubject = specialHref.split('subject=')[1].split('&body=')[0];
  assert.doesNotMatch(specialSubject, /%0A|%0D|%09/i);
});

test('parseSafeEmail rejects unsafe characters/headers and sendResendEmail sanitizes subject and replyTo', async () => {
  assert.equal(parseSafeEmail('valid.user+tag@example.co.za'), 'valid.user+tag@example.co.za');
  assert.equal(parseSafeEmail('a@b.com,c@d.com'), null);
  assert.equal(parseSafeEmail('a@b.com;c@d.com'), null);
  assert.equal(parseSafeEmail('a%20@b.com'), null);
  assert.equal(parseSafeEmail('a@b.com\r\nBcc:evil@x.com'), null);
  assert.equal(parseSafeEmail('a@b.com\n'), null);
  assert.equal(parseSafeEmail(`${'a'.repeat(250)}@b.com`), null);

  const originalFetch = globalThis.fetch;
  let capturedBody = null;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return { ok: true, json: async () => ({ id: 'email-2' }) };
  };

  try {
    await sendResendEmail({
      apiKey: 're_test',
      from: '3D Scan Metrics <isaiah@3dscanmetrics.co.za>',
      to: 'admin@3dscanmetrics.co.za',
      replyTo: 'bad@example.com\r\nBcc: evil@attacker.com',
      subject: 'New lead:\r\nInjected\nSubject',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(capturedBody.subject, 'New lead: Injected Subject');
  assert.equal(capturedBody.reply_to, undefined);
});
