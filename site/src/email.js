const BRAND = {
  red: '#ff3b30',
  ctaRed: '#dc2626',
  orange: '#f97316',
  orangeText: '#c2410c',
  navy: '#0f172a',
  muted: '#475569',
  background: '#f8fafc',
  border: '#e2e8f0',
  rowDivider: '#f1f5f9',
  white: '#ffffff',
};

const LOGO_URL = 'https://www.3dscanmetrics.co.za/logo.png';
const WEBSITE_URL = 'https://www.3dscanmetrics.co.za';
const FONT_STACK = "'Outfit', Arial, sans-serif";

const AREA_BUCKET_LABELS = {
  '100': 'Small (~100 sqm — e.g. single room / pump station)',
  '300': 'Medium (~300 sqm — e.g. standard home / small retail)',
  '1000': 'Large (~1,000 sqm — e.g. multi-story office / warehouse)',
  '5000': 'Massive (~5,000+ sqm — e.g. entire plant / mining pit)',
};

const BIM_LOD_LABELS = {
  '100': 'LOD 100 — Conceptual (Massing, basic shapes)',
  '200': 'LOD 200 — Approximate geometry (Generic elements)',
  '300': 'LOD 300 — Precise geometry (Specific systems)',
  '400': 'LOD 400+ — Fabrication level (Highly detailed)',
};

const BIM_SYSTEM_LABELS = {
  architectural: 'Architectural',
  structural: 'Structural',
  mep: 'MEP Services',
  site: 'Site / Civil',
};

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const KNOWN_PAYLOAD_KEYS = new Set([
  'email',
  'phone',
  'project',
  'company',
  'contact',
  'contact_name',
  'location',
  'site_location',
  'purpose',
  'complexity',
  'area',
  'areaUnknown',
  'areaBucket',
  'reference',
  'access',
  'safety',
  'power',
  'accuracy',
  'deliverables',
  'bimLevel',
  'lod',
  'systems',
  'dateMob',
  'dateDue',
  'publicEstimate',
  'publicLow',
  'publicMid',
  'publicHigh',
]);

export async function sendResendEmail({ apiKey, from, to, subject, html, replyTo, text }) {
  const cleanSubject = String(subject ?? '')
    .replace(/[\x00-\x1f\x7f\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const body = { from, to, subject: cleanSubject, html };
  const safeReplyTo = parseSafeEmail(replyTo);
  if (safeReplyTo) body.reply_to = safeReplyTo;
  if (text) body.text = text;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errBody = await res.text();
    throw new Error(`Resend error ${res.status}: ${errBody}`);
  }

  return res.json();
}

export function clientEstimateHtml({ project, area, complexity, estimate }) {
  const safeProject = escapeHtml(project);
  const safeArea = escapeHtml(area);
  const safeComplexity = escapeHtml(complexity);
  const safeEstimate = escapeHtml(estimate);

  return emailDocument({
    preheader: `Your preliminary scoping estimate for ${safeProject}`,
    title: 'Your Indicative Scoping Estimate',
    eyebrow: 'Instant Pricing Engine',
    content: `
      <p style="margin:0 0 24px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:16px;line-height:1.65;">
        Thank you for using our Instant Pricing Engine. Based on the specifications provided, here is a
        <strong style="color:${BRAND.navy};">preliminary range</strong> for
        <strong style="color:${BRAND.navy};">${safeProject}</strong>:
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;background:${BRAND.background};border:1px solid ${BRAND.border};border-left:5px solid ${BRAND.red};border-radius:10px;">
        <tr>
          <td style="padding:24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              <tr>
                <td style="padding:0 0 12px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:15px;line-height:1.5;"><strong style="color:${BRAND.navy};">Area:</strong> ${safeArea} sqm</td>
              </tr>
              <tr>
                <td style="padding:0 0 22px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:15px;line-height:1.5;"><strong style="color:${BRAND.navy};">Complexity:</strong> ${safeComplexity}</td>
              </tr>
              <tr>
                <td style="padding:20px 0 0;border-top:1px solid ${BRAND.border};">
                  <p style="margin:0 0 6px;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:1.1px;line-height:1.4;text-transform:uppercase;">Indicative range</p>
                  <p style="margin:0;color:${BRAND.red};font-family:${FONT_STACK};font-size:27px;font-weight:700;line-height:1.25;">${safeEstimate}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
      <p style="margin:24px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.65;">This is an automated rough estimate, not a formal quotation. A lead engineer will review your parameters and follow up with a binding quote, availability, and next steps.</p>
    `,
  });
}

export function leadNotifyHtml({ leadId, email, phone, project, company, estimate, payload }) {
  const model = buildLeadModel({ leadId, email, phone, project, company, estimate, payload });

  const summaryRows = [
    summaryRow('Contact Person', model.contactName || '—'),
    summaryRow('Company', model.companyName || '—'),
    summaryRow(
      'Email',
      model.safeEmail
        ? `<a href="mailto:${escapeHtml(model.safeEmail)}" style="color:${BRAND.ctaRed};text-decoration:underline;word-break:break-all;">${escapeHtml(model.clientEmail)}</a>`
        : escapeHtml(model.clientEmail) || '—',
      { isHtml: true }
    ),
    summaryRow(
      'Phone',
      model.telHref
        ? `<a href="tel:${escapeHtml(model.telHref)}" style="color:${BRAND.navy};text-decoration:underline;">${escapeHtml(model.clientPhone)}</a>`
        : escapeHtml(model.clientPhone) || '—',
      { isHtml: true }
    ),
    summaryRow('Project', model.projectName || '—'),
    summaryRow('Site Location', model.siteLocation || '—'),
    summaryRow(
      'Lead ID',
      model.leadIdStr
        ? `<span style="font-family:Consolas, Monaco, monospace;font-size:12px;color:${BRAND.muted};">${escapeHtml(model.leadIdStr)}</span>`
        : '—',
      { isHtml: true }
    ),
  ].join('');

  const actionButtons = renderActionBar(model);
  const sectionTables = model.sections.map((section) => renderSectionTable(section)).join('');

  const preheaderParts = [
    model.projectName || 'New estimate lead',
    model.companyName || model.contactName || model.clientEmail,
    model.estimateStr,
  ].filter(Boolean);

  return emailDocument({
    preheader: escapeHtml(`New instant estimate lead: ${preheaderParts.join(' · ')}`),
    title: 'New Instant Estimate Lead',
    eyebrow: 'MetricsCRM notification',
    content: `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;background:${BRAND.background};border:1px solid ${BRAND.border};border-left:5px solid ${BRAND.red};border-radius:10px;">
        <tr>
          <td style="padding:22px 24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              ${summaryRows}
              <tr>
                <td colspan="2" style="padding:18px 0 0;border-top:1px solid ${BRAND.border};">
                  <p style="margin:0 0 5px;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:1px;line-height:1.4;text-transform:uppercase;">Indicative range</p>
                  <p style="margin:0;color:${BRAND.red};font-family:${FONT_STACK};font-size:24px;font-weight:700;line-height:1.3;">${escapeHtml(model.estimateStr) || '—'}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
      ${actionButtons}
      <p style="margin:26px 0 12px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:15px;font-weight:700;line-height:1.4;">Submitted questionnaire</p>
      ${sectionTables}
      <p style="margin:20px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.6;">Open MetricsCRM (Worker <strong style="color:${BRAND.navy};">crm-admin</strong>) to edit the questionnaire and issue a formal quote.</p>
    `,
  });
}

export function leadNotifyText({ leadId, email, phone, project, company, estimate, payload }) {
  const model = buildLeadModel({ leadId, email, phone, project, company, estimate, payload });
  const lines = [
    '3D SCAN METRICS — NEW INSTANT ESTIMATE LEAD',
    '==========================================',
    '',
    'LEAD SUMMARY',
    `Contact Person: ${model.contactName || '—'}`,
    `Company:        ${model.companyName || '—'}`,
    `Email:          ${model.clientEmail || '—'}`,
    `Phone:          ${model.clientPhone || '—'}`,
    `Project:        ${model.projectName || '—'}`,
    `Site Location:  ${model.siteLocation || '—'}`,
    `Lead ID:        ${model.leadIdStr || '—'}`,
    `Indicative Est: ${model.estimateStr || '—'}`,
    '',
    'SUBMITTED QUESTIONNAIRE',
    '-----------------------',
  ];

  for (const section of model.sections) {
    lines.push('', `${section.number}. ${section.title.toUpperCase()}`);
    for (const row of section.rows) {
      lines.push(`- ${row.label}: ${row.text}`);
    }
  }

  lines.push(
    '',
    '---',
    'Reply directly to this email to contact the client, or open MetricsCRM (Worker crm-admin) to edit the questionnaire and issue a formal quote.'
  );

  return lines.join('\n');
}

function buildLeadModel({ leadId, email, phone, project, company, estimate, payload }) {
  const p = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};

  const contactName = cleanStr(p.contact_name || p.contact);
  const companyName = cleanStr(company || p.company);
  const clientEmail = cleanStr(email || p.email);
  const safeEmail = parseSafeEmail(clientEmail);
  const clientPhone = cleanStr(phone || p.phone);
  const telHref = sanitizeTel(clientPhone);
  const projectName = cleanStr(project || p.project);
  const siteLocation = cleanStr(p.location || p.site_location);
  const leadIdStr = cleanStr(leadId);
  const estimateStr = cleanStr(estimate || p.publicEstimate);

  const replyMailtoUrl = safeEmail
    ? buildReplyMailto({
        email: safeEmail,
        contactName,
        projectName,
        estimateStr,
      })
    : null;

  const deliverables = Array.isArray(p.deliverables) ? p.deliverables.map((d) => cleanStr(d)).filter(Boolean) : [];
  const hasBim = deliverables.includes('bim');
  const rawLod = cleanStr(p.bimLevel || p.lod);
  const effectiveLod = rawLod || '300';

  const formattedDeliverables = deliverables.map((d) => formatDeliverable(d, effectiveLod));
  const deliverablesText = formattedDeliverables.length > 0 ? formattedDeliverables.join(', ') : 'Not specified';
  const deliverablesHtml =
    formattedDeliverables.length > 1
      ? formattedDeliverables.map((item) => `&bull;&nbsp;${escapeHtml(item)}`).join('<br>')
      : escapeHtml(deliverablesText);

  const formattedSystems = formatSystems(p.systems);

  const referenceRaw = cleanStr(p.reference);
  const safeReferenceUrl = parseSafeHttpUrl(referenceRaw);
  const referenceText = referenceRaw || 'None provided';
  const referenceHtml = safeReferenceUrl
    ? `<a href="${escapeHtml(safeReferenceUrl)}" target="_blank" rel="noopener noreferrer" style="color:${BRAND.ctaRed};text-decoration:underline;word-break:break-all;">${escapeHtml(referenceRaw)}</a>`
    : escapeHtml(referenceText);

  const sections = [
    {
      number: 1,
      title: 'Project Scope & Site',
      rows: [
        { label: 'Project Purpose', text: cleanStr(p.purpose) || 'Not specified' },
        { label: 'Facility / Complexity', text: cleanStr(p.complexity) || 'Not specified' },
        { label: 'Site Size / Area', text: formatSiteArea(p) },
        { label: 'Site Location', text: siteLocation || 'Not specified' },
        { label: 'Reference / Drawings Link', text: referenceText, html: referenceHtml },
      ],
    },
    {
      number: 2,
      title: 'Logistics, Access & Safety',
      rows: [
        { label: 'Site Access', text: cleanStr(p.access) || 'Not specified' },
        { label: 'Safety / PPE Requirements', text: cleanStr(p.safety) || 'Not specified' },
        { label: 'Power & Lighting', text: cleanStr(p.power) || 'Not specified' },
      ],
    },
    {
      number: 3,
      title: 'Deliverables & Technical Specs',
      rows: [
        { label: 'Accuracy Requirement', text: cleanStr(p.accuracy) || 'Not specified' },
        { label: 'Deliverables', text: deliverablesText, html: deliverablesHtml },
        ...(hasBim || rawLod
          ? [{ label: 'BIM Level of Development', text: formatBimLod(effectiveLod) }]
          : []),
        ...(formattedSystems.length > 0 || hasBim
          ? [
              {
                label: 'BIM Systems to Model',
                text: formattedSystems.length > 0 ? formattedSystems.join(', ') : 'Not specified',
              },
            ]
          : []),
      ],
    },
    {
      number: 4,
      title: 'Target Schedule',
      rows: [
        { label: 'Target Mobilisation Date', text: formatDateValue(p.dateMob) },
        { label: 'Target Delivery Date', text: formatDateValue(p.dateDue) },
      ],
    },
  ];

  const extraRows = buildExtraRows(p);
  if (extraRows.length > 0) {
    sections.push({
      number: 5,
      title: 'Additional Details',
      rows: extraRows,
    });
  }

  return {
    contactName,
    companyName,
    clientEmail,
    safeEmail,
    clientPhone,
    telHref,
    projectName,
    siteLocation,
    leadIdStr,
    estimateStr,
    replyMailtoUrl,
    sections,
  };
}

function renderActionBar(model) {
  if (!model.replyMailtoUrl && !model.telHref) return '';

  const replyLabel =
    model.contactName && model.contactName.length <= 28
      ? `Reply to ${model.contactName} by Email`
      : 'Reply by Email';

  const replyBtn = model.replyMailtoUrl
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="display:inline-table;vertical-align:top;margin:0 10px 8px 0;border-collapse:separate;">
        <tr>
          <td align="center" bgcolor="${BRAND.ctaRed}" style="background-color:${BRAND.ctaRed};border:1px solid ${BRAND.ctaRed};border-radius:8px;mso-padding-alt:12px 20px;">
            <a href="${escapeHtml(model.replyMailtoUrl)}" style="display:inline-block;padding:12px 20px;background-color:${BRAND.ctaRed};border:1px solid ${BRAND.ctaRed};border-radius:7px;color:${BRAND.white};font-family:${FONT_STACK};font-size:14px;font-weight:700;line-height:1.2;text-decoration:none;">${escapeHtml(replyLabel)}</a>
          </td>
        </tr>
      </table>`
    : '';

  const callBtn = model.telHref
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="display:inline-table;vertical-align:top;margin:0 0 8px 0;border-collapse:separate;">
        <tr>
          <td align="center" bgcolor="${BRAND.white}" style="background-color:${BRAND.white};border:1px solid #cbd5e1;border-radius:8px;mso-padding-alt:12px 18px;">
            <a href="tel:${escapeHtml(model.telHref)}" style="display:inline-block;padding:12px 18px;background-color:${BRAND.white};border:1px solid ${BRAND.white};border-radius:7px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:14px;font-weight:700;line-height:1.2;text-decoration:none;">Call Client</a>
          </td>
        </tr>
      </table>`
    : '';

  const msoBoth = Boolean(replyBtn && callBtn);

  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 6px;border-collapse:collapse;">
        <tr>
          <td align="left" style="padding:0;">
            ${msoBoth ? '<!--[if mso]><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td valign="top" style="padding-right:10px;"><![endif]-->' : ''}
            ${replyBtn}
            ${msoBoth ? '<!--[if mso]></td><td valign="top"><![endif]-->' : ''}
            ${callBtn}
            ${msoBoth ? '<!--[if mso]></td></tr></table><![endif]-->' : ''}
          </td>
        </tr>
      </table>`;
}

function renderSectionTable(section) {
  const rowsHtml = section.rows
    .map((row, idx) => {
      const isLast = idx === section.rows.length - 1;
      const borderStyle = isLast ? '' : `border-bottom:1px solid ${BRAND.rowDivider};`;
      const cellContent = row.html !== undefined ? row.html : escapeHtml(row.text);
      return `
        <tr>
          <td width="38%" valign="top" style="width:38%;padding:10px 14px 10px 16px;${borderStyle}color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;font-weight:600;line-height:1.5;">${escapeHtml(row.label)}</td>
          <td width="62%" valign="top" style="width:62%;padding:10px 16px 10px 0;${borderStyle}color:${BRAND.navy};font-family:${FONT_STACK};font-size:14px;line-height:1.5;word-break:break-word;">${cellContent}</td>
        </tr>`;
    })
    .join('');

  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 14px;border-collapse:separate;background:${BRAND.white};border:1px solid ${BRAND.border};border-radius:8px;">
        <tr>
          <td colspan="2" style="padding:10px 16px;background:${BRAND.background};border-bottom:1px solid ${BRAND.border};border-radius:7px 7px 0 0;">
            <p style="margin:0;color:${BRAND.navy};font-family:${FONT_STACK};font-size:13px;font-weight:700;letter-spacing:0.2px;line-height:1.4;"><span style="color:${BRAND.orangeText};">${section.number}.</span> ${escapeHtml(section.title)}</p>
          </td>
        </tr>
        ${rowsHtml}
      </table>`;
}

function buildReplyMailto({ email, contactName, projectName, estimateStr }) {
  const safeProj = collapseInline(projectName || 'Your Project', 110) || 'Your Project';
  const safeContact = collapseInline(contactName, 60);
  const safeEst = collapseInline(estimateStr, 60);

  const subject = `Re: Your 3D Laser Scanning Estimate - ${safeProj}`;
  const greeting = safeContact ? `Hi ${safeContact},` : 'Hi there,';
  const estClause = safeEst ? ` (indicative range: ${safeEst})` : '';
  const body = [
    greeting,
    '',
    `Thank you for requesting a 3D laser scanning estimate for ${safeProj}${estClause}.`,
    '',
    'Please let us know if your questionnaire details are confirmed, or reply with any floor plans, site drawings, or additional requirements so we can prepare a formal quote.',
    '',
    'Kind regards,',
    '3D Scan Metrics',
  ].join('\r\n');

  const url = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (url.length <= 1800) return url;

  const fallbackSubject = 'Re: Your 3D Laser Scanning Estimate';
  const fallbackBody = [
    'Hi there,',
    '',
    'Thank you for requesting a 3D laser scanning estimate.',
    '',
    'Please reply to confirm your questionnaire details or share any floor plans or drawings so we can prepare a formal quote.',
    '',
    'Kind regards,',
    '3D Scan Metrics',
  ].join('\r\n');
  return `mailto:${email}?subject=${encodeURIComponent(fallbackSubject)}&body=${encodeURIComponent(fallbackBody)}`;
}

function formatSiteArea(p) {
  const isUnknown = p.areaUnknown === true || p.areaUnknown === 'true' || p.areaUnknown === 1;
  if (isUnknown) {
    const bucketKey = cleanStr(p.areaBucket) || cleanStr(p.area);
    if (AREA_BUCKET_LABELS[bucketKey]) return AREA_BUCKET_LABELS[bucketKey];
    if (!bucketKey) return 'Unknown size';
    const withUnit = /sqm/i.test(bucketKey) ? bucketKey : `${bucketKey} sqm`;
    return `Approximate bucket (${withUnit})`;
  }

  const rawArea = cleanStr(p.area);
  if (!rawArea) return 'Not specified';

  const numeric = Number(rawArea.replace(/[\s,]/g, ''));
  if (Number.isFinite(numeric) && numeric > 0) {
    const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(numeric);
    return `${formatted} sqm`;
  }
  return /sqm/i.test(rawArea) ? rawArea : `${rawArea} sqm`;
}

function formatDeliverable(code, bimLod) {
  if (code === 'raw') return 'Raw Point Cloud (.RCP / .E57)';
  if (code === 'viewer') return 'Web Viewer (TruView)';
  if (code === 'cad') return '2D CAD Drawings';
  if (code === 'topo') return 'Topographical Survey / Mesh';
  if (code === 'bim') {
    const normalizedLod = cleanStr(bimLod).replace(/^lod\s*/i, '') || '300';
    return `3D BIM Model (LOD ${normalizedLod})`;
  }
  return code;
}

function formatBimLod(rawLod) {
  const digits = cleanStr(rawLod).replace(/\D/g, '').slice(0, 3);
  if (BIM_LOD_LABELS[digits]) return BIM_LOD_LABELS[digits];
  const cleaned = cleanStr(rawLod);
  if (!cleaned) return 'LOD 300';
  return /^lod\b/i.test(cleaned) ? cleaned : `LOD ${cleaned}`;
}

function formatSystems(systems) {
  let items = [];
  if (Array.isArray(systems)) {
    items = systems.map((s) => cleanStr(s)).filter(Boolean);
  } else if (typeof systems === 'string' && systems.trim()) {
    items = systems
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return items.map((item) => {
    const mapped = BIM_SYSTEM_LABELS[item.toLowerCase()];
    return mapped || formatKeyLabel(item);
  });
}

function formatDateValue(raw) {
  const str = cleanStr(raw);
  if (!str) return 'Not specified';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!match) return str;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return str;

  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return str;
  }
  return `${day} ${MONTHS_SHORT[month - 1]} ${year}`;
}

function buildExtraRows(p) {
  const rows = [];
  for (const key of Object.keys(p)) {
    if (KNOWN_PAYLOAD_KEYS.has(key)) continue;
    const formatted = formatExtraValue(p[key]);
    if (!formatted) continue;
    rows.push({
      label: formatKeyLabel(key),
      text: formatted,
    });
  }
  return rows;
}

function formatExtraValue(val) {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return Number.isFinite(val) ? String(val) : '';
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) {
    const items = val.map((item) => formatExtraValue(item)).filter(Boolean);
    return items.join(', ');
  }
  if (typeof val === 'object') {
    const pairs = Object.entries(val)
      .map(([k, v]) => {
        const fv = formatExtraValue(v);
        return fv ? `${formatKeyLabel(k)}: ${fv}` : '';
      })
      .filter(Boolean);
    return pairs.join('; ');
  }
  return String(val).trim();
}

function formatKeyLabel(key) {
  return String(key ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function parseSafeHttpUrl(raw) {
  const trimmed = cleanStr(raw);
  if (!trimmed || !/^https?:\/\//i.test(trimmed) || /[\s<>"']/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function parseSafeEmail(raw) {
  if (raw === null || raw === undefined) return null;
  const str = String(raw);
  if (/[\x00-\x1f\x7f]/.test(str)) return null;
  const trimmed = str.trim();
  if (!trimmed || trimmed.length > 254) return null;
  if (/[,;%<>"'`?&#\\\s]/.test(trimmed)) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return null;
  return trimmed;
}

function sanitizeTel(raw) {
  const trimmed = cleanStr(raw);
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 3) return null;
  return `${hasPlus ? '+' : ''}${digits}`;
}

function cleanStr(value) {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function collapseInline(str, maxLen) {
  const raw = cleanStr(str);
  const wellFormed = typeof raw.toWellFormed === 'function' ? raw.toWellFormed() : raw;
  const collapsed = wellFormed
    .replace(/[\x00-\x1f\x7f\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return truncateStr(collapsed, maxLen);
}

function truncateStr(str, maxLen) {
  const clean = cleanStr(str);
  const chars = Array.from(clean);
  if (chars.length <= maxLen) return clean;
  return `${chars.slice(0, Math.max(0, maxLen - 1)).join('').trimEnd()}…`;
}

function emailDocument({ preheader, title, eyebrow, content }) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${BRAND.background};color:${BRAND.navy};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;line-height:1px;mso-hide:all;">${preheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;background:${BRAND.background};">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;background:${BRAND.white};border:1px solid ${BRAND.border};border-radius:12px;">
            <tr>
              <td style="padding:22px 28px;border-bottom:4px solid ${BRAND.red};">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
                  <tr>
                    <td width="54" valign="middle" style="width:54px;padding:0 14px 0 0;">
                      <img src="${LOGO_URL}" width="52" height="52" alt="3D Scan Metrics" style="display:block;width:52px;height:52px;border:0;border-radius:50%;object-fit:contain;">
                    </td>
                    <td valign="middle" style="padding:0;">
                      <p style="margin:0;color:${BRAND.navy};font-family:${FONT_STACK};font-size:20px;font-weight:700;line-height:1.2;">3D Scan Metrics</p>
                      <p style="margin:5px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.4;">Precision reality capture &amp; digital delivery</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:34px 28px 36px;">
                <p style="margin:0 0 8px;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:1.2px;line-height:1.4;text-transform:uppercase;">${escapeHtml(eyebrow)}</p>
                <h1 style="margin:0 0 14px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:30px;font-weight:700;letter-spacing:-0.4px;line-height:1.2;">${escapeHtml(title)}</h1>
                <table role="presentation" width="36" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;border-collapse:collapse;">
                  <tr>
                    <td height="3" bgcolor="${BRAND.orange}" style="height:3px;line-height:3px;font-size:0;background-color:${BRAND.orange};border-radius:2px;">&nbsp;</td>
                  </tr>
                </table>
                ${content}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:20px 28px;background:${BRAND.background};border-top:1px solid ${BRAND.border};border-radius:0 0 12px 12px;">
                <p style="margin:0 0 5px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.5;">3D Scan Metrics · South Africa</p>
                <a href="${WEBSITE_URL}" style="color:${BRAND.ctaRed};font-family:${FONT_STACK};font-size:12px;font-weight:700;text-decoration:none;">www.3dscanmetrics.co.za</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function summaryRow(label, value, { isHtml = false } = {}) {
  const rendered = isHtml ? value : escapeHtml(value) || '—';
  return `
    <tr>
      <td valign="top" style="width:124px;padding:0 12px 10px 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;font-weight:600;line-height:1.5;">${escapeHtml(label)}</td>
      <td valign="top" style="padding:0 0 10px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:14px;line-height:1.5;word-break:break-word;">${rendered}</td>
    </tr>`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
