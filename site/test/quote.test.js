import test from 'node:test';
import assert from 'node:assert/strict';

import {
  handleQuote,
  sanitizeEditablePayload,
  resolveFromEmail,
  extractRequestOrigin,
} from '../src/quote.js';
import { createEditToken } from '../src/token.js';

function createMockDb(initialLeads = [], { forceUpdateChanges, failLogsTable = false } = {}) {
  const leads = new Map(initialLeads.map((row) => [row.id, { ...row }]));
  const logs = [];

  return {
    leads,
    logs,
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
          if (sql.includes('FROM ai_automation_logs')) {
            if (failLogsTable) {
              throw new Error('no such table: ai_automation_logs');
            }
            const entityId = this._params[0];
            if (sql.includes("action_type = 'QUOTE_SUBMIT'")) {
              const cnt = logs.filter(
                (r) =>
                  r.entity_type === 'quote_ip' &&
                  r.entity_id === entityId &&
                  r.action_type === 'QUOTE_SUBMIT'
              ).length;
              return { cnt };
            }
            if (sql.includes("action_type = 'CLIENT_EDIT'")) {
              const cnt = logs.filter(
                (r) =>
                  r.entity_type === 'lead' &&
                  r.entity_id === entityId &&
                  r.action_type === 'CLIENT_EDIT'
              ).length;
              return { cnt };
            }
            return { cnt: 0 };
          }
          if (sql.includes('FROM leads WHERE id = ?')) {
            const id = this._params[0];
            const row = leads.get(id);
            return row ? { ...row } : null;
          }
          return null;
        },
        async run() {
          if (sql.startsWith('INSERT INTO ai_automation_logs')) {
            if (failLogsTable) {
              throw new Error('no such table: ai_automation_logs');
            }
            if (sql.includes("'QUOTE_SUBMIT'")) {
              const [id, entity_id, status, result_json] = this._params;
              logs.push({
                id,
                entity_type: 'quote_ip',
                entity_id,
                action_type: 'QUOTE_SUBMIT',
                status,
                result_json,
              });
            } else if (sql.includes("'CLIENT_EDIT'")) {
              const [id, entity_id, result_json] = this._params;
              logs.push({
                id,
                entity_type: 'lead',
                entity_id,
                action_type: 'CLIENT_EDIT',
                status: 'COMPLETED',
                result_json,
              });
            }
            return { success: true, meta: { changes: 1 } };
          }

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
              status = 'new',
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
              status,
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
    assert.equal(postData.mode, 'instant');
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
    _verification: { tier: 'instant' },
    _origin: { ip: '105.245.10.22', city: 'Pretoria', isp: 'Vodacom' },
    hp_website: 'spam',
    formElapsedMs: 12000,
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

test('POST /api/quote routes personal email lead to manual_review with zero price leakage and no edit link', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
    EDIT_TOKEN_SECRET: 'test-secret-manual-review-111',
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
    const ctx = createCtx();
    const res = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.140',
        },
        body: JSON.stringify({
          email: 'thabo.mokoena@gmail.com',
          phone: '+27 82 555 0144',
          contact: 'Thabo Mokoena',
          company: 'TM Renovations',
          project: 'Sandton Office As-Built',
          location: 'Sandton, Gauteng',
          area: '1000',
          complexity: 'Commercial/Retail/Residential',
          deliverables: ['raw', 'cad'],
          formElapsedMs: 32000,
        }),
      }),
      env,
      ctx
    );

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.mode, 'manual_review');
    assert.ok(data.leadId);
    assert.equal(data.estimate, undefined);
    assert.equal(data.low, undefined);
    assert.equal(data.mid, undefined);
    assert.equal(data.high, undefined);
    await ctx.flush();

    // Lead saved in DB as status='new' with _verification
    const savedLead = db.leads.get(data.leadId);
    assert.ok(savedLead);
    assert.equal(savedLead.status, 'new');
    const storedPayload = JSON.parse(savedLead.payload_json);
    assert.equal(storedPayload._verification.tier, 'manual_review');
    assert.equal(storedPayload.formElapsedMs, undefined);

    // 2 emails: manual-review confirmation to client + admin alert to Isaiah
    assert.equal(sentEmails.length, 2);
    const [clientEmail, adminEmail] = sentEmails;
    assert.equal(clientEmail.to, 'thabo.mokoena@gmail.com');
    assert.equal(clientEmail.reply_to, 'isaiah@3dscanmetrics.co.za');
    assert.equal(clientEmail.subject, 'Scoping Request Received - Sandton Office As-Built');
    assert.match(clientEmail.html, /Scoping Request Received/);
    assert.match(clientEmail.html, /Reply to Our Engineer/);
    assert.doesNotMatch(clientEmail.html, /Edit Your Answers|contact\?edit=/);
    assert.doesNotMatch(clientEmail.html, new RegExp(savedLead.estimate_formatted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.doesNotMatch(clientEmail.text, new RegExp(savedLead.estimate_formatted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));

    assert.equal(adminEmail.to, 'isaiah@3dscanmetrics.co.za');
    assert.match(adminEmail.subject, /^\[Manual Review · Personal Email\] New lead: Sandton Office As-Built \(/);
    assert.match(adminEmail.html, /MetricsCRM · Manual Review Required/);
    assert.match(adminEmail.html, /WITHHELD/);
    assert.ok(adminEmail.html.includes(savedLead.estimate_formatted));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST /api/quote flags spy submission, saves as closed, sends NO client email, and alerts Isaiah', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
    EDIT_TOKEN_SECRET: 'test-secret-flagged-222',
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
    const ctx = createCtx();
    const res = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.141',
        },
        body: JSON.stringify({
          email: 'modeller_spawns_09@icloud.com',
          phone: '0821234567',
          contact: 'Jane Doe',
          company: 'Ta dah',
          project: 'Estimate calculation',
          location: 'Johannesburg',
          area: '1500',
          complexity: 'Industrial Facility / Plant',
          deliverables: ['raw', 'bim'],
          formElapsedMs: 28000,
        }),
      }),
      env,
      ctx
    );

    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.success, true);
    assert.equal(data.mode, 'manual_review');
    assert.ok(data.leadId);
    assert.equal(data.estimate, undefined);
    assert.equal(data.low, undefined);
    assert.equal(data.mid, undefined);
    assert.equal(data.high, undefined);
    await ctx.flush();

    // Saved in D1 with status='closed' so it never clutters active pipeline or allows edits
    const savedLead = db.leads.get(data.leadId);
    assert.ok(savedLead);
    assert.equal(savedLead.status, 'closed');
    const storedPayload = JSON.parse(savedLead.payload_json);
    assert.equal(storedPayload._verification.tier, 'flagged');
    assert.ok(storedPayload._verification.reasons.length >= 4);

    // ONLY 1 email sent — to Isaiah, ZERO to the submitter
    assert.equal(sentEmails.length, 1);
    const [adminEmail] = sentEmails;
    assert.equal(adminEmail.to, 'isaiah@3dscanmetrics.co.za');
    assert.match(adminEmail.subject, /^\[FLAGGED · Pricing Withheld\] Estimate calculation \(/);
    assert.match(adminEmail.html, /MetricsCRM · Flagged Submission/);
    assert.match(adminEmail.html, /No automated estimate email or edit link was sent/);
    assert.ok(adminEmail.html.includes(savedLead.estimate_formatted));

    // Even with a minted token, GET on a closed lead returns 409 without leaking estimate
    const token = await createEditToken(env, data.leadId);
    const getRes = await handleQuote(
      new Request(
        `https://www.3dscanmetrics.co.za/api/quote?id=${encodeURIComponent(data.leadId)}&token=${encodeURIComponent(token)}`,
        { method: 'GET' }
      ),
      env,
      createCtx()
    );
    assert.equal(getRes.status, 409);
    const getBody = await getRes.json();
    assert.equal(getBody.locked, true);
    assert.equal(getBody.status, 'closed');
    assert.equal(getBody.estimate, undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST /api/quote silently tarpits botTrapped submissions (honeypot or < 6s) with zero DB lead rows and zero emails', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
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
    // 1. Honeypot filled
    const hpRes = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.142',
        },
        body: JSON.stringify({
          email: 'admin@mc-architects.co.za',
          contact: 'Clinton',
          company: 'McLellan Architects',
          project: 'Warehouse Survey',
          area: '1000',
          hp_website: 'https://bot-filled.invalid',
          formElapsedMs: 20000,
        }),
      }),
      env,
      createCtx()
    );
    assert.equal(hpRes.status, 200);
    const hpData = await hpRes.json();
    assert.deepEqual(hpData, { success: true, mode: 'manual_review' });

    // 2. Submitted faster than 6s
    const fastRes = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': '198.51.100.143',
        },
        body: JSON.stringify({
          email: 'admin@mc-architects.co.za',
          contact: 'Clinton',
          company: 'McLellan Architects',
          project: 'Warehouse Survey',
          area: '1000',
          formElapsedMs: 1800,
        }),
      }),
      env,
      createCtx()
    );
    assert.equal(fastRes.status, 200);
    const fastData = await fastRes.json();
    assert.deepEqual(fastData, { success: true, mode: 'manual_review' });

    assert.equal(db.leads.size, 0, 'Bot submissions must not insert rows into leads');
    assert.equal(sentEmails.length, 0, 'Bot submissions must not send any emails');
    assert.equal(
      db.logs.filter((l) => l.action_type === 'QUOTE_SUBMIT' && l.status === 'bot_trapped').length,
      2,
      'Bot hits should still count toward IP rate-limit logs'
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('POST /api/quote enforces D1 persistent rate limit (3 per IP per 24h) and gracefully falls back if ai_automation_logs fails', async () => {
  const db = createMockDb();
  const env = { DB: db };
  const ip = '198.51.100.150';

  for (let i = 1; i <= 3; i += 1) {
    const res = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': ip,
        },
        body: JSON.stringify({
          email: 'ops@industrial-co.co.za',
          project: `Factory Phase ${i}`,
          area: '800',
        }),
      }),
      env,
      createCtx()
    );
    assert.equal(res.status, 200, `Expected submission ${i} to succeed`);
  }

  // 4th submission from the same IP within 24h must be rejected with 429
  const blockedRes = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': ip,
      },
      body: JSON.stringify({
        email: 'ops@industrial-co.co.za',
        project: 'Factory Phase 4',
        area: '800',
      }),
    }),
    env,
    createCtx()
  );
  assert.equal(blockedRes.status, 429);
  const blockedData = await blockedRes.json();
  assert.equal(blockedData.success, false);

  // Fallback when ai_automation_logs table throws an error
  const fallbackDb = createMockDb([], { failLogsTable: true });
  const fallbackRes = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.151',
      },
      body: JSON.stringify({
        email: 'ops@industrial-co.co.za',
        project: 'Resilience Fallback Check',
        area: '600',
      }),
    }),
    { DB: fallbackDb },
    createCtx()
  );
  assert.equal(fallbackRes.status, 200);
});

test('PUT /api/quote enforces max 3 self-service edits per lead (429) and rejects downgrade to personal or flagged payloads (400)', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
    EDIT_TOKEN_SECRET: 'test-secret-edit-throttle-333',
  };

  // Create initial instant lead
  const postRes = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.160',
      },
      body: JSON.stringify({
        email: 'engineer@plant-ops.co.za',
        contact: 'Naledi',
        company: 'Plant Ops SA',
        project: 'Kempton Park Substation',
        area: '1000',
      }),
    }),
    env,
    createCtx()
  );
  assert.equal(postRes.status, 200);
  const { leadId } = await postRes.json();
  const token = await createEditToken(env, leadId);

  // Reject flagged swap (e.g. Jane Doe / burner email) -> 400
  const flaggedPut = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.161',
      },
      body: JSON.stringify({
        leadId,
        token,
        email: 'modeller_spawns_09@icloud.com',
        contact: 'Jane Doe',
        company: 'Ta dah',
        project: 'Kempton Park Substation',
        area: '2000',
      }),
    }),
    env,
    createCtx()
  );
  assert.equal(flaggedPut.status, 400);
  const flaggedPutData = await flaggedPut.json();
  assert.equal(flaggedPutData.success, false);
  assert.equal(flaggedPutData.estimate, undefined);

  // Reject switch to personal email -> 400
  const personalPut = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.162',
      },
      body: JSON.stringify({
        leadId,
        token,
        email: 'naledi@gmail.com',
        contact: 'Naledi',
        company: 'Plant Ops SA',
        project: 'Kempton Park Substation',
        area: '2000',
      }),
    }),
    env,
    createCtx()
  );
  assert.equal(personalPut.status, 400);
  const personalPutData = await personalPut.json();
  assert.match(personalPutData.error, /business email address/i);

  // 3 legitimate edits succeed
  for (let i = 1; i <= 3; i += 1) {
    const putRes = await handleQuote(
      new Request('https://www.3dscanmetrics.co.za/api/quote', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'CF-Connecting-IP': `198.51.100.${163 + i}`,
        },
        body: JSON.stringify({
          leadId,
          token,
          email: 'engineer@plant-ops.co.za',
          contact: 'Naledi',
          company: 'Plant Ops SA',
          project: `Kempton Park Substation Rev ${i}`,
          area: String(1000 + i * 250),
        }),
      }),
      env,
      createCtx()
    );
    assert.equal(putRes.status, 200, `Expected edit ${i} to succeed`);
  }

  // 4th edit is blocked with 429
  const fourthPut = await handleQuote(
    new Request('https://www.3dscanmetrics.co.za/api/quote', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.170',
      },
      body: JSON.stringify({
        leadId,
        token,
        email: 'engineer@plant-ops.co.za',
        contact: 'Naledi',
        company: 'Plant Ops SA',
        project: 'Kempton Park Substation Rev 4',
        area: '3000',
      }),
    }),
    env,
    createCtx()
  );
  assert.equal(fourthPut.status, 429);
  const fourthData = await fourthPut.json();
  assert.match(fourthData.error, /Maximum self-service edits reached/i);
});

function createCfRequest(url, init, cf) {
  const req = new Request(url, init);
  if (cf !== undefined) {
    Object.defineProperty(req, 'cf', {
      value: cf,
      configurable: true,
      enumerable: true,
    });
  }
  return req;
}

test('extractRequestOrigin parses Cloudflare request.cf metadata, sanitizes control chars/length, and returns null when empty', () => {
  const cfReq = createCfRequest(
    'https://www.3dscanmetrics.co.za/api/quote',
    {
      method: 'POST',
      headers: {
        'CF-Connecting-IP': '105.245.10.22',
      },
    },
    {
      city: 'Pretoria',
      region: 'Gauteng',
      country: 'ZA',
      asn: 36994,
      asOrganization: 'Vodacom',
      timezone: 'Africa/Johannesburg',
    }
  );

  assert.deepEqual(extractRequestOrigin(cfReq), {
    ip: '105.245.10.22',
    city: 'Pretoria',
    region: 'Gauteng',
    country: 'ZA',
    asn: 'AS36994',
    isp: 'Vodacom',
    timezone: 'Africa/Johannesburg',
  });

  // Handles x-forwarded-for fallback, existing AS prefix, control chars, and length cap <= 120
  const dirtyReq = createCfRequest(
    'https://www.3dscanmetrics.co.za/api/quote',
    {
      method: 'POST',
      headers: {
        'x-forwarded-for': ' 197.81.20.5 , 10.0.0.1 ',
      },
    },
    {
      city: 'Cape\r\nTown\x00',
      region: 'Western\tCape',
      country: 'ZA',
      asn: 'as3741',
      asOrganization: `ISP-${'X'.repeat(160)}`,
      timezone: 'Africa/Johannesburg',
    }
  );
  const dirtyOrigin = extractRequestOrigin(dirtyReq);
  assert.equal(dirtyOrigin.ip, '197.81.20.5');
  assert.equal(dirtyOrigin.city, 'Cape Town');
  assert.equal(dirtyOrigin.region, 'Western Cape');
  assert.equal(dirtyOrigin.asn, 'AS3741');
  assert.ok(dirtyOrigin.isp.length <= 120);
  assert.doesNotMatch(dirtyOrigin.city, /[\x00-\x1f\x7f]/);

  // Returns null when ip, city, region, country, and isp are all empty
  const emptyReq = createCfRequest(
    'https://www.3dscanmetrics.co.za/api/quote',
    { method: 'POST' },
    { timezone: 'Africa/Johannesburg', asn: 36994 }
  );
  assert.equal(extractRequestOrigin(emptyReq), null);
  assert.equal(extractRequestOrigin(new Request('https://www.3dscanmetrics.co.za/api/quote')), null);
});

test('POST (instant, manual_review, flagged), PUT, and GET keep Cloudflare origin telemetry strictly admin-only', async () => {
  const db = createMockDb();
  const env = {
    DB: db,
    EDIT_TOKEN_SECRET: 'test-secret-origin-telemetry-555',
    RESEND_API_KEY: 're_test_key',
    LEAD_NOTIFY_EMAIL: 'isaiah@3dscanmetrics.co.za',
  };

  const cfInstant = {
    city: 'Pretoria',
    region: 'Gauteng',
    country: 'ZA',
    asn: 36994,
    asOrganization: 'Vodacom',
    timezone: 'Africa/Johannesburg',
  };
  const cfPut = {
    city: 'Centurion',
    region: 'Gauteng',
    country: 'ZA',
    asn: 3741,
    asOrganization: 'Internet Solutions',
    timezone: 'Africa/Johannesburg',
  };

  const sentEmails = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    sentEmails.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ id: `email-${sentEmails.length}` }) };
  };

  try {
    // 1. Instant POST
    const instantCtx = createCtx();
    const instantRes = await handleQuote(
      createCfRequest(
        'https://www.3dscanmetrics.co.za/api/quote',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '105.245.10.22',
          },
          body: JSON.stringify({
            email: 'ops@geomatics-client.co.za',
            phone: '+27 82 555 0177',
            contact: 'Mpho',
            company: 'GeoClient SA',
            project: 'Durban Harbour Berth Scan',
            location: 'Durban, KZN',
            area: '1400',
            complexity: 'Industrial Facility / Plant',
            deliverables: ['raw', 'cad'],
            _origin: { ip: '1.2.3.4', city: 'SpoofCity', isp: 'SpoofISP' },
          }),
        },
        cfInstant
      ),
      env,
      instantCtx
    );
    assert.equal(instantRes.status, 200);
    const instantJson = await instantRes.json();
    assert.equal(instantJson.mode, 'instant');
    assert.doesNotMatch(JSON.stringify(instantJson), /105\.245\.10\.22|Vodacom|AS36994|Pretoria|_origin/);
    await instantCtx.flush();

    const instantLead = db.leads.get(instantJson.leadId);
    const instantStored = JSON.parse(instantLead.payload_json);
    assert.deepEqual(instantStored._origin, {
      ip: '105.245.10.22',
      city: 'Pretoria',
      region: 'Gauteng',
      country: 'ZA',
      asn: 'AS36994',
      isp: 'Vodacom',
      timezone: 'Africa/Johannesburg',
    });

    assert.equal(sentEmails.length, 2);
    const [instantClientEmail, instantAdminEmail] = sentEmails;
    // Admin email has full Submission Network card
    assert.match(instantAdminEmail.html, /SUBMISSION NETWORK &middot; ADMIN ONLY/);
    assert.match(instantAdminEmail.html, /Pretoria, Gauteng, ZA/);
    assert.match(instantAdminEmail.html, /Vodacom \(AS36994\)/);
    assert.match(instantAdminEmail.html, /105\.245\.10\.22/);
    assert.match(instantAdminEmail.text, /SUBMISSION NETWORK \(Admin Only\)/);
    assert.match(instantAdminEmail.text, /Vodacom \(AS36994\)/);
    assert.doesNotMatch(instantAdminEmail.html, /SpoofCity|SpoofISP/);
    // Client email MUST NOT leak any telemetry
    assert.doesNotMatch(instantClientEmail.html, /105\.245\.10\.22|Vodacom|AS36994|Pretoria|_origin|SUBMISSION NETWORK/i);
    assert.doesNotMatch(instantClientEmail.text, /105\.245\.10\.22|Vodacom|AS36994|Pretoria|_origin|SUBMISSION NETWORK/i);

    // 2. GET /api/quote strips _origin via sanitizeEditablePayload
    const editToken = await createEditToken(env, instantJson.leadId);
    const getRes = await handleQuote(
      new Request(
        `https://www.3dscanmetrics.co.za/api/quote?id=${encodeURIComponent(instantJson.leadId)}&token=${encodeURIComponent(editToken)}`,
        { method: 'GET' }
      ),
      env,
      createCtx()
    );
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.equal(getData.payload._origin, undefined);
    assert.doesNotMatch(JSON.stringify(getData), /105\.245\.10\.22|Vodacom|AS36994|Pretoria|_origin/);

    // 3. PUT /api/quote updates _origin in D1 and sends to admin email ONLY
    sentEmails.length = 0;
    const putCtx = createCtx();
    const putRes = await handleQuote(
      createCfRequest(
        'https://www.3dscanmetrics.co.za/api/quote',
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '197.81.20.88',
          },
          body: JSON.stringify({
            leadId: instantJson.leadId,
            token: editToken,
            email: 'ops@geomatics-client.co.za',
            phone: '+27 82 555 0177',
            contact: 'Mpho',
            company: 'GeoClient SA',
            project: 'Durban Harbour Berth Scan Rev 2',
            location: 'Durban, KZN',
            area: '2200',
            complexity: 'Industrial Facility / Plant',
            deliverables: ['raw', 'cad', 'bim'],
            _origin: { ip: '9.9.9.9', city: 'SpoofPut' },
          }),
        },
        cfPut
      ),
      env,
      putCtx
    );
    assert.equal(putRes.status, 200);
    const putJson = await putRes.json();
    assert.doesNotMatch(JSON.stringify(putJson), /197\.81\.20\.88|Internet Solutions|AS3741|Centurion|_origin/);
    await putCtx.flush();

    const updatedStored = JSON.parse(db.leads.get(instantJson.leadId).payload_json);
    assert.deepEqual(updatedStored._origin, {
      ip: '197.81.20.88',
      city: 'Centurion',
      region: 'Gauteng',
      country: 'ZA',
      asn: 'AS3741',
      isp: 'Internet Solutions',
      timezone: 'Africa/Johannesburg',
    });

    assert.equal(sentEmails.length, 2);
    const [putClientEmail, putAdminEmail] = sentEmails;
    assert.match(putAdminEmail.html, /SUBMISSION NETWORK &middot; ADMIN ONLY/);
    assert.match(putAdminEmail.html, /Centurion, Gauteng, ZA/);
    assert.match(putAdminEmail.html, /Internet Solutions \(AS3741\)/);
    assert.match(putAdminEmail.html, /197\.81\.20\.88/);
    assert.match(putAdminEmail.text, /SUBMISSION NETWORK \(Admin Only\)/);
    assert.doesNotMatch(putClientEmail.html, /197\.81\.20\.88|Internet Solutions|AS3741|Centurion|_origin|SUBMISSION NETWORK/i);
    assert.doesNotMatch(putClientEmail.text, /197\.81\.20\.88|Internet Solutions|AS3741|Centurion|_origin|SUBMISSION NETWORK/i);

    // 4. Manual Review POST (personal email)
    sentEmails.length = 0;
    const manualCtx = createCtx();
    const manualRes = await handleQuote(
      createCfRequest(
        'https://www.3dscanmetrics.co.za/api/quote',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '105.245.10.23',
          },
          body: JSON.stringify({
            email: 'sipho.dlamini@gmail.com',
            phone: '+27 82 555 0188',
            contact: 'Sipho Dlamini',
            company: 'SD Construction',
            project: 'Umhlanga Mall Wing',
            location: 'Umhlanga, KZN',
            area: '900',
            deliverables: ['raw'],
            formElapsedMs: 25000,
          }),
        },
        cfInstant
      ),
      env,
      manualCtx
    );
    assert.equal(manualRes.status, 200);
    const manualJson = await manualRes.json();
    assert.equal(manualJson.mode, 'manual_review');
    assert.doesNotMatch(JSON.stringify(manualJson), /105\.245\.10\.23|Vodacom|AS36994|Pretoria|_origin/);
    await manualCtx.flush();

    const manualStored = JSON.parse(db.leads.get(manualJson.leadId).payload_json);
    assert.equal(manualStored._origin.ip, '105.245.10.23');
    assert.equal(manualStored._origin.city, 'Pretoria');

    assert.equal(sentEmails.length, 2);
    const [manualClientEmail, manualAdminEmail] = sentEmails;
    assert.match(manualAdminEmail.html, /Pretoria, Gauteng, ZA/);
    assert.match(manualAdminEmail.html, /Vodacom \(AS36994\)/);
    assert.match(manualAdminEmail.html, /105\.245\.10\.23/);
    assert.match(manualAdminEmail.text, /SUBMISSION NETWORK \(Admin Only\)/);
    assert.doesNotMatch(manualClientEmail.html, /105\.245\.10\.23|Vodacom|AS36994|Pretoria|_origin|SUBMISSION NETWORK/i);
    assert.doesNotMatch(manualClientEmail.text, /105\.245\.10\.23|Vodacom|AS36994|Pretoria|_origin|SUBMISSION NETWORK/i);

    // 5. Flagged POST (admin-only email, no client email)
    sentEmails.length = 0;
    const flaggedCtx = createCtx();
    const flaggedRes = await handleQuote(
      createCfRequest(
        'https://www.3dscanmetrics.co.za/api/quote',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'CF-Connecting-IP': '105.245.10.24',
          },
          body: JSON.stringify({
            email: 'modeller_spawns_09@icloud.com',
            phone: '0821234567',
            contact: 'Jane Doe',
            company: 'Ta dah',
            project: 'Estimate calculation',
            location: 'Johannesburg',
            area: '1500',
            deliverables: ['raw', 'bim'],
            formElapsedMs: 25000,
          }),
        },
        cfInstant
      ),
      env,
      flaggedCtx
    );
    assert.equal(flaggedRes.status, 200);
    const flaggedJson = await flaggedRes.json();
    assert.equal(flaggedJson.mode, 'manual_review');
    assert.doesNotMatch(JSON.stringify(flaggedJson), /105\.245\.10\.24|Vodacom|AS36994|Pretoria|_origin/);
    await flaggedCtx.flush();

    const flaggedStored = JSON.parse(db.leads.get(flaggedJson.leadId).payload_json);
    assert.equal(flaggedStored._origin.ip, '105.245.10.24');
    assert.equal(flaggedStored._origin.isp, 'Vodacom');

    assert.equal(sentEmails.length, 1);
    const [flaggedAdminEmail] = sentEmails;
    assert.equal(flaggedAdminEmail.to, 'isaiah@3dscanmetrics.co.za');
    assert.match(flaggedAdminEmail.html, /SUBMISSION NETWORK &middot; ADMIN ONLY/);
    assert.match(flaggedAdminEmail.html, /Pretoria, Gauteng, ZA/);
    assert.match(flaggedAdminEmail.html, /Vodacom \(AS36994\)/);
    assert.match(flaggedAdminEmail.html, /105\.245\.10\.24/);
    assert.match(flaggedAdminEmail.text, /SUBMISSION NETWORK \(Admin Only\)/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
