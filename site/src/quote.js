import { loadPricing, calculateEstimateRange } from './pricing.js';
import {
  sendResendEmail,
  clientEstimateHtml,
  clientEstimateText,
  clientManualReviewHtml,
  clientManualReviewText,
  leadNotifyHtml,
  leadNotifyText,
  computeLeadChanges,
  parseSafeEmail,
} from './email.js';
import { buildEditUrl, verifyEditToken } from './token.js';
import { evaluateLeadSubmission, sha256Hex } from './leadGuard.js';

const ENGINEER_EMAIL = 'isaiah@3dscanmetrics.co.za';
const DEFAULT_FROM_EMAIL = '3D Scan Metrics <estimates@3dscanmetrics.co.za>';
const MAX_SUBMITS_PER_IP_24H = 3;
const MAX_EDITS_PER_LEAD = 3;
const INVALID_TOKEN_ERROR =
  'This edit link is invalid or has expired. Please reply to isaiah@3dscanmetrics.co.za to request changes.';
const LOCKED_LEAD_ERROR =
  'An engineer is already reviewing your project or preparing a formal quote. Please reply to isaiah@3dscanmetrics.co.za for any scope changes.';
const MAX_EDITS_ERROR =
  'Maximum self-service edits reached for this estimate. Please reply to isaiah@3dscanmetrics.co.za for further changes.';

const EDITABLE_PAYLOAD_KEYS = [
  'email',
  'phone',
  'project',
  'location',
  'company',
  'contact',
  'contact_name',
  'area',
  'areaUnknown',
  'areaBucket',
  'complexity',
  'purpose',
  'access',
  'safety',
  'power',
  'accuracy',
  'deliverables',
  'bimLevel',
  'lod',
  'systems',
  'reference',
  'dateMob',
  'dateDue',
];

const quoteHits = new Map();

export async function handleQuote(request, env, ctx) {
  if (request.method === 'OPTIONS') {
    return cors(new Response(null, { status: 204 }));
  }

  if (request.method === 'GET') {
    return cors(noStore(await handleGetQuote(request, env)));
  }

  if (request.method === 'POST') {
    return cors(await handlePostQuote(request, env, ctx));
  }

  if (request.method === 'PUT') {
    return cors(noStore(await handlePutQuote(request, env, ctx)));
  }

  return cors(json({ success: false, error: 'Method not allowed' }, 405));
}

async function handleGetQuote(request, env) {
  const url = new URL(request.url);
  const leadId = (url.searchParams.get('id') || '').trim();
  const token = (url.searchParams.get('token') || '').trim();

  const verification = await verifyEditToken(env, leadId, token);
  if (!verification.valid) {
    return json({ success: false, error: INVALID_TOKEN_ERROR }, 401);
  }

  try {
    const lead = await env.DB.prepare(
      'SELECT id, status, project, estimate_formatted, payload_json FROM leads WHERE id = ?'
    )
      .bind(leadId)
      .first();

    if (!lead) {
      return json({ success: false, error: 'Quote request not found.' }, 404);
    }

    if (lead.status !== 'new') {
      const lockedPayload = {
        success: false,
        locked: true,
        status: lead.status,
        project: lead.project,
        error: LOCKED_LEAD_ERROR,
      };
      if (lead.status !== 'closed') {
        lockedPayload.estimate = lead.estimate_formatted;
      }
      return json(lockedPayload, 409);
    }

    const parsed = safeParseJsonObject(lead.payload_json);
    return json({
      success: true,
      leadId: lead.id,
      status: lead.status,
      estimate: lead.estimate_formatted,
      payload: sanitizeEditablePayload(parsed),
    });
  } catch (error) {
    console.error('[quote] GET error', error);
    return json({ success: false, error: 'Internal Server Error' }, 500);
  }
}

async function handlePostQuote(request, env, ctx) {
  const ip = getClientIp(request);
  const rateCheck = await checkD1SubmitRateLimit(env, ip);
  if (!rateCheck.allowed) {
    return json(
      {
        success: false,
        error:
          'Too many estimate requests from your network today. Please try again tomorrow or email isaiah@3dscanmetrics.co.za directly.',
      },
      429
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, error: 'Invalid JSON body' }, 400);
  }
  if (!isPlainObject(body)) {
    return json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const rawEmail = String(body.email || '');
  const project = String(body.project || '').trim();
  if (!rawEmail.trim() || !project) {
    return json({ success: false, error: 'email and project are required' }, 400);
  }
  const email = parseSafeEmail(rawEmail);
  if (!email) {
    return json({ success: false, error: 'Valid email is required' }, 400);
  }

  const phone = String(body.phone || '').trim();
  const contactVal =
    body.contact_name || body.contact ? String(body.contact_name || body.contact).trim() : '';
  const area = parseFloat(body.area) || 0;
  const complexity = String(body.complexity || 'Commercial/Retail/Residential');
  const deliverables = Array.isArray(body.deliverables) ? body.deliverables.map(String) : [];

  const verification = evaluateLeadSubmission({
    email,
    phone,
    contact: contactVal,
    company: body.company,
    project,
    location: body.location || body.site_location,
    websiteHoneypot: body.hp_website,
    formElapsedMs: body.formElapsedMs,
  });

  // Layer 1 silent tarpit: bots get a generic 200 without DB writes or emails
  if (verification.botTrapped) {
    await recordD1SubmitHit(env, rateCheck.ipHash, 'bot_trapped');
    return json({
      success: true,
      mode: 'manual_review',
    });
  }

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
    const requestOrigin = extractRequestOrigin(request);
    const {
      hp_website: _hp,
      formElapsedMs: _elapsed,
      _origin: _incomingOrigin,
      _verification: _incomingVerification,
      ...cleanBody
    } = body;
    const payload = {
      ...cleanBody,
      publicEstimate: estimate.formatted,
      publicLow: estimate.low,
      publicMid: estimate.mid,
      publicHigh: estimate.high,
      _verification: verification,
      ...(requestOrigin ? { _origin: requestOrigin } : {}),
    };
    const leadStatus = verification.tier === 'flagged' ? 'closed' : 'new';

    await env.DB.prepare(
      `INSERT INTO leads (
        id, email, phone, project, company, contact_name, site_location,
        area, complexity, deliverables_json, payload_json,
        estimate_zar, estimate_formatted, estimate_low, estimate_high, field_days, process_days, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        leadId,
        email,
        phone || null,
        project,
        body.company ? String(body.company) : null,
        contactVal || null,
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
        estimate.processDays,
        leadStatus
      )
      .run();

    await recordD1SubmitHit(env, rateCheck.ipHash, verification.tier);

    const apiKey = env.RESEND_API_KEY;
    if (apiKey) {
      const from = resolveFromEmail(env.FROM_EMAIL);
      const subjectProject = sanitizeSubjectPart(project, 140);
      const subjectEstimate = sanitizeSubjectPart(estimate.formatted, 80);

      const emailJob = (async () => {
        if (verification.tier === 'instant') {
          const editUrl = await buildEditUrl(env, leadId);
          const clientArgs = {
            project,
            area: estimate.area,
            complexity,
            estimate: estimate.formatted,
            payload,
            company: body.company,
            email,
            phone,
            editUrl,
          };
          await sendResendEmail({
            apiKey,
            from,
            to: email,
            replyTo: ENGINEER_EMAIL,
            subject: `Indicative Scoping Estimate - ${subjectProject}`,
            html: clientEstimateHtml(clientArgs),
            text: clientEstimateText(clientArgs),
          });
        } else if (verification.tier === 'manual_review') {
          const manualClientArgs = {
            project,
            area: estimate.area,
            complexity,
            payload,
            company: body.company,
            email,
            phone,
          };
          await sendResendEmail({
            apiKey,
            from,
            to: email,
            replyTo: ENGINEER_EMAIL,
            subject: `Scoping Request Received - ${subjectProject}`,
            html: clientManualReviewHtml(manualClientArgs),
            text: clientManualReviewText(manualClientArgs),
          });
        }
        // Note: verification.tier === 'flagged' intentionally sends NO email to the submitter.

        if (env.LEAD_NOTIFY_EMAIL) {
          const leadNotifyArgs = {
            leadId,
            email,
            phone,
            project,
            company: body.company,
            estimate: estimate.formatted,
            payload,
            verification,
            origin: requestOrigin,
          };
          let adminSubject = `New lead: ${subjectProject} (${subjectEstimate})`;
          if (verification.tier === 'flagged') {
            adminSubject = `[FLAGGED · Pricing Withheld] ${subjectProject} (${subjectEstimate})`;
          } else if (verification.tier === 'manual_review') {
            adminSubject = `[Manual Review · Personal Email] New lead: ${subjectProject} (${subjectEstimate})`;
          }
          await sendResendEmail({
            apiKey,
            from,
            to: env.LEAD_NOTIFY_EMAIL,
            replyTo: email,
            subject: adminSubject,
            html: leadNotifyHtml(leadNotifyArgs),
            text: leadNotifyText(leadNotifyArgs),
          });
        }
      })().catch((err) => console.error('[quote] email failed', err));

      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(emailJob);
      } else {
        await emailJob;
      }
    } else {
      console.log('[quote] Skipping email (no RESEND_API_KEY)');
    }

    if (verification.tier !== 'instant') {
      return json({
        success: true,
        mode: 'manual_review',
        leadId,
      });
    }

    return json({
      success: true,
      mode: 'instant',
      estimate: estimate.formatted,
      low: estimate.low,
      mid: estimate.mid,
      high: estimate.high,
      leadId,
    });
  } catch (error) {
    console.error('[quote] error', error);
    return json({ success: false, error: 'Internal Server Error' }, 500);
  }
}

async function handlePutQuote(request, env, ctx) {
  const ip = getClientIp(request);
  if (!allowQuote(ip)) {
    return json({ success: false, error: 'Too many requests. Please try again later.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ success: false, error: 'Invalid JSON body' }, 400);
  }
  if (!isPlainObject(body)) {
    return json({ success: false, error: 'Invalid JSON body' }, 400);
  }

  const leadId = String(body.leadId || '').trim();
  const token = String(body.token || '').trim();
  const tokenCheck = await verifyEditToken(env, leadId, token);
  if (!tokenCheck.valid) {
    return json({ success: false, error: INVALID_TOKEN_ERROR }, 401);
  }

  const rawEmail = String(body.email || '');
  const project = String(body.project || '').trim();
  if (!rawEmail.trim() || !project) {
    return json({ success: false, error: 'email and project are required' }, 400);
  }
  const email = parseSafeEmail(rawEmail);
  if (!email) {
    return json({ success: false, error: 'Valid email is required' }, 400);
  }

  const phone = String(body.phone || '').trim();
  const contactCheckVal =
    body.contact_name || body.contact ? String(body.contact_name || body.contact).trim() : '';
  const editVerification = evaluateLeadSubmission({
    email,
    phone,
    contact: contactCheckVal,
    company: body.company,
    project,
    location: body.location || body.site_location,
    websiteHoneypot: body.hp_website,
  });

  if (editVerification.tier === 'flagged') {
    return json(
      {
        success: false,
        error: 'Please provide valid business contact and project details.',
      },
      400
    );
  }
  if (editVerification.tier === 'manual_review') {
    return json(
      {
        success: false,
        error:
          'Please keep a valid business email address to update your instant estimate, or reply to isaiah@3dscanmetrics.co.za.',
      },
      400
    );
  }

  const area = parseFloat(body.area) || 0;
  const complexity = String(body.complexity || 'Commercial/Retail/Residential');
  const deliverables = Array.isArray(body.deliverables) ? body.deliverables.map(String) : [];

  try {
    const existing = await env.DB.prepare('SELECT * FROM leads WHERE id = ?').bind(leadId).first();
    if (!existing) {
      return json({ success: false, error: 'Quote request not found.' }, 404);
    }
    if (existing.status !== 'new') {
      const lockedPayload = {
        success: false,
        locked: true,
        status: existing.status,
        project: existing.project,
        error: LOCKED_LEAD_ERROR,
      };
      if (existing.status !== 'closed') {
        lockedPayload.estimate = existing.estimate_formatted;
      }
      return json(lockedPayload, 409);
    }

    const canEdit = await checkD1EditLimit(env, leadId);
    if (!canEdit) {
      return json({ success: false, error: MAX_EDITS_ERROR }, 429);
    }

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

    const requestOrigin = extractRequestOrigin(request);
    const sanitizedEditable = sanitizeEditablePayload(body);
    const newPayload = {
      ...sanitizedEditable,
      email,
      phone,
      project,
      complexity,
      deliverables,
      publicEstimate: estimate.formatted,
      publicLow: estimate.low,
      publicMid: estimate.mid,
      publicHigh: estimate.high,
      ...(requestOrigin ? { _origin: requestOrigin } : {}),
    };

    const existingPayload = safeParseJsonObject(existing.payload_json);
    const oldPayloadForDiff = {
      email: existing.email || '',
      phone: existing.phone || '',
      project: existing.project || '',
      company: existing.company || '',
      contact_name: existing.contact_name || '',
      location: existing.site_location || '',
      area: existing.area ?? '',
      complexity: existing.complexity || '',
      ...existingPayload,
    };

    const changes = computeLeadChanges(
      oldPayloadForDiff,
      newPayload,
      existing.estimate_formatted,
      estimate.formatted
    );

    const companyVal = newPayload.company ? String(newPayload.company) : null;
    const contactVal =
      newPayload.contact_name || newPayload.contact
        ? String(newPayload.contact_name || newPayload.contact)
        : null;
    const locationVal = newPayload.location ? String(newPayload.location) : null;

    const updateResult = await env.DB.prepare(
      `UPDATE leads SET
        email = ?, phone = ?, project = ?, company = ?, contact_name = ?,
        site_location = ?, area = ?, complexity = ?, deliverables_json = ?,
        payload_json = ?, estimate_zar = ?, estimate_formatted = ?,
        estimate_low = ?, estimate_high = ?, field_days = ?, process_days = ?,
        updated_at = datetime('now')
      WHERE id = ? AND status = 'new'`
    )
      .bind(
        email,
        phone || null,
        project,
        companyVal,
        contactVal,
        locationVal,
        estimate.area,
        complexity,
        JSON.stringify(deliverables),
        JSON.stringify(newPayload),
        estimate.mid,
        estimate.formatted,
        estimate.low,
        estimate.high,
        estimate.fieldDays,
        estimate.processDays,
        leadId
      )
      .run();

    if (updateResult?.meta?.changes === 0) {
      return json(
        {
          success: false,
          locked: true,
          error: LOCKED_LEAD_ERROR,
        },
        409
      );
    }

    await recordD1EditHit(env, leadId, {
      previousEstimate: existing.estimate_formatted,
      estimate: estimate.formatted,
      changedFields: changes.length,
    });

    const apiKey = env.RESEND_API_KEY;
    if (apiKey) {
      const from = resolveFromEmail(env.FROM_EMAIL);
      const subjectProject = sanitizeSubjectPart(project, 140);
      const subjectEstimate = sanitizeSubjectPart(estimate.formatted, 80);
      const subjectPrevEstimate = sanitizeSubjectPart(existing.estimate_formatted || '', 80);
      const estimateChanged =
        Boolean(subjectPrevEstimate) && subjectPrevEstimate !== subjectEstimate;

      const emailJob = (async () => {
        const editUrl = await buildEditUrl(env, leadId);
        const clientArgs = {
          project,
          area: estimate.area,
          complexity,
          estimate: estimate.formatted,
          payload: newPayload,
          company: newPayload.company,
          email,
          phone,
          editUrl,
          isRevision: true,
          previousEstimate: existing.estimate_formatted,
        };
        await sendResendEmail({
          apiKey,
          from,
          to: email,
          replyTo: ENGINEER_EMAIL,
          subject: `Updated Scoping Estimate - ${subjectProject}`,
          html: clientEstimateHtml(clientArgs),
          text: clientEstimateText(clientArgs),
        });

        if (env.LEAD_NOTIFY_EMAIL) {
          const leadNotifyArgs = {
            leadId,
            email,
            phone,
            project,
            company: newPayload.company,
            estimate: estimate.formatted,
            payload: newPayload,
            isRevision: true,
            previousEstimate: existing.estimate_formatted,
            changes,
            origin: requestOrigin,
          };
          const adminSubject = estimateChanged
            ? `Lead updated by client: ${subjectProject} (${subjectPrevEstimate} -> ${subjectEstimate})`
            : `Lead updated by client: ${subjectProject} (${subjectEstimate})`;
          await sendResendEmail({
            apiKey,
            from,
            to: env.LEAD_NOTIFY_EMAIL,
            replyTo: email,
            subject: adminSubject,
            html: leadNotifyHtml(leadNotifyArgs),
            text: leadNotifyText(leadNotifyArgs),
          });
        }
      })().catch((err) => console.error('[quote] revision email failed', err));

      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(emailJob);
      } else {
        await emailJob;
      }
    } else {
      console.log('[quote] Skipping revision email (no RESEND_API_KEY)');
    }

    return json({
      success: true,
      updated: true,
      leadId,
      estimate: estimate.formatted,
      previousEstimate: existing.estimate_formatted,
      low: estimate.low,
      mid: estimate.mid,
      high: estimate.high,
    });
  } catch (error) {
    console.error('[quote] PUT error', error);
    return json({ success: false, error: 'Internal Server Error' }, 500);
  }
}

export function extractRequestOrigin(request) {
  const headers = request?.headers;
  const rawIp =
    (typeof headers?.get === 'function'
      ? headers.get('CF-Connecting-IP') || headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      : '') || '';
  const cf = request?.cf && typeof request.cf === 'object' ? request.cf : {};

  const ip = cleanOriginField(rawIp, 120);
  const city = cleanOriginField(cf.city, 120);
  const region = cleanOriginField(cf.region, 120);
  const country = cleanOriginField(cf.country, 120);
  const rawAsn = cf.asn != null ? cleanOriginField(cf.asn, 32).replace(/^AS/i, '').trim() : '';
  const asn = rawAsn ? `AS${rawAsn}` : '';
  const isp = cleanOriginField(cf.asOrganization, 120);
  const timezone = cleanOriginField(cf.timezone, 120);

  if (!ip && !city && !region && !country && !isp) {
    return null;
  }

  return { ip, city, region, country, asn, isp, timezone };
}

function cleanOriginField(value, maxLen = 120) {
  if (value === null || value === undefined) return '';
  const stripped = String(value)
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!stripped) return '';
  const chars = Array.from(stripped);
  return chars.length <= maxLen ? stripped : chars.slice(0, maxLen).join('').trimEnd();
}

export function sanitizeEditablePayload(raw) {
  if (!isPlainObject(raw)) return {};
  const result = {};
  for (const key of EDITABLE_PAYLOAD_KEYS) {
    if (Object.prototype.hasOwnProperty.call(raw, key) && raw[key] !== undefined) {
      result[key] = raw[key];
    }
  }
  if (result.location === undefined && raw.site_location !== undefined) {
    result.location = raw.site_location;
  }
  return result;
}

export function resolveFromEmail(raw) {
  if (typeof raw !== 'string' || /[\x00-\x1f\x7f]/.test(raw)) {
    return DEFAULT_FROM_EMAIL;
  }
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_FROM_EMAIL;

  const bare = parseSafeEmail(trimmed);
  if (bare) return bare;

  const match = /^([^<>]+)<([^<>]+)>$/.exec(trimmed);
  if (!match) return DEFAULT_FROM_EMAIL;

  const displayName = match[1].trim();
  const safeAddr = parseSafeEmail(match[2]);
  if (!displayName || !safeAddr) return DEFAULT_FROM_EMAIL;

  return `${displayName} <${safeAddr}>`;
}

function safeParseJsonObject(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function getClientIp(request) {
  return (
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'unknown'
  );
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function noStore(response) {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, headers });
}

function cors(response) {
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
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

async function checkD1SubmitRateLimit(env, ip) {
  const ipHash = await sha256Hex(ip || 'unknown');
  if (env?.DB && typeof env.DB.prepare === 'function') {
    try {
      const row = await env.DB.prepare(
        `SELECT COUNT(*) AS cnt FROM ai_automation_logs
         WHERE entity_type = 'quote_ip' AND entity_id = ? AND action_type = 'QUOTE_SUBMIT'
           AND created_at >= datetime('now', '-1 day')`
      )
        .bind(ipHash)
        .first();
      const cnt = row?.cnt != null ? Number(row.cnt) : NaN;
      if (Number.isFinite(cnt)) {
        return {
          allowed: cnt < MAX_SUBMITS_PER_IP_24H,
          ipHash,
          source: 'd1',
        };
      }
    } catch (err) {
      console.warn('[quote] D1 rate-limit query fallback to memory:', err?.message || err);
    }
  }
  return {
    allowed: allowQuote(ip),
    ipHash,
    source: 'memory',
  };
}

async function recordD1SubmitHit(env, ipHash, tier) {
  if (!env?.DB || typeof env.DB.prepare !== 'function' || !ipHash) return;
  try {
    await env.DB.prepare(
      `INSERT INTO ai_automation_logs (id, entity_type, entity_id, action_type, status, result_json)
       VALUES (?, 'quote_ip', ?, 'QUOTE_SUBMIT', ?, ?)`
    )
      .bind(crypto.randomUUID(), ipHash, String(tier || 'instant'), JSON.stringify({ tier }))
      .run();
  } catch (err) {
    console.warn('[quote] D1 submit hit log skipped:', err?.message || err);
  }
}

async function checkD1EditLimit(env, leadId) {
  if (!env?.DB || typeof env.DB.prepare !== 'function' || !leadId) return true;
  try {
    const row = await env.DB.prepare(
      `SELECT COUNT(*) AS cnt FROM ai_automation_logs
       WHERE entity_type = 'lead' AND entity_id = ? AND action_type = 'CLIENT_EDIT'`
    )
      .bind(leadId)
      .first();
    const cnt = row?.cnt != null ? Number(row.cnt) : NaN;
    if (Number.isFinite(cnt)) {
      return cnt < MAX_EDITS_PER_LEAD;
    }
  } catch (err) {
    console.warn('[quote] D1 edit limit check skipped:', err?.message || err);
  }
  return true;
}

async function recordD1EditHit(env, leadId, meta) {
  if (!env?.DB || typeof env.DB.prepare !== 'function' || !leadId) return;
  try {
    await env.DB.prepare(
      `INSERT INTO ai_automation_logs (id, entity_type, entity_id, action_type, status, result_json)
       VALUES (?, 'lead', ?, 'CLIENT_EDIT', 'COMPLETED', ?)`
    )
      .bind(crypto.randomUUID(), leadId, JSON.stringify(meta || {}))
      .run();
  } catch (err) {
    console.warn('[quote] D1 edit hit log skipped:', err?.message || err);
  }
}
