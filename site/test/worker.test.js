import test from 'node:test';
import assert from 'node:assert/strict';

import worker from '../src/worker.js';

function createMockAssets(body = '<html>ok</html>') {
  const calls = [];
  const ASSETS = {
    async fetch(request) {
      calls.push({
        url: request.url,
        method: request.method,
      });
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
      });
    },
  };
  return { ASSETS, calls };
}

function createMockDbForQuote() {
  const inserted = [];
  const DB = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              return null;
            },
            async all() {
              return { results: [] };
            },
            async run() {
              if (/^INSERT INTO leads/i.test(sql.trim())) {
                inserted.push(args);
              }
              return { success: true, meta: { changes: 1 } };
            },
          };
        },
        async first() {
          return null;
        },
        async all() {
          return { results: [] };
        },
      };
    },
  };
  return { DB, inserted };
}

test('apex GET and HEAD requests permanently redirect (301) to www while preserving path and query string', async () => {
  const { ASSETS, calls } = createMockAssets();
  const env = { ASSETS };

  const getRes = await worker.fetch(
    new Request('https://3dscanmetrics.co.za/locations/3d-laser-scanning-centurion/?utm_source=gsc&ref=1'),
    env,
    {}
  );
  assert.equal(getRes.status, 301);
  assert.equal(
    getRes.headers.get('location'),
    'https://www.3dscanmetrics.co.za/locations/3d-laser-scanning-centurion/?utm_source=gsc&ref=1'
  );

  const headRes = await worker.fetch(
    new Request('https://3DScanMetrics.co.za/locations/3d-laser-scanning-centurion/', {
      method: 'HEAD',
    }),
    env,
    {}
  );
  assert.equal(headRes.status, 301);
  assert.equal(
    headRes.headers.get('location'),
    'https://www.3dscanmetrics.co.za/locations/3d-laser-scanning-centurion/'
  );

  assert.equal(calls.length, 0, 'Apex redirects should not hit ASSETS.fetch');
});

test('legacy /calculator.html, /calculator, and /calculator/ paths permanently redirect (301) to /contact#estimator', async () => {
  const { ASSETS, calls } = createMockAssets();
  const env = { ASSETS };

  const productionUrls = [
    'https://www.3dscanmetrics.co.za/calculator.html',
    'https://www.3dscanmetrics.co.za/calculator',
    'https://www.3dscanmetrics.co.za/calculator/',
    'https://3dscanmetrics.co.za/calculator.html',
    'https://3dscanmetrics.co.za/calculator',
  ];

  for (const url of productionUrls) {
    const res = await worker.fetch(new Request(url), env, {});
    assert.equal(res.status, 301, `Expected 301 for ${url}`);
    assert.equal(
      res.headers.get('location'),
      'https://www.3dscanmetrics.co.za/contact#estimator',
      `Unexpected redirect location for ${url}`
    );
  }

  // Non-production preview/dev origin preserves its own origin
  const localRes = await worker.fetch(new Request('http://127.0.0.1:8787/calculator'), env, {});
  assert.equal(localRes.status, 301);
  assert.equal(localRes.headers.get('location'), 'http://127.0.0.1:8787/contact#estimator');

  assert.equal(calls.length, 0, 'Calculator redirects should not hit ASSETS.fetch');
});

test('/home and /home/ serve 200 OK by rewriting internally to / via env.ASSETS.fetch', async () => {
  const { ASSETS, calls } = createMockAssets('<html><link rel="canonical" href="https://www.3dscanmetrics.co.za/"></html>');
  const env = { ASSETS };

  for (const path of ['/home', '/home/']) {
    const res = await worker.fetch(new Request(`https://www.3dscanmetrics.co.za${path}`), env, {});
    assert.equal(res.status, 200, `Expected 200 for ${path}`);
  }

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, 'https://www.3dscanmetrics.co.za/');
  assert.equal(calls[1].url, 'https://www.3dscanmetrics.co.za/');
});

test('directory routes without trailing slash rewrite internally to trailing slash via env.ASSETS.fetch', async () => {
  const { ASSETS, calls } = createMockAssets();
  const env = { ASSETS };

  for (const path of ['/services', '/locations', '/locations/3d-laser-scanning-centurion']) {
    const res = await worker.fetch(new Request(`https://www.3dscanmetrics.co.za${path}`), env, {});
    assert.equal(res.status, 200);
  }

  assert.deepEqual(
    calls.map((c) => c.url),
    [
      'https://www.3dscanmetrics.co.za/services/',
      'https://www.3dscanmetrics.co.za/locations/',
      'https://www.3dscanmetrics.co.za/locations/3d-laser-scanning-centurion/',
    ]
  );
});

test('POST, PUT, and OPTIONS /api/quote on apex hostname do NOT redirect and pass through to handleQuote', async () => {
  const { ASSETS, calls } = createMockAssets();
  const { DB, inserted } = createMockDbForQuote();
  const env = { ASSETS, DB };

  const postRes = await worker.fetch(
    new Request('https://3dscanmetrics.co.za/api/quote', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.42',
      },
      body: JSON.stringify({
        email: 'engineer@example.co.za',
        project: 'Centurion Plant Scan',
        area: 500,
        complexity: 'Industrial Facility / Plant',
        deliverables: ['raw', 'bim'],
      }),
    }),
    env,
    {}
  );

  assert.equal(postRes.status, 200);
  assert.equal(postRes.headers.get('location'), null);
  const postData = await postRes.json();
  assert.equal(postData.success, true);
  assert.ok(typeof postData.mid === 'number' && postData.mid > 0);
  assert.equal(inserted.length, 1);

  const optionsRes = await worker.fetch(
    new Request('https://3dscanmetrics.co.za/api/quote', { method: 'OPTIONS' }),
    env,
    {}
  );
  assert.equal(optionsRes.status, 204);
  assert.equal(optionsRes.headers.get('location'), null);

  const putRes = await worker.fetch(
    new Request('https://3dscanmetrics.co.za/api/quote', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'CF-Connecting-IP': '198.51.100.43',
      },
      body: JSON.stringify({ leadId: 'lead-1', token: 'invalid' }),
    }),
    env,
    {}
  );
  assert.equal(putRes.status, 401);
  assert.equal(putRes.headers.get('location'), null);

  assert.equal(calls.length, 0, 'API requests should not hit ASSETS.fetch');
});
