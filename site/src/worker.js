import { handleQuote } from './quote.js';

const APEX_HOST = '3dscanmetrics.co.za';
const CANONICAL_HOST = 'www.3dscanmetrics.co.za';
const CANONICAL_ORIGIN = `https://${CANONICAL_HOST}`;

export default {
  /**
   * @param {Request} request
   * @param {{ DB: D1Database, ASSETS: Fetcher }} env
   * @param {ExecutionContext} ctx
   */
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Keep /api/quote un-redirected across all methods (POST/PUT/OPTIONS/GET)
    // so API clients and edit-mode fetches never break on apex or www.
    if (url.pathname === '/api/quote' || url.pathname === '/api/quote/') {
      return handleQuote(request, env, ctx);
    }

    const hostname = url.hostname.toLowerCase();
    const isApex = hostname === APEX_HOST;
    const isProductionHost = isApex || hostname === CANONICAL_HOST;

    // Permanent 301 redirect for legacy calculator URLs directly to the canonical estimator anchor.
    if (
      url.pathname === '/calculator.html' ||
      url.pathname === '/calculator' ||
      url.pathname === '/calculator/'
    ) {
      const targetOrigin = isProductionHost ? CANONICAL_ORIGIN : url.origin;
      return Response.redirect(`${targetOrigin}/contact#estimator`, 301);
    }

    // Permanent 301 apex-to-www redirect for GET/HEAD page requests to prevent split indexing authority.
    if (isApex && (request.method === 'GET' || request.method === 'HEAD')) {
      return Response.redirect(`${CANONICAL_ORIGIN}${url.pathname}${url.search}`, 301);
    }

    // Serve canonical homepage directly (200 OK with <link rel="canonical" href="https://www.3dscanmetrics.co.za/">)
    // for legacy /home and /home/ paths so Googlebot does not flag them as multi-hop or meta-refresh redirects.
    if (url.pathname === '/home' || url.pathname === '/home/') {
      const homeUrl = new URL('/', url.origin);
      return env.ASSETS.fetch(new Request(homeUrl, request));
    }

    // Serve directory routes directly (200 OK with their canonical trailing-slash <link rel="canonical"> tag)
    // when requested without a trailing slash so Googlebot never encounters a 308 redirect error.
    if (
      url.pathname === '/services' ||
      url.pathname === '/locations' ||
      /^\/(services|locations)\/[^/.]+$/.test(url.pathname)
    ) {
      const canonicalUrl = new URL(`${url.pathname}/`, url.origin);
      return env.ASSETS.fetch(new Request(canonicalUrl, request));
    }

    return env.ASSETS.fetch(request);
  },
};
