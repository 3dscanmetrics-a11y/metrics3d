import { loadPricing, calculateEstimateRange } from './pricing.js';
import {
  sendResendEmail,
  clientEstimateHtml,
  leadNotifyHtml,
  leadNotifyText,
  parseSafeEmail,
} from './email.js';

const quoteHits = new Map();

export async function handleQuote(request, env, ctx) {
  if (request.method === 'OPTIONS') {
    return cors(new Response(null, { status: 204 }));
  }

  if (request.method !== 'POST') {
    return cors(json({ success: false, error: 'Method not allowed' }, 405));
  }

  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown';
  if (!allowQuote(ip)) {
    return cors(json({ success: false, error: 'Too many requests. Please try again later.' }, 429));
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return cors(json({ success: false, error: 'Invalid JSON body' }, 400));
  }

  const rawEmail = String(body.email || '');
  const project = String(body.project || '').trim();
  if (!rawEmail.trim() || !project) {
    return cors(json({ success: false, error: 'email and project are required' }, 400));
  }
  const email = parseSafeEmail(rawEmail);
  if (!email) {
    return cors(json({ success: false, error: 'Valid email is required' }, 400));
  }

  const phone = String(body.phone || '').trim();
  const area = parseFloat(body.area) || 0;
  const complexity = String(body.complexity || 'Commercial/Retail/Residential');
  const deliverables = Array.isArray(body.deliverables) ? body.deliverables.map(String) : [];

  try {
    const pricing = await loadPricing(env.DB);
    const estimate = calculateEstimateRange(pricing, {
      area,
      complexity,
      deliverables,
      access: body.access,
      accuracy: body.accuracy,
      bimLevel: body.bimLevel || body.lod,
      systems: body.systems,
      areaUnknown: Boolean(body.areaUnknown),
      areaBucket: body.areaBucket || (body.areaUnknown ? area : undefined),
    });
    const leadId = crypto.randomUUID();
    const payload = {
      ...body,
      publicEstimate: estimate.formatted,
      publicLow: estimate.low,
      publicMid: estimate.mid,
      publicHigh: estimate.high,
    };

    await env.DB.prepare(
      `INSERT INTO leads (
        id, email, phone, project, company, contact_name, site_location,
        area, complexity, deliverables_json, payload_json,
        estimate_zar, estimate_formatted, estimate_low, estimate_high, field_days, process_days, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new')`
    )
      .bind(
        leadId,
        email,
        phone || null,
        project,
        body.company ? String(body.company) : null,
        body.contact_name || body.contact ? String(body.contact_name || body.contact) : null,
        body.location || body.site_location ? String(body.location || body.site_location) : null,
        estimate.area,
        complexity,
        JSON.stringify(deliverables),
        JSON.stringify(payload),
        estimate.mid,
        estimate.formatted,
        estimate.low,
        estimate.high,
        estimate.fieldDays,
        estimate.processDays
      )
      .run();

    const apiKey = env.RESEND_API_KEY;
    if (apiKey) {
      const from = '3D Scan Metrics <isaiah@3dscanmetrics.co.za>';
      const subjectProject = sanitizeSubjectPart(project, 140);
      const subjectEstimate = sanitizeSubjectPart(estimate.formatted, 80);
      ctx.waitUntil(
        (async () => {
          await sendResendEmail({
            apiKey,
            from,
            to: email,
            subject: `Indicative Scoping Estimate - ${subjectProject}`,
            html: clientEstimateHtml({
              project,
              area: estimate.area,
              complexity,
              estimate: estimate.formatted,
            }),
          });

          if (env.LEAD_NOTIFY_EMAIL) {
            const leadNotifyArgs = {
              leadId,
              email,
              phone,
              project,
              company: body.company,
              estimate: estimate.formatted,
              payload,
            };
            await sendResendEmail({
              apiKey,
              from,
              to: env.LEAD_NOTIFY_EMAIL,
              replyTo: email,
              subject: `New lead: ${subjectProject} (${subjectEstimate})`,
              html: leadNotifyHtml(leadNotifyArgs),
              text: leadNotifyText(leadNotifyArgs),
            });
          }
        })().catch((err) => console.error('[quote] email failed', err))
      );
    } else {
      console.log('[quote] Skipping email (no RESEND_API_KEY)');
    }

    return cors(
      json({
        success: true,
        estimate: estimate.formatted,
        low: estimate.low,
        mid: estimate.mid,
        high: estimate.high,
        leadId,
      })
    );
  } catch (error) {
    console.error('[quote] error', error);
    return cors(json({ success: false, error: 'Internal Server Error' }, 500));
  }
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function cors(response) {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type');
  return new Response(response.body, { status: response.status, headers });
}

function sanitizeSubjectPart(value, maxLen = 140) {
  const raw = String(value ?? '');
  const wellFormed = typeof raw.toWellFormed === 'function' ? raw.toWellFormed() : raw;
  const collapsed = wellFormed
    .replace(/[\x00-\x1f\x7f\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(collapsed);
  if (chars.length <= maxLen) return collapsed;
  return `${chars.slice(0, Math.max(0, maxLen - 1)).join('').trimEnd()}…`;
}

function allowQuote(ip) {
  const windowMs = 10 * 60 * 1000;
  const max = 8;
  const now = Date.now();
  const entry = quoteHits.get(ip) || { count: 0, start: now };
  if (now - entry.start > windowMs) {
    quoteHits.set(ip, { count: 1, start: now });
    return true;
  }
  if (entry.count >= max) return false;
  entry.count += 1;
  quoteHits.set(ip, entry);
  return true;
}
