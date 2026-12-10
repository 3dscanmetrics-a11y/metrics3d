import test from 'node:test';
import assert from 'node:assert/strict';

import { handleQuote, sanitizeEditablePayload, resolveFromEmail } from '../src/quote.js';
import { createEditToken } from '../src/token.js';

function createMockDb(initialLeads = [], { forceUpdateChanges } = {}) {
  const leads = new Map(initialLeads.map((row) => [row.id, { ...row }]));

  return {
    leads,
    prepare(sql) {
      return {
        _params: [],
        bind(...params) {
          this._params = params;
          return this;
        },
        async first() {
          if (sql.includes('FROM pricing_config')) {
            return null;
          }
          if (sql.includes('FROM leads WHERE id = ?')) {
            const id = this._params[0];
            const row = leads.get(id);
            return row ? { ...row } : null;
          }
          return null;
        },
        async run() {
          if (sql.startsWith('INSERT INTO leads')) {
            const [
              id,
              email,
              phone,
              project,
              company,
              contact_name,
              site_location,
              area,
              complexity,
              deliverables_json,
              payload_json,
              estimate_zar,
              estimate_formatted,
              estimate_low,
              estimate_high,
              field_days,
              process_days,
            ] = this._params;
            leads.set(id, {
              id,
              email,
              phone,
              project,
              company,
              contact_name,
              site_location,
              area,
              complexity,
              deliverables_json,
              payload_json,
              estimate_zar,
              estimate_formatted,
              estimate_low,
              estimate_high,
              field_days,
              process_days,
              status: 'new',
            });
            return { success: true, meta: { changes: 1 } };
          }

          if (sql.startsWith('UPDATE leads SET')) {
            if (typeof forceUpdateChanges === 'number') {
              return { success: true, meta: { changes: forceUpdateChanges } };
            }
            const [
              email,
              phone,
              project,
              company,
              contact_name,
              site_location,
              area,
              complexity,
              deliverables_json,
              payload_json,
              estimate_zar,
              estimate_formatted,
              estimate_low,
              estimate_high,
              field_days,
              process_days,
              id,
            ] = this._params;
            const existing = leads.get(id);
            if (!existing || existing.status !== 'new') {
              return { success: true, meta: { changes: 0 } };
            }
            leads.set(id, {
              ...existing,
              email,
              phone,
              project,
              company,
              contact_name,
              site_location,
              area,
              complexity,
              deliverables_json,
              payload_json,
              estimate_zar,
              estimate_formatted,
              estimate_low,
              estimate_high,
              field_days,
              process_days,
            });
            return { success: true, meta: { changes: 1 } };
          }

          return { success: true, meta: { changes: 0 } };
        },
      };
    },
  };
}

function createCtx() {
  const pending = [];
  return {
    waitUntil(promise) {
      pending.push(promise);
    },
    async flush() {
      await Promise.all(pending);
    },
  };
}

test('OPTIONS /api/quote advertises GET, POST, PUT, OPTIONS', async () => {
  const res = await handleQuote(new Request('https://www.3dscanmetrics.co.za/api/quote', { method: 'OPTIONS' }), {}, createCtx());
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Methods'), 'GET, POST, PUT, OPTIONS');
});

test('POST -> GET -> PUT /api/quote full round-trip with signed edit link and revision emails', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
    EDIT_TOKEN_SECRET: 'test-edit-secret-for-roundtrip-12345',
    RESEND_API_KEY: 're_test_key',
    LEAD_NOTIFY_EMAIL: 'isaiah@3dscanmetrics.co.za',
  };

  const sentEmails = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    sentEmails.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ id: `email-${sentEmails.length}` }) };
  };

  try {
    // 1. POST creates a new lead and emails client with recap + signed edit link
    const postCtx = createCtx();
    const postReq = new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.10',
      },
      body: JSON.stringify({
        email: 'client@warehouse.co.za',
        phone: '+27 82 555 0111',
        project: 'Midrand Distribution Centre',
        location: 'Midrand, Gauteng',
        company: 'LogiGroup',
        contact: 'Sipho',
        contact_name: 'Sipho',
        area: '1000',
        areaUnknown: false,
        complexity: 'Commercial/Retail/Residential',
        purpose: 'As-Built Documentation',
        access: 'Standard business hours only',
        safety: 'Standard PPE',
        power: 'Yes',
        accuracy: 'Standard',
        deliverables: ['raw', 'cad'],
        systems: [],
        dateMob: '2026-12-12',
        dateDue: '2027-01-10',
      }),
    });

    const postRes = await handleQuote(postReq, env, postCtx);
    assert.equal(postRes.status, 200);
    const postData = await postRes.json();
    assert.equal(postData.success, true);
    assert.ok(postData.leadId);
    await postCtx.flush();

    assert.equal(sentEmails.length, 2);
    const [clientPostEmail, adminPostEmail] = sentEmails;
    assert.equal(clientPostEmail.from, '3D Scan Metrics <estimates@3dscanmetrics.co.za>');
    assert.equal(clientPostEmail.to, 'client@warehouse.co.za');
    assert.equal(clientPostEmail.reply_to, 'isaiah@3dscanmetrics.co.za');
    assert.match(clientPostEmail.subject, /Indicative Scoping Estimate - Midrand Distribution Centre/);
    assert.ok(clientPostEmail.text, 'Expected plain-text version of client estimate');
    assert.match(clientPostEmail.html, /Edit Your Answers/);
    assert.match(clientPostEmail.html, /Your submitted questionnaire/);
    assert.equal(adminPostEmail.from, '3D Scan Metrics <estimates@3dscanmetrics.co.za>');
    assert.equal(adminPostEmail.to, 'isaiah@3dscanmetrics.co.za');
    assert.equal(adminPostEmail.reply_to, 'client@warehouse.co.za');

    // Extract signed edit URL from client plain-text email
    const editUrlMatch = clientPostEmail.text.match(/https:\/\/www\.3dscanmetrics\.co\.za\/contact\?edit=[^\s]+/);
    assert.ok(editUrlMatch, 'Expected edit URL in client email');
    const parsedEditUrl = new URL(editUrlMatch[0]);
    const editLeadId = parsedEditUrl.searchParams.get('edit');
    const editToken = parsedEditUrl.searchParams.get('token');
    assert.equal(editLeadId, postData.leadId);
    assert.ok(editToken);

    // 2. GET loads sanitized editable payload with Cache-Control: no-store
    const getReq = new Request(
      `https://www.3dscanmetrics.co.za/api/quote?id=${encodeURIComponent(editLeadId)}&token=${encodeURIComponent(editToken)}`,
      { method: 'GET' }
    );
    const getRes = await handleQuote(getReq, env, createCtx());
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('Cache-Control'), 'no-store');
    const getData = await getRes.json();
    assert.equal(getData.success, true);
    assert.equal(getData.leadId, postData.leadId);
    assert.equal(getData.status, 'new');
    assert.equal(getData.payload.project, 'Midrand Distribution Centre');
    assert.equal(getData.payload.publicEstimate, undefined);
    assert.equal(getData.payload.publicLow, undefined);

    // 3. PUT updates the lead, recalculates estimate, and sends revised emails + diff alert
    sentEmails.length = 0;
    const putCtx = createCtx();
    const putReq = new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.11',
      },
      body: JSON.stringify({
        leadId: editLeadId,
        token: editToken,
        email: 'client@warehouse.co.za',
        phone: '+27 82 555 0111',
        project: 'Midrand Distribution Centre Phase 2',
        location: 'Midrand, Gauteng',
        company: 'LogiGroup',
        contact: 'Sipho',
        contact_name: 'Sipho',
        area: '4500',
        areaUnknown: false,
        complexity: 'Industrial Facility / Plant',
        purpose: 'Scan-to-BIM',
        access: 'After hours / Weekend',
        safety: 'Full induction',
        power: 'Yes',
        accuracy: 'High (+/- 2mm)',
        deliverables: ['raw', 'cad', 'bim'],
        bimLevel: '300',
        systems: ['architectural', 'structural'],
        dateMob: '2026-12-18',
        dateDue: '2027-01-31',
      }),
    });

    const putRes = await handleQuote(putReq, env, putCtx);
    assert.equal(putRes.status, 200);
    assert.equal(putRes.headers.get('Cache-Control'), 'no-store');
    const putData = await putRes.json();
    assert.equal(putData.success, true);
    assert.equal(putData.updated, true);
    assert.equal(putData.leadId, postData.leadId);
    assert.equal(putData.previousEstimate, postData.estimate);
    assert.notEqual(putData.estimate, postData.estimate);
    await putCtx.flush();

    // Ensure token & leadId are NEVER stored in payload_json
    const updatedRow = db.leads.get(postData.leadId);
    const storedPayload = JSON.parse(updatedRow.payload_json);
    assert.equal(storedPayload.token, undefined);
    assert.equal(storedPayload.leadId, undefined);
    assert.equal(updatedRow.project, 'Midrand Distribution Centre Phase 2');

    // Verify revision emails
    assert.equal(sentEmails.length, 2);
    const [clientPutEmail, adminPutEmail] = sentEmails;
    assert.equal(clientPutEmail.from, '3D Scan Metrics <estimates@3dscanmetrics.co.za>');
    assert.equal(clientPutEmail.reply_to, 'isaiah@3dscanmetrics.co.za');
    assert.match(clientPutEmail.subject, /^Updated Scoping Estimate - Midrand Distribution Centre Phase 2$/);
    assert.match(clientPutEmail.html, /Your Updated Scoping Estimate/);
    assert.match(clientPutEmail.html, /Edit Your Answers/);
    assert.ok(clientPutEmail.text);

    assert.equal(adminPutEmail.from, '3D Scan Metrics <estimates@3dscanmetrics.co.za>');
    assert.equal(adminPutEmail.reply_to, 'client@warehouse.co.za');
    assert.match(adminPutEmail.subject, /^Lead updated by client: Midrand Distribution Centre Phase 2 \(.+ -> .+\)$/);
    assert.match(adminPutEmail.html, /Lead Updated by Client/);
    assert.match(adminPutEmail.html, /Changes Made by Client/);
    assert.match(adminPutEmail.html, /1,000 sqm/);
    assert.match(adminPutEmail.html, /4,500 sqm/);
    assert.match(adminPutEmail.text, /CHANGES MADE BY CLIENT/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('GET and PUT /api/quote enforce auth (401), not found (404), locked status (409 no PII), and race protection', async () => {
  const envBase = {
    EDIT_TOKEN_SECRET: 'test-secret-lock-checks-98765',
  };

  const lockedLead = {
    id: 'lead-locked-1',
    status: 'contacted',
    email: 'secret-pii@client.co.za',
    phone: '+27 82 999 8888',
    project: 'Locked Project',
    company: 'Secret Co',
    contact_name: 'Private Name',
    estimate_formatted: 'R 50 000 – R 70 000',
    payload_json: JSON.stringify({
      email: 'secret-pii@client.co.za',
      phone: '+27 82 999 8888',
      project: 'Locked Project',
    }),
  };

  const db = createMockDb([lockedLead]);
  const env = { ...envBase, DB: db };

  // 401 on invalid token
  const badGet = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote?id=lead-locked-1&token=bad.token', { method: 'GET' }),
    env,
    createCtx()
  );
  assert.equal(badGet.status, 401);
  assert.equal(badGet.headers.get('Cache-Control'), 'no-store');

  // 401 on expired token
  const expiredToken = await createEditToken(env, 'lead-locked-1', -30);
  const expGet = await handleQuote(
    new Request(
      `https://www.3dscanmetrics.co.za/api/quote?id=lead-locked-1&token=${encodeURIComponent(expiredToken)}`,
      { method: 'GET' }
    ),
    env,
    createCtx()
  );
  assert.equal(expGet.status, 401);

  // 404 on missing lead with valid token
  const missingToken = await createEditToken(env, 'lead-does-not-exist');
  const notFoundGet = await handleQuote(
    new Request(
      `https://www.3dscanmetrics.co.za/api/quote?id=lead-does-not-exist&token=${encodeURIComponent(missingToken)}`,
      { method: 'GET' }
    ),
    env,
    createCtx()
  );
  assert.equal(notFoundGet.status, 404);

  // 409 on locked lead without exposing PII
  const lockedToken = await createEditToken(env, 'lead-locked-1');
  const lockedGet = await handleQuote(
    new Request(
      `https://www.3dscanmetrics.co.za/api/quote?id=lead-locked-1&token=${encodeURIComponent(lockedToken)}`,
      { method: 'GET' }
    ),
    env,
    createCtx()
  );
  assert.equal(lockedGet.status, 409);
  assert.equal(lockedGet.headers.get('Cache-Control'), 'no-store');
  const lockedBody = await lockedGet.json();
  assert.equal(lockedBody.locked, true);
  assert.equal(lockedBody.status, 'contacted');
  assert.equal(lockedBody.project, 'Locked Project');
  assert.equal(lockedBody.estimate, 'R 50 000 – R 70 000');
  assert.equal(lockedBody.email, undefined);
  assert.equal(lockedBody.phone, undefined);
  assert.equal(lockedBody.payload, undefined);
  assert.doesNotMatch(JSON.stringify(lockedBody), /secret-pii|999 8888|Private Name|Secret Co/);

  // 409 on PUT when race condition causes UPDATE WHERE status='new' to affect 0 rows
  const raceLead = {
    ...lockedLead,
    id: 'lead-race-1',
    status: 'new',
  };
  const raceDb = createMockDb([raceLead], { forceUpdateChanges: 0 });
  const raceEnv = { ...envBase, DB: raceDb };
  const raceToken = await createEditToken(raceEnv, 'lead-race-1');

  const racePut = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.50',
      },
      body: JSON.stringify({
        leadId: 'lead-race-1',
        token: raceToken,
        email: 'client@example.co.za',
        project: 'Updated During Race',
        area: '500',
      }),
    }),
    raceEnv,
    createCtx()
  );
  assert.equal(racePut.status, 409);
  assert.equal(racePut.headers.get('Cache-Control'), 'no-store');
  const raceData = await racePut.json();
  assert.equal(raceData.locked, true);
});

test('sanitizeEditablePayload only allows calculator fields and maps site_location fallback', () => {
  const sanitized = sanitizeEditablePayload({
    email: 'a@b.co.za',
    project: 'Demo',
    site_location: 'Durban',
    publicEstimate: 'R 10 000',
    publicLow: 8000,
    token: 'should-strip',
    leadId: 'should-strip',
    __proto__: {},
  });

  assert.deepEqual(sanitized, {
    email: 'a@b.co.za',
    project: 'Demo',
    location: 'Durban',
  });
});

test('POST and PUT /api/quote respect env.FROM_EMAIL while preserving Reply-To headers', async () => {
  const db = createMockDb();
  const customFrom = '3D Scan Metrics Custom <quotes@3dscanmetrics.co.za>';
  const env = {
    DB: db,
    EDIT_TOKEN_SECRET: 'test-edit-secret-from-override-67890',
    RESEND_API_KEY: 're_test_key',
    LEAD_NOTIFY_EMAIL: 'isaiah@3dscanmetrics.co.za',
    FROM_EMAIL: customFrom,
  };

  const sentEmails = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    sentEmails.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ id: `email-${sentEmails.length}` }) };
  };

  try {
    const postCtx = createCtx();
    const postRes = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.70',
        },
        body: JSON.stringify({
          email: 'ops@factory.co.za',
          project: 'Pretoria Plant Scan',
          area: '1200',
        }),
      }),
      env,
      postCtx
    );
    assert.equal(postRes.status, 200);
    const postData = await postRes.json();
    await postCtx.flush();

    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[0].from, customFrom);
    assert.equal(sentEmails[0].to, 'ops@factory.co.za');
    assert.equal(sentEmails[0].reply_to, 'isaiah@3dscanmetrics.co.za');
    assert.equal(sentEmails[1].from, customFrom);
    assert.equal(sentEmails[1].to, 'isaiah@3dscanmetrics.co.za');
    assert.equal(sentEmails[1].reply_to, 'ops@factory.co.za');

    const editToken = await createEditToken(env, postData.leadId);
    sentEmails.length = 0;

    const putCtx = createCtx();
    const putRes = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.71',
        },
        body: JSON.stringify({
          leadId: postData.leadId,
          token: editToken,
          email: 'ops@factory.co.za',
          project: 'Pretoria Plant Scan Revised',
          area: '1800',
        }),
      }),
      env,
      putCtx
    );
    assert.equal(putRes.status, 200);
    await putCtx.flush();

    assert.equal(sentEmails.length, 2);
    assert.equal(sentEmails[0].from, customFrom);
    assert.equal(sentEmails[0].to, 'ops@factory.co.za');
    assert.equal(sentEmails[0].reply_to, 'isaiah@3dscanmetrics.co.za');
    assert.equal(sentEmails[1].from, customFrom);
    assert.equal(sentEmails[1].to, 'isaiah@3dscanmetrics.co.za');
    assert.equal(sentEmails[1].reply_to, 'ops@factory.co.za');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST and PUT /api/quote fall back to default From address when env.FROM_EMAIL is whitespace-only or invalid', async () => {
  const defaultFrom = '3D Scan Metrics <estimates@3dscanmetrics.co.za>';
  const invalidFromValues = ['   ', 'bad-sender', 'Test <ok@3dscanmetrics.co.za>\r\n'];

  // Direct helper checks for additional edge cases
  assert.equal(resolveFromEmail(undefined), defaultFrom);
  assert.equal(resolveFromEmail(null), defaultFrom);
  assert.equal(resolveFromEmail(12345), defaultFrom);
  assert.equal(resolveFromEmail('   '), defaultFrom);
  assert.equal(resolveFromEmail('bad-sender'), defaultFrom);
  assert.equal(resolveFromEmail('Test <ok@3dscanmetrics.co.za>\r\n'), defaultFrom);
  assert.equal(resolveFromEmail('Test\nLine <ok@3dscanmetrics.co.za>'), defaultFrom);
  assert.equal(resolveFromEmail('<ok@3dscanmetrics.co.za>'), defaultFrom);
  assert.equal(resolveFromEmail('Test <bad-email>'), defaultFrom);
  assert.equal(resolveFromEmail('Test <ok@3dscanmetrics.co.za> extra'), defaultFrom);
  assert.equal(resolveFromEmail('  estimates@3dscanmetrics.co.za  '), 'estimates@3dscanmetrics.co.za');
  assert.equal(
    resolveFromEmail('  3D Scan Metrics Custom <quotes@3dscanmetrics.co.za>  '),
    '3D Scan Metrics Custom <quotes@3dscanmetrics.co.za>'
  );

  const sentEmails = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    sentEmails.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ id: `email-${sentEmails.length}` }) };
  };

  try {
    for (let i = 0; i < invalidFromValues.length; i += 1) {
      const badFrom = invalidFromValues[i];
      const db = createMockDb();
      const env = {
        DB: db,
        EDIT_TOKEN_SECRET: `test-edit-secret-invalid-from-${i}`,
        RESEND_API_KEY: 're_test_key',
        LEAD_NOTIFY_EMAIL: 'isaiah@3dscanmetrics.co.za',
        FROM_EMAIL: badFrom,
      };

      sentEmails.length = 0;
      const postCtx = createCtx();
      const postRes = await handleQuote(
        new Request('https://www.3dscanmetrics.co.za/api/quote', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': `198.51.100.${100 + i * 2}`,
          },
          body: JSON.stringify({
            email: 'ops@factory.co.za',
            project: `Fallback Test ${i}`,
            area: '900',
          }),
        }),
        env,
        postCtx
      );
      assert.equal(postRes.status, 200);
      const postData = await postRes.json();
      await postCtx.flush();

      assert.equal(sentEmails.length, 2);
      assert.equal(sentEmails[0].from, defaultFrom);
      assert.equal(sentEmails[1].from, defaultFrom);

      const editToken = await createEditToken(env, postData.leadId);
      sentEmails.length = 0;

      const putCtx = createCtx();
      const putRes = await handleQuote(
        new Request('https://www.3dscanmetrics.co.za/api/quote', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': `198.51.100.${101 + i * 2}`,
          },
          body: JSON.stringify({
            leadId: postData.leadId,
            token: editToken,
            email: 'ops@factory.co.za',
            project: `Fallback Test ${i} Revised`,
            area: '1400',
          }),
        }),
        env,
        putCtx
      );
      assert.equal(putRes.status, 200);
      await putCtx.flush();

      assert.equal(sentEmails.length, 2);
      assert.equal(sentEmails[0].from, defaultFrom);
      assert.equal(sentEmails[1].from, defaultFrom);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});
