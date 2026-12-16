import test from 'node:test';
import assert from 'node:assert/strict';

import {
  clientEstimateHtml,
  clientEstimateText,
  clientManualReviewHtml,
  clientManualReviewText,
  leadNotifyHtml,
  leadNotifyText,
  computeLeadChanges,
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


test('clientEstimateHtml and clientEstimateText render full questionnaire recap, action bar, and edit link', () => {
  const editUrl = 'https://www.3dscanmetrics.co.za/contact?edit=lead-42&token=1999999999.abc_DEF-123#estimator';
  const args = {
    project: 'Pretoria Warehouse As-Built',
    area: 1800,
    complexity: 'Industrial Facility / Plant',
    estimate: 'R 38 000,00 – R 52 000,00',
    company: 'BuildCorp SA',
    email: 'client@buildcorp.co.za',
    phone: '+27 82 555 0101',
    editUrl,
    payload: {
      project: 'Pretoria Warehouse As-Built',
      location: 'Silverton, Pretoria',
      purpose: 'Scan-to-BIM',
      complexity: 'Industrial Facility / Plant',
      area: '1800',
      areaUnknown: false,
      access: 'After hours / Weekend',
      safety: 'Full site induction & medicals required',
      power: 'Limited / dark areas',
      accuracy: 'High (+/- 2mm)',
      deliverables: ['raw', 'bim'],
      bimLevel: '300',
      systems: ['architectural', 'structural', 'mep'],
      reference: 'https://drive.google.com/file/d/ref-123/view',
      dateMob: '2026-12-15',
      dateDue: '2027-01-20',
      internalSecretField: 'should-not-appear-in-client-email',
    },
  };

  const html = clientEstimateHtml(args);
  const text = clientEstimateText(args);

  assert.match(html, /Your Indicative Scoping Estimate/);
  assert.match(html, /Instant Pricing Engine/);
  assert.match(html, /1,800 sqm/);
  assert.match(html, /Silverton, Pretoria/);
  assert.match(html, /R 38 000,00 – R 52 000,00/);
  assert.match(html, /#dc2626/i);
  assert.match(html, /Reply to Confirm or Ask a Question/);
  assert.match(html, /Edit Your Answers/);
  assert.match(html, /href="https:\/\/www\.3dscanmetrics\.co\.za\/contact\?edit=lead-42&amp;token=1999999999\.abc_DEF-123#estimator"/);
  assert.match(html, /stays active for 7 days while our engineer reviews your request/i);
  assert.match(html, /Your submitted questionnaire/);
  assert.match(html, /1\.<\/span> Project Scope &amp; Site/);
  assert.match(html, /2\.<\/span> Logistics, Access &amp; Safety/);
  assert.match(html, /3\.<\/span> Deliverables &amp; Technical Specs/);
  assert.match(html, /4\.<\/span> Target Schedule/);
  assert.match(html, /15 Dec 2026/);
  assert.match(html, /20 Jan 2027/);
  assert.match(html, /LOD 300 — Precise geometry/);
  assert.match(html, /Architectural, Structural, MEP Services/);
  assert.doesNotMatch(html, /should-not-appear-in-client-email/);

  const mailtoMatch = html.match(/href="(mailto:isaiah@3dscanmetrics\.co\.za\?[^"]+)"/);
  assert.ok(mailtoMatch, 'Expected primary reply mailto CTA');
  const rawHref = mailtoMatch[1].replaceAll('&amp;', '&');
  assert.ok(rawHref.length <= 1800, `client mailto too long: ${rawHref.length}`);

  assert.match(text, /YOUR INDICATIVE SCOPING ESTIMATE/);
  assert.match(text, /Site Size \/ Area: 1,800 sqm/);
  assert.match(text, /Edit Your Answers \(active for 7 days\): https:\/\/www\.3dscanmetrics\.co\.za\/contact\?edit=lead-42&token=1999999999\.abc_DEF-123#estimator/);
  assert.match(text, /1\. PROJECT SCOPE & SITE/);
  assert.match(text, /4\. TARGET SCHEDULE/);
  assert.doesNotMatch(text, /should-not-appear-in-client-email/);
});

test('clientEstimateHtml and clientEstimateText support revision mode and block unsafe editUrl/XSS', () => {
  const args = {
    project: 'Plant <script>alert(1)</script>',
    area: 5000,
    complexity: 'Industrial Facility / Plant',
    estimate: 'R 95 000,00 – R 130 000,00',
    previousEstimate: 'R 45 000,00 – R 60 000,00',
    isRevision: true,
    editUrl: 'javascript:alert(document.cookie)',
    payload: {
      project: 'Plant <script>alert(1)</script>',
      areaUnknown: true,
      areaBucket: '5000',
      purpose: '<img src=x onerror=alert(1)>',
      reference: 'javascript:void(0)',
    },
  };

  const html = clientEstimateHtml(args);
  const text = clientEstimateText(args);

  assert.match(html, /Your Updated Scoping Estimate/);
  assert.match(html, /Instant Pricing Engine · Revised Scope/);
  assert.match(html, /Previous range:/);
  assert.match(html, /R 45 000,00 – R 60 000,00/);
  assert.match(html, /Your updated questionnaire/);
  assert.doesNotMatch(html, /Edit Your Answers/);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

  assert.match(text, /YOUR UPDATED SCOPING ESTIMATE/);
  assert.match(text, /Previous Range:\s+R 45 000,00 – R 60 000,00/);
  assert.doesNotMatch(text, /javascript:alert/);
  assert.doesNotMatch(text, /Edit Your Answers/);
});

test('leadNotifyHtml and leadNotifyText render revision diff card and escape XSS in diff values', () => {
  const changes = [
    { label: 'Estimate Range', from: 'R 45 000 – R 60 000', to: 'R 85 000 – R 110 000' },
    { label: 'Site Size / Area', from: '1,000 sqm', to: '2,500 sqm' },
    { label: 'Project Name', from: 'Old <script>x</script>', to: 'New <b>Plant</b>' },
  ];

  const args = {
    leadId: 'lead-rev-1',
    email: 'client@factory.co.za',
    phone: '+27 82 444 3333',
    project: 'New <b>Plant</b>',
    company: 'Factory Co',
    estimate: 'R 85 000 – R 110 000',
    previousEstimate: 'R 45 000 – R 60 000',
    isRevision: true,
    changes,
    payload: {
      contact_name: 'Lerato',
      area: '2500',
      deliverables: ['raw', 'cad'],
    },
  };

  const html = leadNotifyHtml(args);
  const text = leadNotifyText(args);

  assert.match(html, /Lead Updated by Client/);
  assert.match(html, /MetricsCRM revision alert/);
  assert.match(html, /Changes Made by Client/);
  assert.match(html, /Updated questionnaire/);
  assert.match(html, /1,000 sqm/);
  assert.match(html, /2,500 sqm/);
  assert.match(html, /&lt;script&gt;x&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;Plant&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<script>x<\/script>/);
  // Ensure Estimate Range is not duplicated when already in changes
  assert.equal((html.match(/>Estimate Range</g) || []).length, 1);

  assert.match(text, /LEAD UPDATED BY CLIENT/);
  assert.match(text, /CHANGES MADE BY CLIENT/);
  assert.match(text, /- Estimate Range: R 45 000 – R 60 000 -> R 85 000 – R 110 000/);
  assert.match(text, /- Site Size \/ Area: 1,000 sqm -> 2,500 sqm/);
  assert.match(text, /UPDATED QUESTIONNAIRE/);
});

test('computeLeadChanges detects field diffs cleanly and ignores array order differences', () => {
  const oldPayload = {
    project: 'North Wing',
    contact_name: 'Sam',
    company: 'Acme',
    email: 'sam@acme.co.za',
    phone: '+27 82 111 2222',
    location: 'Cape Town',
    purpose: 'As-Built Documentation',
    complexity: 'Commercial/Retail/Residential',
    area: '500',
    areaUnknown: false,
    access: 'Standard business hours only',
    safety: 'Standard PPE',
    power: 'Yes',
    accuracy: 'Standard',
    deliverables: ['cad', 'raw'],
    bimLevel: '',
    systems: ['mep', 'architectural'],
    reference: 'https://example.com/old',
    dateMob: '2026-12-10',
    dateDue: '2026-12-20',
  };

  // Same logical data with reordered arrays -> no changes
  const sameLogical = {
    ...oldPayload,
    deliverables: ['raw', 'cad'],
    systems: ['architectural', 'mep'],
  };
  assert.deepEqual(
    computeLeadChanges(oldPayload, sameLogical, 'R 20 000 – R 28 000', 'R 20 000 – R 28 000'),
    []
  );

  // Changed fields across questionnaire
  const newPayload = {
    ...oldPayload,
    project: 'North & East Wing',
    areaUnknown: true,
    areaBucket: '5000',
    complexity: 'Industrial Facility / Plant',
    deliverables: ['raw', 'cad', 'bim'],
    bimLevel: '300',
    systems: ['architectural', 'structural', 'mep'],
    dateDue: '2027-01-15',
  };

  const diff = computeLeadChanges(
    oldPayload,
    newPayload,
    'R 20 000 – R 28 000',
    'R 150 000 – R 210 000'
  );

  const byLabel = Object.fromEntries(diff.map((d) => [d.label, d]));
  assert.deepEqual(byLabel['Estimate Range'], {
    label: 'Estimate Range',
    from: 'R 20 000 – R 28 000',
    to: 'R 150 000 – R 210 000',
  });
  assert.deepEqual(byLabel['Project Name'], {
    label: 'Project Name',
    from: 'North Wing',
    to: 'North & East Wing',
  });
  assert.equal(byLabel['Site Size / Area'].from, '500 sqm');
  assert.match(byLabel['Site Size / Area'].to, /Massive \(~5,000\+ sqm/);
  assert.equal(byLabel['Facility / Complexity'].to, 'Industrial Facility / Plant');
  assert.match(byLabel['Deliverables'].to, /3D BIM Model \(LOD 300\)/);
  assert.match(byLabel['BIM Level of Development'].to, /LOD 300 — Precise geometry/);
  assert.equal(byLabel['BIM Systems to Model'].to, 'Architectural, MEP Services, Structural');
  assert.deepEqual(byLabel['Target Delivery Date'], {
    label: 'Target Delivery Date',
    from: '20 Dec 2026',
    to: '15 Jan 2027',
  });
  assert.equal(byLabel['Email'], undefined);
});

test('client estimate emails include on-behalf attribution and Isaiah Mpofu executive signature, while admin notifications do not', () => {
  const html = clientEstimateHtml({
    project: 'Sandton Tower Scan',
    area: 1500,
    complexity: 'Commercial/Retail/Residential',
    estimate: 'R 32 000 – R 44 000',
  });
  const text = clientEstimateText({
    project: 'Sandton Tower Scan',
    area: 1500,
    complexity: 'Commercial/Retail/Residential',
    estimate: 'R 32 000 – R 44 000',
  });

  // HTML attribution & signature checks
  assert.match(html, /Sent via 3D Scan Metrics Instant Estimator/);
  assert.match(html, /on behalf of Isaiah Mpofu/);
  assert.match(html, /Replies go directly to/);
  assert.match(html, /border-left:3px solid #ff3b30/i);
  assert.match(html, />Isaiah Mpofu</);
  assert.match(html, /3D Scan Metrics Laser Scanning/);
  assert.match(html, /Freelance Geomatics ZA \(Pty\) Ltd t\/a 3D Scan Metrics/);
  assert.match(html, /2018\/643721\/07/);
  assert.match(html, /href="tel:\+27827336873"/);
  assert.match(html, /\+27 82 733 6873/);
  assert.match(html, /href="mailto:isaiah@3dscanmetrics\.co\.za"/);
  assert.match(html, /href="https:\/\/www\.3dscanmetrics\.co\.za"/);
  assert.match(html, /href="https:\/\/www\.linkedin\.com\/company\/3d-scan-metrics\/"/);
  assert.match(html, /Johannesburg, South Africa/);

  // Plain-text attribution & signature checks
  assert.match(text, /Sent via 3D Scan Metrics Instant Estimator · on behalf of Isaiah Mpofu/);
  assert.match(text, /Replies go directly to isaiah@3dscanmetrics\.co\.za/);
  assert.match(text, /Kind regards,/);
  assert.match(text, /Isaiah Mpofu/);
  assert.match(text, /3D Scan Metrics Laser Scanning/);
  assert.match(text, /2018\/643721\/07/);
  assert.match(text, /\+27 82 733 6873/);
  assert.match(text, /isaiah@3dscanmetrics\.co\.za/);
  assert.match(text, /www\.3dscanmetrics\.co\.za/);
  assert.match(text, /https:\/\/www\.linkedin\.com\/company\/3d-scan-metrics\//);
  assert.match(text, /Johannesburg, South Africa/);

  // Internal admin lead notification goes TO Isaiah, so it must NOT include his self-signature or on-behalf banner
  const adminHtml = leadNotifyHtml({
    leadId: 'lead-admin-check',
    email: 'client@example.co.za',
    project: 'Sandton Tower Scan',
    estimate: 'R 32 000 – R 44 000',
  });
  const adminText = leadNotifyText({
    leadId: 'lead-admin-check',
    email: 'client@example.co.za',
    project: 'Sandton Tower Scan',
    estimate: 'R 32 000 – R 44 000',
  });

  assert.doesNotMatch(adminHtml, /on behalf of Isaiah Mpofu/);
  assert.doesNotMatch(adminHtml, /2018\/643721\/07/);
  assert.doesNotMatch(adminHtml, /\+27 82 733 6873/);
  assert.doesNotMatch(adminText, /on behalf of Isaiah Mpofu/);
  assert.doesNotMatch(adminText, /2018\/643721\/07/);
});

test('clientManualReviewHtml and clientManualReviewText withhold pricing and edit links while rendering full recap and signature', () => {
  const args = {
    project: 'Sandton Office As-Built',
    area: 850,
    complexity: 'Commercial/Retail/Residential',
    company: 'TM Renovations',
    email: 'thabo.mokoena@gmail.com',
    phone: '+27 82 555 0144',
    // Even if publicEstimate/estimate somehow exist on payload, they must NEVER leak
    estimate: 'R 28 000,00 – R 38 000,00',
    editUrl: 'https://www.3dscanmetrics.co.za/contact?edit=should-never-appear&token=secret',
    payload: {
      project: 'Sandton Office As-Built',
      location: 'Sandton, Gauteng',
      purpose: 'As-Built Documentation',
      complexity: 'Commercial/Retail/Residential',
      area: '850',
      areaUnknown: false,
      access: 'Standard business hours only',
      safety: 'Standard PPE',
      power: 'Yes',
      accuracy: 'Standard',
      deliverables: ['raw', 'cad'],
      dateMob: '2026-12-20',
      dateDue: '2027-01-15',
      publicEstimate: 'R 28 000,00 – R 38 000,00',
      publicLow: 28000,
      publicMid: 33000,
      publicHigh: 38000,
      _verification: { tier: 'manual_review', emailKind: 'personal' },
    },
  };

  const html = clientManualReviewHtml(args);
  const text = clientManualReviewText(args);

  // Header, brand, on-behalf notice, signature
  assert.match(html, /Scoping Request Received/);
  assert.match(html, /Instant Pricing Engine · Engineer Review/);
  assert.match(html, /Sent via 3D Scan Metrics Instant Estimator/);
  assert.match(html, /on behalf of Isaiah Mpofu/);
  assert.match(html, /verified company email domain/i);
  assert.match(html, /Reply to Our Engineer/);
  assert.match(html, /href="mailto:isaiah@3dscanmetrics\.co\.za\?/);
  assert.match(html, /1\.<\/span> Project Scope &amp; Site/);
  assert.match(html, /4\.<\/span> Target Schedule/);
  assert.match(html, /2018\/643721\/07/);
  assert.match(html, />Isaiah Mpofu</);

  // ZERO pricing or edit link leakage
  assert.doesNotMatch(html, /28\s?000|33\s?000|38\s?000|R\s?28/);
  assert.doesNotMatch(html, /Edit Your Answers|should-never-appear|contact\?edit=/);
  assert.doesNotMatch(html, /_verification/);

  assert.match(text, /SCOPING REQUEST RECEIVED/);
  assert.match(text, /Sent via 3D Scan Metrics Instant Estimator · on behalf of Isaiah Mpofu/);
  assert.match(text, /Reply to Our Engineer \(isaiah@3dscanmetrics\.co\.za\)/);
  assert.match(text, /1\. PROJECT SCOPE & SITE/);
  assert.match(text, /Isaiah Mpofu/);
  assert.doesNotMatch(text, /28\s?000|33\s?000|38\s?000|R\s?28/);
  assert.doesNotMatch(text, /Edit Your Answers|should-never-appear|contact\?edit=/);
});

test('leadNotifyHtml and leadNotifyText render manual_review and flagged verification banners and escape XSS in reasons', () => {
  const baseLead = {
    leadId: 'lead-verif-1',
    email: 'thabo.mokoena@gmail.com',
    phone: '+27 82 555 0144',
    project: 'Sandton Office As-Built',
    company: 'TM Renovations',
    estimate: 'R 28 000,00 – R 38 000,00',
    payload: {
      contact_name: 'Thabo Mokoena',
      area: '850',
      deliverables: ['raw', 'cad'],
      _verification: { tier: 'manual_review', emailKind: 'personal' },
      hp_website: '',
      formElapsedMs: 22000,
    },
  };

  // Manual review banner
  const manualHtml = leadNotifyHtml({
    ...baseLead,
    verification: {
      tier: 'manual_review',
      emailKind: 'personal',
      reasons: ['Personal email domain — automated pricing withheld for manual engineer review'],
    },
  });
  const manualText = leadNotifyText({
    ...baseLead,
    verification: {
      tier: 'manual_review',
      emailKind: 'personal',
      reasons: ['Personal email domain — automated pricing withheld for manual engineer review'],
    },
  });

  assert.match(manualHtml, /MetricsCRM · Manual Review Required/);
  assert.match(manualHtml, /WITHHELD<\/strong> from the client \(personal email domain\)/);
  assert.match(manualHtml, /R 28 000,00 – R 38 000,00/);
  assert.doesNotMatch(manualHtml, /Additional Details|formElapsedMs|hp_website|_verification/);
  assert.match(manualText, /LEAD GUARD ALERT · MANUAL REVIEW REQUIRED/);
  assert.match(manualText, /R 28 000,00 – R 38 000,00/);

  // Flagged banner with XSS payload in reason
  const flaggedVerification = {
    tier: 'flagged',
    emailKind: 'burner',
    reasons: [
      'Apple Hide My Email / burner alias pattern (icloud.com)',
      'Placeholder contact name ("<script>alert(1)</script>")',
    ],
  };
  const flaggedHtml = leadNotifyHtml({
    ...baseLead,
    email: 'modeller_spawns_09@icloud.com',
    verification: flaggedVerification,
  });
  const flaggedText = leadNotifyText({
    ...baseLead,
    email: 'modeller_spawns_09@icloud.com',
    verification: flaggedVerification,
  });

  assert.match(flaggedHtml, /MetricsCRM · Flagged Submission/);
  assert.match(flaggedHtml, /No automated estimate email or edit link was sent to the submitter/);
  assert.match(flaggedHtml, /saved as <strong[^>]*>closed<\/strong>/);
  assert.match(flaggedHtml, /Apple Hide My Email \/ burner alias pattern/);
  assert.match(flaggedHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.doesNotMatch(flaggedHtml, /<script>alert\(1\)<\/script>/);
  // Isaiah still sees the indicative range for context
  assert.match(flaggedHtml, /R 28 000,00 – R 38 000,00/);

  assert.match(flaggedText, /LEAD GUARD ALERT · FLAGGED SUBMISSION/);
  assert.match(flaggedText, /Apple Hide My Email \/ burner alias pattern/);
  assert.match(flaggedText, /R 28 000,00 – R 38 000,00/);

  // Admin Reply by Email mailto draft MUST omit indicative range for manual_review & flagged,
  // while still including it for instant leads
  const manualMailto = manualHtml.match(/href="(mailto:thabo\.mokoena@gmail\.com\?[^"]+)"/);
  assert.ok(manualMailto, 'Expected reply mailto CTA for manual_review lead');
  const decodedManualMailto = decodeURIComponent(manualMailto[1].replaceAll('&amp;', '&'));
  assert.doesNotMatch(decodedManualMailto, /indicative range|28\s?000|38\s?000/i);

  const flaggedMailto = flaggedHtml.match(/href="(mailto:modeller_spawns_09@icloud\.com\?[^"]+)"/);
  assert.ok(flaggedMailto, 'Expected reply mailto CTA for flagged lead');
  const decodedFlaggedMailto = decodeURIComponent(flaggedMailto[1].replaceAll('&amp;', '&'));
  assert.doesNotMatch(decodedFlaggedMailto, /indicative range|28\s?000|38\s?000/i);

  const instantHtml = leadNotifyHtml({
    ...baseLead,
    email: 'ops@corporate.co.za',
    verification: { tier: 'instant', emailKind: 'business', reasons: [] },
  });
  const instantMailto = instantHtml.match(/href="(mailto:ops@corporate\.co\.za\?[^"]+)"/);
  assert.ok(instantMailto, 'Expected reply mailto CTA for instant lead');
  const decodedInstantMailto = decodeURIComponent(instantMailto[1].replaceAll('&amp;', '&'));
  assert.match(decodedInstantMailto, /indicative range: R 28 000,00 – R 38 000,00/);
});

test('leadNotifyHtml and leadNotifyText render Submission Network (Admin Only) card, fall back to payload._origin, and escape XSS', () => {
  const origin = {
    ip: '105.245.10.22',
    city: 'Pretoria',
    region: 'Gauteng',
    country: 'ZA',
    asn: 'AS36994',
    isp: 'Vodacom',
    timezone: 'Africa/Johannesburg',
  };

  const baseLead = {
    leadId: 'lead-origin-1',
    email: 'ops@factory.co.za',
    phone: '+27 82 555 0199',
    project: 'Pretoria Plant Scan',
    company: 'Factory SA',
    estimate: 'R 45 000 – R 60 000',
    payload: {
      contact_name: 'Kagiso',
      area: '1500',
      deliverables: ['raw', 'cad'],
      _origin: origin,
    },
  };

  // Explicit origin argument
  const html = leadNotifyHtml({ ...baseLead, origin });
  const text = leadNotifyText({ ...baseLead, origin });

  assert.match(html, /SUBMISSION NETWORK &middot; ADMIN ONLY/);
  assert.match(html, /#c2410c/i);
  assert.match(html, /#f8fafc/i);
  assert.match(html, /1px solid #e2e8f0/i);
  assert.match(html, /Pretoria, Gauteng, ZA/);
  assert.match(html, /Vodacom \(AS36994\)/);
  assert.match(html, /Consolas, Monaco, monospace/);
  assert.match(html, /105\.245\.10\.22/);
  // Must NOT leak into Section 5 Additional Details
  assert.doesNotMatch(html, /Additional Details|_origin/);
  // Card must appear after questionnaire and before MetricsCRM footer note
  assert.ok(
    html.indexOf('Target Schedule') < html.indexOf('SUBMISSION NETWORK &middot; ADMIN ONLY'),
    'Expected Submission Network card after questionnaire'
  );
  assert.ok(
    html.indexOf('SUBMISSION NETWORK &middot; ADMIN ONLY') < html.indexOf('Open MetricsCRM'),
    'Expected Submission Network card before MetricsCRM footer note'
  );

  assert.match(text, /SUBMISSION NETWORK \(Admin Only\)/);
  assert.match(text, /Location:\s+Pretoria, Gauteng, ZA/);
  assert.match(text, /Network \/ ISP:\s+Vodacom \(AS36994\)/);
  assert.match(text, /IP Address:\s+105\.245\.10\.22/);
  assert.doesNotMatch(text, /ADDITIONAL DETAILS|_origin/);

  // Fallback to payload._origin when origin arg is omitted
  const fallbackHtml = leadNotifyHtml(baseLead);
  const fallbackText = leadNotifyText(baseLead);
  assert.match(fallbackHtml, /Pretoria, Gauteng, ZA/);
  assert.match(fallbackHtml, /Vodacom \(AS36994\)/);
  assert.match(fallbackHtml, /105\.245\.10\.22/);
  assert.match(fallbackText, /SUBMISSION NETWORK \(Admin Only\)/);
  assert.match(fallbackText, /105\.245\.10\.22/);

  // Partial fields omit empty rows cleanly
  const ipOnlyHtml = leadNotifyHtml({
    ...baseLead,
    payload: { contact_name: 'Kagiso', area: '1500' },
    origin: { ip: '198.51.100.7', city: '', region: '', country: '', asn: '', isp: '' },
  });
  assert.match(ipOnlyHtml, /SUBMISSION NETWORK &middot; ADMIN ONLY/);
  assert.match(ipOnlyHtml, /198\.51\.100\.7/);
  assert.doesNotMatch(ipOnlyHtml, />Location</);
  assert.doesNotMatch(ipOnlyHtml, />Network \/ ISP</);

  // Empty origin renders no card at all
  const emptyOriginHtml = leadNotifyHtml({
    ...baseLead,
    payload: { contact_name: 'Kagiso', area: '1500' },
    origin: { ip: '', city: '', region: '', country: '', asn: '', isp: '', timezone: 'Africa/Johannesburg' },
  });
  assert.doesNotMatch(emptyOriginHtml, /SUBMISSION NETWORK/);

  // XSS escaping in city, isp, ip
  const xssOrigin = {
    ip: '<script>alert("ip")</script>',
    city: '<script>alert("city")</script>',
    region: '<b>Gauteng</b>',
    country: 'ZA',
    asn: 'AS36994',
    isp: '<img src=x onerror=alert("isp")>',
  };
  const xssHtml = leadNotifyHtml({
    ...baseLead,
    payload: { contact_name: 'Kagiso', area: '1500' },
    origin: xssOrigin,
  });
  assert.doesNotMatch(xssHtml, /<script>alert\("city"\)<\/script>/);
  assert.doesNotMatch(xssHtml, /<script>alert\("ip"\)<\/script>/);
  assert.doesNotMatch(xssHtml, /<img src=x onerror=alert\("isp"\)>/);
  assert.match(xssHtml, /&lt;script&gt;alert\(&quot;city&quot;\)&lt;\/script&gt;/);
  assert.match(xssHtml, /&lt;img src=x onerror=alert\(&quot;isp&quot;\)&gt;/);
  assert.match(xssHtml, /&lt;script&gt;alert\(&quot;ip&quot;\)&lt;\/script&gt;/);
});

test('client estimate and manual review emails NEVER leak _origin, IP, ISP, or Submission Network', () => {
  const origin = {
    ip: '105.245.10.22',
    city: 'Pretoria',
    region: 'Gauteng',
    country: 'ZA',
    asn: 'AS36994',
    isp: 'Vodacom',
    timezone: 'Africa/Johannesburg',
  };

  const sharedArgs = {
    project: 'Cape Town Depot Scan',
    area: 1200,
    complexity: 'Commercial/Retail/Residential',
    estimate: 'R 32 000 – R 44 000',
    company: 'Depot Logistics',
    email: 'ops@depot.co.za',
    phone: '+27 82 555 0112',
    editUrl: 'https://www.3dscanmetrics.co.za/contact?edit=lead-99&token=1999999999.abc',
    origin,
    payload: {
      project: 'Cape Town Depot Scan',
      location: 'Bellville, Cape Town',
      area: '1200',
      complexity: 'Commercial/Retail/Residential',
      deliverables: ['raw', 'cad'],
      _origin: origin,
    },
  };

  const outputs = [
    clientEstimateHtml(sharedArgs),
    clientEstimateText(sharedArgs),
    clientManualReviewHtml(sharedArgs),
    clientManualReviewText(sharedArgs),
  ];

  for (const out of outputs) {
    assert.doesNotMatch(out, /105\.245\.10\.22/);
    assert.doesNotMatch(out, /Vodacom|AS36994/);
    assert.doesNotMatch(out, /_origin|SUBMISSION NETWORK|ADMIN ONLY/i);
    assert.doesNotMatch(out, /Pretoria, Gauteng, ZA/);
  }
});

test('accuracy requirement labels format Standard and High Precision clearly while preserving legacy values', () => {
  const standardLabel = 'Standard — Hybrid TLS Control + SLAM Infill (±5–10mm)';
  const highPrecisionLabel = 'High Precision — Terrestrial TLS Only (±2mm)';
  const legacyLabel = 'High (+/- 2mm)';

  const baseArgs = {
    leadId: 'lead-acc-1',
    project: 'Industrial Mill Scan',
    area: 1200,
    complexity: 'Industrial Facility / Plant',
    estimate: 'R 48 000 – R 64 000',
    company: 'MillWorks SA',
    email: 'ops@millworks.co.za',
    phone: '+27 82 555 0177',
  };

  // Standard
  const stdPayload = { project: baseArgs.project, area: '1200', accuracy: 'Standard', deliverables: ['raw'] };
  for (const out of [
    clientEstimateHtml({ ...baseArgs, payload: stdPayload }),
    clientEstimateText({ ...baseArgs, payload: stdPayload }),
    leadNotifyHtml({ ...baseArgs, payload: stdPayload }),
    leadNotifyText({ ...baseArgs, payload: stdPayload }),
  ]) {
    assert.ok(out.includes(standardLabel), `Expected Standard accuracy label in output`);
  }

  // High Precision
  const hpPayload = { project: baseArgs.project, area: '1200', accuracy: 'High Precision', deliverables: ['raw'] };
  for (const out of [
    clientEstimateHtml({ ...baseArgs, payload: hpPayload }),
    clientEstimateText({ ...baseArgs, payload: hpPayload }),
    leadNotifyHtml({ ...baseArgs, payload: hpPayload }),
    leadNotifyText({ ...baseArgs, payload: hpPayload }),
  ]) {
    assert.ok(out.includes(highPrecisionLabel), `Expected High Precision accuracy label in output`);
  }

  // Legacy custom value preserved verbatim
  const legacyPayload = { project: baseArgs.project, area: '1200', accuracy: legacyLabel, deliverables: ['raw'] };
  for (const out of [
    clientEstimateHtml({ ...baseArgs, payload: legacyPayload }),
    clientEstimateText({ ...baseArgs, payload: legacyPayload }),
    leadNotifyHtml({ ...baseArgs, payload: legacyPayload }),
    leadNotifyText({ ...baseArgs, payload: legacyPayload }),
  ]) {
    assert.ok(out.includes(legacyLabel), `Expected legacy accuracy label to stay intact`);
  }

  // Revision diffs use human-readable labels for Standard <-> High Precision and preserve legacy strings
  const stdToHpDiff = computeLeadChanges(stdPayload, hpPayload, 'R 48 000', 'R 64 000');
  const accChange = stdToHpDiff.find((c) => c.label === 'Accuracy Requirement');
  assert.deepEqual(accChange, {
    label: 'Accuracy Requirement',
    from: standardLabel,
    to: highPrecisionLabel,
  });

  // Case-insensitive match should not produce a spurious diff
  const caseOnlyDiff = computeLeadChanges(
    { ...stdPayload, accuracy: 'standard' },
    { ...stdPayload, accuracy: 'Standard' },
    'R 48 000',
    'R 48 000'
  );
  assert.equal(caseOnlyDiff.find((c) => c.label === 'Accuracy Requirement'), undefined);

  // Legacy -> High Precision diff preserves legacy string on "from" side
  const legacyDiff = computeLeadChanges(legacyPayload, hpPayload, 'R 48 000', 'R 64 000');
  assert.deepEqual(legacyDiff.find((c) => c.label === 'Accuracy Requirement'), {
    label: 'Accuracy Requirement',
    from: legacyLabel,
    to: highPrecisionLabel,
  });
});
