#!/usr/bin/env node
/**
 * Monthly Web Performance & Technical SEO Audit probe for 3D Scan Metrics.
 * Run with: node --use-system-ca site/scripts/monthly-audit.mjs
 * Optional: set PAGESPEED_API_KEY env var for guaranteed Google PageSpeed Insights API quota.
 */

const BASE = 'https://www.3dscanmetrics.co.za';
const PSI_TARGETS = [
  `${BASE}/`,
  `${BASE}/contact`,
];
const KEY_ASSETS = [
  `${BASE}/styles.css`,
  `${BASE}/script.js`,
  `${BASE}/logo.png`,
  `${BASE}/hero_scan.png`,
];
const LEGACY_CANONICAL_CHECKS = [
  { url: `${BASE}/home`, expectedCanonical: `${BASE}/` },
  { url: `${BASE}/home/`, expectedCanonical: `${BASE}/` },
  { url: `${BASE}/services`, expectedCanonical: `${BASE}/services/` },
  { url: `${BASE}/services/3d-laser-scanning`, expectedCanonical: `${BASE}/services/3d-laser-scanning/` },
  { url: `${BASE}/locations/3d-laser-scanning-johannesburg`, expectedCanonical: `${BASE}/locations/3d-laser-scanning-johannesburg/` },
];

async function fetchTimed(url) {
  const start = performance.now();
  const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': '3DScanMetrics-MonthlyAudit/1.0' } });
  const ttfbMs = Math.round(performance.now() - start);
  const buf = Buffer.from(await res.arrayBuffer());
  const totalMs = Math.round(performance.now() - start);
  const contentType = res.headers.get('content-type') || '';
  const text = /text|xml|json|javascript|html|css/i.test(contentType) ? buf.toString('utf8') : '';
  return {
    url,
    status: res.status,
    location: res.headers.get('location') || null,
    contentType,
    encoding: res.headers.get('content-encoding') || 'none',
    cacheControl: res.headers.get('cache-control') || '',
    ttfbMs,
    totalMs,
    bytes: buf.length,
    text,
  };
}

function inspectHtml(url, r) {
  const canonical = (r.text.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) || [])[1] || null;
  const title = (r.text.match(/<title>([^<]+)<\/title>/i) || [])[1]?.trim() || null;
  const metaDesc = (r.text.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) || [])[1]?.trim() || null;
  const hasGa4 = r.text.includes('G-14BBDHYF9B');
  const hasLinkedIn = r.text.includes('10576228') && r.text.includes('snap.licdn.com/li.lms-analytics/insight.min.js');
  const jsonLdCount = (r.text.match(/<script[^>]+type=["']application\/ld\+json["']/gi) || []).length;

  // Render-blocking external scripts (in <head> or anywhere without async/defer/module)
  const scriptTags = r.text.match(/<script\b[^>]*\bsrc=["'][^"']+["'][^>]*>/gi) || [];
  const renderBlockingScripts = scriptTags.filter(
    (tag) => !/\b(async|defer)\b/i.test(tag) && !/type=["']module["']/i.test(tag)
  );

  // Images missing explicit width/height (CLS risk)
  const imgTags = r.text.match(/<img\b[^>]*>/gi) || [];
  const imgsMissingDims = imgTags.filter((tag) => !/\bwidth=/i.test(tag) || !/\bheight=/i.test(tag));

  return {
    url,
    status: r.status,
    location: r.location,
    ttfbMs: r.ttfbMs,
    totalMs: r.totalMs,
    kb: Number((r.bytes / 1024).toFixed(1)),
    encoding: r.encoding,
    canonical,
    canonicalMatches: canonical === url,
    titleLen: title ? title.length : 0,
    metaDescLen: metaDesc ? metaDesc.length : 0,
    hasGa4,
    hasLinkedIn,
    jsonLdCount,
    renderBlockingScriptCount: renderBlockingScripts.length,
    imgCount: imgTags.length,
    imgsMissingDimsCount: imgsMissingDims.length,
  };
}

async function fetchPsi(url, strategy) {
  const apiKey = process.env.PAGESPEED_API_KEY?.trim();
  const keyParam = apiKey ? `&key=${encodeURIComponent(apiKey)}` : '';
  const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&strategy=${strategy}&category=performance&category=accessibility&category=best-practices&category=seo${keyParam}`;
  try {
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(45000) });
    if (!res.ok) {
      return { url, strategy, ok: false, status: res.status, error: `HTTP ${res.status}` };
    }
    const data = await res.json();
    const cats = data?.lighthouseResult?.categories || {};
    const audits = data?.lighthouseResult?.audits || {};
    const score = (k) => (typeof cats[k]?.score === 'number' ? Math.round(cats[k].score * 100) : null);
    return {
      url,
      strategy,
      ok: true,
      performance: score('performance'),
      accessibility: score('accessibility'),
      bestPractices: score('best-practices'),
      seo: score('seo'),
      fcp: audits['first-contentful-paint']?.displayValue || null,
      lcp: audits['largest-contentful-paint']?.displayValue || null,
      tbt: audits['total-blocking-time']?.displayValue || null,
      cls: audits['cumulative-layout-shift']?.displayValue || null,
      si: audits['speed-index']?.displayValue || null,
      ttfb: audits['server-response-time']?.displayValue || null,
      opportunities: Object.values(audits)
        .filter((a) => a?.details?.type === 'opportunity' && (a?.details?.overallSavingsMs || 0) >= 150)
        .sort((a, b) => (b.details.overallSavingsMs || 0) - (a.details.overallSavingsMs || 0))
        .slice(0, 5)
        .map((a) => ({ title: a.title, savingsMs: Math.round(a.details.overallSavingsMs) })),
    };
  } catch (err) {
    return { url, strategy, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

async function main() {
  const timestamp = new Date().toISOString();

  // 1. Sitemap, robots.txt, llms.txt & key assets
  const [sitemapRes, robotsRes, llmsRes, ...assetResponses] = await Promise.all([
    fetchTimed(`${BASE}/sitemap.xml`),
    fetchTimed(`${BASE}/robots.txt`),
    fetchTimed(`${BASE}/llms.txt`),
    ...KEY_ASSETS.map((u) => fetchTimed(u)),
  ]);

  const assetResults = assetResponses.map((a) => ({
    url: a.url,
    status: a.status,
    kb: Number((a.bytes / 1024).toFixed(1)),
    encoding: a.encoding,
    cacheControl: a.cacheControl,
    ttfbMs: a.ttfbMs,
  }));

  const sitemapUrls = Array.from(sitemapRes.text.matchAll(/<loc>([^<]+)<\/loc>/gi)).map((m) => m[1].trim());

  // 2. Crawl all sitemap URLs
  const pageResults = [];
  for (const url of sitemapUrls) {
    const r = await fetchTimed(url);
    pageResults.push(inspectHtml(url, r));
  }

  // 3. Legacy non-slash & /home canonical checks
  const legacyResults = [];
  for (const item of LEGACY_CANONICAL_CHECKS) {
    const r = await fetchTimed(item.url);
    const inspected = inspectHtml(item.url, r);
    legacyResults.push({
      url: item.url,
      status: r.status,
      location: r.location,
      canonical: inspected.canonical,
      canonicalMatchesExpected: inspected.canonical === item.expectedCanonical,
      ttfbMs: r.ttfbMs,
    });
  }

  // 4. PageSpeed Insights (Mobile + Desktop for Homepage & Contact/Calculator)
  const psiResults = [];
  for (const url of PSI_TARGETS) {
    for (const strategy of ['mobile', 'desktop']) {
      psiResults.push(await fetchPsi(url, strategy));
    }
  }

  const avgTtfbMs = pageResults.length
    ? Math.round(pageResults.reduce((acc, p) => acc + p.ttfbMs, 0) / pageResults.length)
    : null;

  const summary = {
    timestamp,
    site: BASE,
    meta: {
      sitemapStatus: sitemapRes.status,
      sitemapUrlCount: sitemapUrls.length,
      robotsStatus: robotsRes.status,
      llmsStatus: llmsRes.status,
      avgTtfbMs,
      all200: pageResults.every((p) => p.status === 200),
      allCanonicalMatch: pageResults.every((p) => p.canonicalMatches),
      allGa4Present: pageResults.every((p) => p.hasGa4),
      allLinkedInPresent: pageResults.every((p) => p.hasLinkedIn),
      allLegacyClean200: legacyResults.every((l) => l.status === 200 && l.canonicalMatchesExpected),
      pagesWithRenderBlockingScripts: pageResults.filter((p) => p.renderBlockingScriptCount > 0).map((p) => p.url),
      pagesWithThinMetaDesc: pageResults.filter((p) => p.metaDescLen < 100).map((p) => ({ url: p.url, len: p.metaDescLen })),
      pagesMissingJsonLd: pageResults.filter((p) => p.jsonLdCount === 0).map((p) => p.url),
    },
    assetResults,
    psiResults,
    pageResults,
    legacyResults,
  };

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
