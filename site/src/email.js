const BRAND = {
  red: '#ff3b30',
  ctaRed: '#dc2626',
  orange: '#f97316',
  orangeText: '#c2410c',
  navy: '#0f172a',
  bodyText: '#334155',
  muted: '#475569',
  background: '#f8fafc',
  border: '#e2e8f0',
  rowDivider: '#f1f5f9',
  diffBackground: '#fff7ed',
  diffBorder: '#fed7aa',
  diffDivider: '#ffedd5',
  white: '#ffffff',
};

const LOGO_URL = 'https://www.3dscanmetrics.co.za/logo.png';
const WEBSITE_URL = 'https://www.3dscanmetrics.co.za';
const LINKEDIN_URL = 'https://www.linkedin.com/company/3d-scan-metrics/';
const ENGINEER_EMAIL = 'isaiah@3dscanmetrics.co.za';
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

const DELIVERABLE_ORDER = ['raw', 'viewer', 'cad', 'topo', 'bim'];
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
  '_verification',
  '_origin',
  'hp_website',
  'formElapsedMs',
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

export function clientEstimateHtml({
  project,
  area,
  complexity,
  estimate,
  payload,
  company,
  email,
  phone,
  editUrl,
  isRevision = false,
  previousEstimate,
} = {}) {
  const model = buildClientEstimateModel({
    project,
    area,
    complexity,
    estimate,
    payload,
    company,
    email,
    phone,
    editUrl,
    isRevision,
    previousEstimate,
  });

  const safeProject = escapeHtml(model.projectName);
  const safeEstimate = escapeHtml(model.estimateStr);

  const summaryRows = [
    summaryRow('Site Size / Area', model.siteAreaText),
    summaryRow('Complexity', model.complexityText),
    ...(model.siteLocation ? [summaryRow('Site Location', model.siteLocation)] : []),
    ...(model.formattedDeliverables.length > 0
      ? [summaryRow('Deliverables', model.formattedDeliverables.join(', '))]
      : []),
  ].join('');

  const previousRangeHtml = model.showPreviousEstimate
    ? `<p style="margin:8px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.5;">Previous range: <span style="text-decoration:line-through;">${escapeHtml(model.previousEstimateStr)}</span></p>`
    : '';

  const actionBarHtml = renderClientActionBar(model);
  const recapHtml = model.hasPayload
    ? `
      <p style="margin:26px 0 12px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:15px;font-weight:700;line-height:1.4;">${
        model.isRevision ? 'Your updated questionnaire' : 'Your submitted questionnaire'
      }</p>
      ${model.recapSections.map((section) => renderSectionTable(section)).join('')}`
    : '';

  const introHtml = model.isRevision
    ? `We have received your updated scoping details for <strong style="color:${BRAND.navy};">${safeProject}</strong>. Here is your revised <strong style="color:${BRAND.navy};">preliminary range</strong>:`
    : `Thank you for using our Instant Pricing Engine. Based on the specifications provided, here is a <strong style="color:${BRAND.navy};">preliminary range</strong> for <strong style="color:${BRAND.navy};">${safeProject}</strong>:`;

  return emailDocument({
    preheader: escapeHtml(
      model.isRevision
        ? `Your updated scoping estimate for ${model.projectName || 'your project'}`
        : `Your preliminary scoping estimate for ${model.projectName || 'your project'}`
    ),
    title: model.isRevision ? 'Your Updated Scoping Estimate' : 'Your Indicative Scoping Estimate',
    eyebrow: model.isRevision ? 'Instant Pricing Engine · Revised Scope' : 'Instant Pricing Engine',
    content: `
      ${renderClientOnBehalfHtml()}
      <p style="margin:0 0 24px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:16px;line-height:1.65;">
        ${introHtml}
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;background:${BRAND.background};border:1px solid ${BRAND.border};border-left:5px solid ${BRAND.red};border-radius:10px;">
        <tr>
          <td style="padding:22px 24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              ${summaryRows}
              <tr>
                <td colspan="2" style="padding:18px 0 0;border-top:1px solid ${BRAND.border};">
                  <p style="margin:0 0 6px;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:1.1px;line-height:1.4;text-transform:uppercase;">Indicative range</p>
                  <p style="margin:0;color:${BRAND.red};font-family:${FONT_STACK};font-size:27px;font-weight:700;line-height:1.25;">${safeEstimate}</p>
                  ${previousRangeHtml}
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
      ${actionBarHtml}
      ${recapHtml}
      <p style="margin:24px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.65;">This is an automated rough estimate, not a formal quotation. A lead engineer will review your parameters and follow up with a binding quote, availability, and next steps.</p>
      ${renderIsaiahSignatureHtml()}
    `,
  });
}

export function clientEstimateText({
  project,
  area,
  complexity,
  estimate,
  payload,
  company,
  email,
  phone,
  editUrl,
  isRevision = false,
  previousEstimate,
} = {}) {
  const model = buildClientEstimateModel({
    project,
    area,
    complexity,
    estimate,
    payload,
    company,
    email,
    phone,
    editUrl,
    isRevision,
    previousEstimate,
  });

  const heading = model.isRevision
    ? '3D SCAN METRICS — YOUR UPDATED SCOPING ESTIMATE'
    : '3D SCAN METRICS — YOUR INDICATIVE SCOPING ESTIMATE';

  const lines = [
    heading,
    '='.repeat(heading.length),
    'Sent via 3D Scan Metrics Instant Estimator · on behalf of Isaiah Mpofu',
    `Replies go directly to ${ENGINEER_EMAIL}`,
    '',
    'ESTIMATE SUMMARY',
    `Project:          ${model.projectName || '—'}`,
    `Site Size / Area: ${model.siteAreaText || '—'}`,
    `Complexity:       ${model.complexityText || '—'}`,
  ];

  if (model.siteLocation) {
    lines.push(`Site Location:    ${model.siteLocation}`);
  }
  if (model.formattedDeliverables.length > 0) {
    lines.push(`Deliverables:     ${model.formattedDeliverables.join(', ')}`);
  }
  lines.push(`Indicative Range: ${model.estimateStr || '—'}`);
  if (model.showPreviousEstimate) {
    lines.push(`Previous Range:   ${model.previousEstimateStr}`);
  }

  lines.push('', 'NEXT STEPS', `Reply to confirm or ask a question: ${ENGINEER_EMAIL}`);
  if (model.safeEditUrl) {
    lines.push(
      `Edit Your Answers (active for 7 days): ${model.safeEditUrl}`,
      'Need to adjust your area, deliverables, or dates? Your edit link stays active for 7 days while our engineer reviews your request.'
    );
  }

  if (model.hasPayload) {
    lines.push(
      '',
      model.isRevision ? 'YOUR UPDATED QUESTIONNAIRE' : 'YOUR SUBMITTED QUESTIONNAIRE',
      '----------------------------'
    );
    for (const section of model.recapSections) {
      lines.push('', `${section.number}. ${section.title.toUpperCase()}`);
      for (const row of section.rows) {
        lines.push(`- ${row.label}: ${row.text}`);
      }
    }
  }

  lines.push(
    '',
    'This is an automated rough estimate, not a formal quotation. A lead engineer will review your parameters and follow up with a binding quote, availability, and next steps.',
    '',
    renderIsaiahSignatureText(),
    '',
    '---',
    '3D Scan Metrics · South Africa · https://www.3dscanmetrics.co.za'
  );

  return lines.join('\n');
}

export function clientManualReviewHtml({
  project,
  area,
  complexity,
  payload,
  company,
  email,
  phone,
} = {}) {
  const model = buildClientManualReviewModel({
    project,
    area,
    complexity,
    payload,
    company,
    email,
    phone,
  });

  const safeProject = escapeHtml(model.projectName || 'your project');

  const summaryRows = [
    summaryRow('Site Size / Area', model.siteAreaText),
    summaryRow('Complexity', model.complexityText),
    ...(model.siteLocation ? [summaryRow('Site Location', model.siteLocation)] : []),
    ...(model.formattedDeliverables.length > 0
      ? [summaryRow('Deliverables', model.formattedDeliverables.join(', '))]
      : []),
  ].join('');

  const actionBarHtml = `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 6px;border-collapse:collapse;">
        <tr>
          <td align="left" style="padding:0;">
            <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="display:inline-table;vertical-align:top;margin:0 0 8px 0;border-collapse:separate;">
              <tr>
                <td align="center" bgcolor="${BRAND.ctaRed}" style="background-color:${BRAND.ctaRed};border:1px solid ${BRAND.ctaRed};border-radius:8px;mso-padding-alt:12px 20px;">
                  <a href="${escapeHtml(model.clientReplyMailto)}" style="display:inline-block;padding:12px 20px;background-color:${BRAND.ctaRed};border:1px solid ${BRAND.ctaRed};border-radius:7px;color:${BRAND.white};font-family:${FONT_STACK};font-size:14px;font-weight:700;line-height:1.2;text-decoration:none;">Reply to Our Engineer</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>`;

  const recapHtml = model.hasPayload
    ? `
      <p style="margin:26px 0 12px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:15px;font-weight:700;line-height:1.4;">Your submitted questionnaire</p>
      ${model.recapSections.map((section) => renderSectionTable(section)).join('')}`
    : '';

  return emailDocument({
    preheader: escapeHtml(
      `We received your scoping request for ${model.projectName || 'your project'} — an engineer is reviewing your parameters`
    ),
    title: 'Scoping Request Received',
    eyebrow: 'Instant Pricing Engine · Engineer Review',
    content: `
      ${renderClientOnBehalfHtml()}
      <p style="margin:0 0 14px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:16px;line-height:1.65;">
        Thank you for submitting your project scoping details for <strong style="color:${BRAND.navy};">${safeProject}</strong>.
      </p>
      <p style="margin:0 0 22px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:15px;line-height:1.65;">
        Instant automated pricing requires a verified company email domain. Our lead engineer will personally review your submitted parameters and follow up with a tailored indicative range, availability, and next steps.
      </p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;background:${BRAND.background};border:1px solid ${BRAND.border};border-left:5px solid ${BRAND.orange};border-radius:10px;">
        <tr>
          <td style="padding:22px 24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              ${summaryRows}
              <tr>
                <td colspan="2" style="padding:18px 0 0;border-top:1px solid ${BRAND.border};">
                  <p style="margin:0 0 5px;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:1.1px;line-height:1.4;text-transform:uppercase;">Review Status</p>
                  <p style="margin:0;color:${BRAND.navy};font-family:${FONT_STACK};font-size:20px;font-weight:700;line-height:1.3;">Assigned to Lead Engineer</p>
                  <p style="margin:6px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.5;">Have drawings, floor plans, or a company email address to share? Reply directly to accelerate your quote.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
      ${actionBarHtml}
      ${recapHtml}
      <p style="margin:24px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.65;">We typically respond within one business day with a tailored indicative range and mobilisation availability.</p>
      ${renderIsaiahSignatureHtml()}
    `,
  });
}

export function clientManualReviewText({
  project,
  area,
  complexity,
  payload,
  company,
  email,
  phone,
} = {}) {
  const model = buildClientManualReviewModel({
    project,
    area,
    complexity,
    payload,
    company,
    email,
    phone,
  });

  const heading = '3D SCAN METRICS — SCOPING REQUEST RECEIVED';
  const lines = [
    heading,
    '='.repeat(heading.length),
    'Sent via 3D Scan Metrics Instant Estimator · on behalf of Isaiah Mpofu',
    `Replies go directly to ${ENGINEER_EMAIL}`,
    '',
    `Thank you for submitting your project scoping details for ${model.projectName || 'your project'}.`,
    'Instant automated pricing requires a verified company email domain. Our lead engineer will personally review your submitted parameters and follow up with a tailored indicative range, availability, and next steps.',
    '',
    'REQUEST SUMMARY',
    `Project:          ${model.projectName || '—'}`,
    `Site Size / Area: ${model.siteAreaText || '—'}`,
    `Complexity:       ${model.complexityText || '—'}`,
  ];

  if (model.siteLocation) {
    lines.push(`Site Location:    ${model.siteLocation}`);
  }
  if (model.formattedDeliverables.length > 0) {
    lines.push(`Deliverables:     ${model.formattedDeliverables.join(', ')}`);
  }
  lines.push('Review Status:    Assigned to Lead Engineer');

  lines.push(
    '',
    'NEXT STEPS',
    `Reply to Our Engineer (${ENGINEER_EMAIL}) with any floor plans, drawings, or additional context.`
  );

  if (model.hasPayload) {
    lines.push('', 'YOUR SUBMITTED QUESTIONNAIRE', '----------------------------');
    for (const section of model.recapSections) {
      lines.push('', `${section.number}. ${section.title.toUpperCase()}`);
      for (const row of section.rows) {
        lines.push(`- ${row.label}: ${row.text}`);
      }
    }
  }

  lines.push(
    '',
    'We typically respond within one business day with a tailored indicative range and mobilisation availability.',
    '',
    renderIsaiahSignatureText(),
    '',
    '---',
    '3D Scan Metrics · South Africa · https://www.3dscanmetrics.co.za'
  );

  return lines.join('\n');
}

export function leadNotifyHtml({
  leadId,
  email,
  phone,
  project,
  company,
  estimate,
  payload,
  isRevision = false,
  previousEstimate,
  changes,
  verification,
  origin,
} = {}) {
  const revision = Boolean(isRevision);
  const normVerification = normalizeVerification(verification);
  const normOrigin = normalizeOrigin(
    origin !== undefined ? origin : isPlainObject(payload) ? payload._origin : null
  );
  const withholdEstimateInReply =
    normVerification?.tier === 'manual_review' || normVerification?.tier === 'flagged';
  const model = buildLeadModel({
    leadId,
    email,
    phone,
    project,
    company,
    estimate,
    payload,
    withholdEstimateInReply,
  });
  const previousEstStr = cleanStr(previousEstimate);
  const showPreviousEstimate = Boolean(revision && previousEstStr && previousEstStr !== model.estimateStr);
  const normalizedChanges = normalizeLeadChanges(changes, {
    includeEstimateChange: showPreviousEstimate,
    previousEstimate: previousEstStr,
    currentEstimate: model.estimateStr,
  });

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

  const previousRangeHtml = showPreviousEstimate
    ? `<p style="margin:6px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.5;">Previous range: <span style="text-decoration:line-through;">${escapeHtml(previousEstStr)}</span></p>`
    : '';

  const verificationBanner = renderVerificationBannerHtml(normVerification);
  const actionButtons = renderActionBar(model);
  const changesCard = revision ? renderChangesCard(normalizedChanges) : '';
  const sectionTables = model.sections.map((section) => renderSectionTable(section)).join('');
  const originCard = renderOriginCardHtml(normOrigin);

  const preheaderParts = [
    model.projectName || (revision ? 'Updated estimate lead' : 'New estimate lead'),
    model.companyName || model.contactName || model.clientEmail,
    model.estimateStr,
  ].filter(Boolean);

  let eyebrow = revision ? 'MetricsCRM revision alert' : 'MetricsCRM notification';
  let title = revision ? 'Lead Updated by Client' : 'New Instant Estimate Lead';
  let preheaderPrefix = revision ? 'Lead updated by client' : 'New instant estimate lead';

  if (normVerification?.tier === 'flagged') {
    eyebrow = 'MetricsCRM · Flagged Submission';
    title = 'Flagged Lead Submission';
    preheaderPrefix = 'Flagged submission (pricing withheld)';
  } else if (normVerification?.tier === 'manual_review') {
    eyebrow = 'MetricsCRM · Manual Review Required';
    title = 'Manual Review Lead';
    preheaderPrefix = 'Manual review required (personal email)';
  }

  return emailDocument({
    preheader: escapeHtml(`${preheaderPrefix}: ${preheaderParts.join(' · ')}`),
    title,
    eyebrow,
    content: `
      ${verificationBanner}
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:separate;background:${BRAND.background};border:1px solid ${BRAND.border};border-left:5px solid ${BRAND.red};border-radius:10px;">
        <tr>
          <td style="padding:22px 24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              ${summaryRows}
              <tr>
                <td colspan="2" style="padding:18px 0 0;border-top:1px solid ${BRAND.border};">
                  <p style="margin:0 0 5px;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:1px;line-height:1.4;text-transform:uppercase;">Indicative range</p>
                  <p style="margin:0;color:${BRAND.red};font-family:${FONT_STACK};font-size:24px;font-weight:700;line-height:1.3;">${escapeHtml(model.estimateStr) || '—'}</p>
                  ${previousRangeHtml}
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
      ${actionButtons}
      ${changesCard}
      <p style="margin:26px 0 12px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:15px;font-weight:700;line-height:1.4;">${
        revision ? 'Updated questionnaire' : 'Submitted questionnaire'
      }</p>
      ${sectionTables}
      ${originCard}
      <p style="margin:20px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.6;">Open MetricsCRM (Worker <strong style="color:${BRAND.navy};">crm-admin</strong>) to edit the questionnaire and issue a formal quote.</p>
    `,
  });
}

export function leadNotifyText({
  leadId,
  email,
  phone,
  project,
  company,
  estimate,
  payload,
  isRevision = false,
  previousEstimate,
  changes,
  verification,
  origin,
} = {}) {
  const model = buildLeadModel({ leadId, email, phone, project, company, estimate, payload });
  const revision = Boolean(isRevision);
  const normVerification = normalizeVerification(verification);
  const normOrigin = normalizeOrigin(
    origin !== undefined ? origin : isPlainObject(payload) ? payload._origin : null
  );
  const previousEstStr = cleanStr(previousEstimate);
  const showPreviousEstimate = Boolean(revision && previousEstStr && previousEstStr !== model.estimateStr);
  const normalizedChanges = normalizeLeadChanges(changes, {
    includeEstimateChange: showPreviousEstimate,
    previousEstimate: previousEstStr,
    currentEstimate: model.estimateStr,
  });

  let heading = revision
    ? '3D SCAN METRICS — LEAD UPDATED BY CLIENT'
    : '3D SCAN METRICS — NEW INSTANT ESTIMATE LEAD';
  if (normVerification?.tier === 'flagged') {
    heading = '3D SCAN METRICS — FLAGGED LEAD SUBMISSION';
  } else if (normVerification?.tier === 'manual_review') {
    heading = '3D SCAN METRICS — MANUAL REVIEW LEAD';
  }

  const lines = [heading, '='.repeat(heading.length)];

  if (normVerification?.tier === 'flagged') {
    lines.push(
      '',
      'LEAD GUARD ALERT · FLAGGED SUBMISSION',
      'No automated estimate email or edit link was sent to the submitter. Lead was saved as closed to keep your active pipeline clean.'
    );
    if (normVerification.reasons.length > 0) {
      lines.push('Detected signals:');
      for (const reason of normVerification.reasons) {
        lines.push(`- ${reason}`);
      }
    }
  } else if (normVerification?.tier === 'manual_review') {
    lines.push(
      '',
      'LEAD GUARD ALERT · MANUAL REVIEW REQUIRED',
      'Automated pricing & edit link were WITHHELD from the client (personal email domain). Review the scope below and reply directly if legitimate.'
    );
  }

  lines.push(
    '',
    'LEAD SUMMARY',
    `Contact Person: ${model.contactName || '—'}`,
    `Company:        ${model.companyName || '—'}`,
    `Email:          ${model.clientEmail || '—'}`,
    `Phone:          ${model.clientPhone || '—'}`,
    `Project:        ${model.projectName || '—'}`,
    `Site Location:  ${model.siteLocation || '—'}`,
    `Lead ID:        ${model.leadIdStr || '—'}`,
    `Indicative Est: ${model.estimateStr || '—'}`
  );

  if (showPreviousEstimate) {
    lines.push(`Previous Est:   ${previousEstStr}`);
  }

  if (revision) {
    lines.push('', 'CHANGES MADE BY CLIENT', '----------------------');
    if (normalizedChanges.length > 0) {
      for (const change of normalizedChanges) {
        lines.push(`- ${change.label}: ${change.from} -> ${change.to}`);
      }
    } else {
      lines.push('- No field values changed (client re-confirmed their scope).');
    }
  }

  lines.push(
    '',
    revision ? 'UPDATED QUESTIONNAIRE' : 'SUBMITTED QUESTIONNAIRE',
    '-----------------------'
  );

  for (const section of model.sections) {
    lines.push('', `${section.number}. ${section.title.toUpperCase()}`);
    for (const row of section.rows) {
      lines.push(`- ${row.label}: ${row.text}`);
    }
  }

  if (normOrigin) {
    lines.push('', 'SUBMISSION NETWORK (Admin Only)', '-------------------------------');
    if (normOrigin.location) lines.push(`Location:      ${normOrigin.location}`);
    if (normOrigin.network) lines.push(`Network / ISP: ${normOrigin.network}`);
    if (normOrigin.ip) lines.push(`IP Address:    ${normOrigin.ip}`);
  }

  lines.push(
    '',
    '---',
    'Reply directly to this email to contact the client, or open MetricsCRM (Worker crm-admin) to edit the questionnaire and issue a formal quote.'
  );

  return lines.join('\n');
}

export function computeLeadChanges(oldPayload, newPayload, oldEstimate, newEstimate) {
  const oldP = isPlainObject(oldPayload) ? oldPayload : {};
  const newP = isPlainObject(newPayload) ? newPayload : {};
  const changes = [];

  const pushIfChanged = (label, fromVal, toVal) => {
    const fromStr = cleanStr(fromVal) || 'Not specified';
    const toStr = cleanStr(toVal) || 'Not specified';
    if (fromStr !== toStr) {
      changes.push({ label, from: fromStr, to: toStr });
    }
  };

  const oldEst = cleanStr(oldEstimate);
  const newEst = cleanStr(newEstimate);
  if (oldEst !== newEst && (oldEst || newEst)) {
    changes.push({
      label: 'Estimate Range',
      from: oldEst || 'Not specified',
      to: newEst || 'Not specified',
    });
  }

  pushIfChanged('Project Name', oldP.project, newP.project);
  pushIfChanged('Contact Person', oldP.contact_name || oldP.contact, newP.contact_name || newP.contact);
  pushIfChanged('Company', oldP.company, newP.company);
  pushIfChanged('Email', oldP.email, newP.email);
  pushIfChanged('Phone', oldP.phone, newP.phone);
  pushIfChanged('Site Location', oldP.location || oldP.site_location, newP.location || newP.site_location);
  pushIfChanged('Project Purpose', oldP.purpose, newP.purpose);
  pushIfChanged('Facility / Complexity', oldP.complexity, newP.complexity);
  pushIfChanged('Site Size / Area', formatSiteArea(oldP), formatSiteArea(newP));
  pushIfChanged(
    'Reference / Drawings Link',
    cleanStr(oldP.reference) || 'None provided',
    cleanStr(newP.reference) || 'None provided'
  );
  pushIfChanged('Site Access', oldP.access, newP.access);
  pushIfChanged('Safety / PPE Requirements', oldP.safety, newP.safety);
  pushIfChanged('Power & Lighting', oldP.power, newP.power);
  pushIfChanged('Accuracy Requirement', formatAccuracyLabel(oldP.accuracy), formatAccuracyLabel(newP.accuracy));

  const oldDelivCodes = normalizeDeliverableCodes(oldP.deliverables);
  const newDelivCodes = normalizeDeliverableCodes(newP.deliverables);
  const oldHasBim = oldDelivCodes.includes('bim');
  const newHasBim = newDelivCodes.includes('bim');
  const oldRawLod = cleanStr(oldP.bimLevel || oldP.lod);
  const newRawLod = cleanStr(newP.bimLevel || newP.lod);

  if (oldDelivCodes.join('|') !== newDelivCodes.join('|')) {
    const oldDelivText =
      oldDelivCodes.length > 0
        ? oldDelivCodes.map((d) => formatDeliverable(d, oldRawLod || '300')).join(', ')
        : 'Not specified';
    const newDelivText =
      newDelivCodes.length > 0
        ? newDelivCodes.map((d) => formatDeliverable(d, newRawLod || '300')).join(', ')
        : 'Not specified';
    changes.push({ label: 'Deliverables', from: oldDelivText, to: newDelivText });
  }

  if (oldHasBim || newHasBim || oldRawLod || newRawLod) {
    const oldLodText = oldHasBim || oldRawLod ? formatBimLod(oldRawLod || '300') : 'Not specified';
    const newLodText = newHasBim || newRawLod ? formatBimLod(newRawLod || '300') : 'Not specified';
    if (oldLodText !== newLodText) {
      changes.push({ label: 'BIM Level of Development', from: oldLodText, to: newLodText });
    }
  }

  const oldSystems = normalizeSystemsList(oldP.systems);
  const newSystems = normalizeSystemsList(newP.systems);
  if (oldSystems.key !== newSystems.key) {
    changes.push({
      label: 'BIM Systems to Model',
      from: oldSystems.display || 'Not specified',
      to: newSystems.display || 'Not specified',
    });
  }

  pushIfChanged('Target Mobilisation Date', formatDateValue(oldP.dateMob), formatDateValue(newP.dateMob));
  pushIfChanged('Target Delivery Date', formatDateValue(oldP.dateDue), formatDateValue(newP.dateDue));

  return changes;
}

function buildClientEstimateModel({
  project,
  area,
  complexity,
  estimate,
  payload,
  company,
  email,
  phone,
  editUrl,
  isRevision,
  previousEstimate,
}) {
  const hasPayload = Boolean(isPlainObject(payload) && Object.keys(payload).length > 0);
  const sanitizedPayload = hasPayload ? { ...payload } : {};
  delete sanitizedPayload._origin;
  const mergedPayload = hasPayload
    ? {
        area,
        complexity,
        ...sanitizedPayload,
      }
    : {
        area,
        complexity,
      };

  const leadModel = buildLeadModel({
    email,
    phone,
    project,
    company,
    estimate,
    payload: mergedPayload,
  });

  const siteAreaText = formatSiteArea(mergedPayload);
  const complexityText = cleanStr(mergedPayload.complexity || complexity) || 'Not specified';
  const previousEstimateStr = cleanStr(previousEstimate);
  const revision = Boolean(isRevision);
  const showPreviousEstimate = Boolean(
    revision && previousEstimateStr && previousEstimateStr !== leadModel.estimateStr
  );
  const safeEditUrl = parseSafeHttpUrl(editUrl);
  const clientReplyMailto = buildClientReplyMailto({
    projectName: leadModel.projectName,
    estimateStr: leadModel.estimateStr,
    isRevision: revision,
  });

  return {
    projectName: leadModel.projectName,
    estimateStr: leadModel.estimateStr,
    siteAreaText,
    complexityText,
    siteLocation: leadModel.siteLocation,
    formattedDeliverables: leadModel.formattedDeliverables,
    hasPayload,
    recapSections: leadModel.sections.filter((section) => section.number <= 4),
    isRevision: revision,
    previousEstimateStr,
    showPreviousEstimate,
    safeEditUrl,
    clientReplyMailto,
  };
}

function buildClientManualReviewModel({
  project,
  area,
  complexity,
  payload,
  company,
  email,
  phone,
}) {
  const hasPayload = Boolean(isPlainObject(payload) && Object.keys(payload).length > 0);
  const sanitizedPayload = hasPayload ? { ...payload } : {};
  delete sanitizedPayload.publicEstimate;
  delete sanitizedPayload.publicLow;
  delete sanitizedPayload.publicMid;
  delete sanitizedPayload.publicHigh;
  delete sanitizedPayload._origin;

  const mergedPayload = hasPayload
    ? {
        area,
        complexity,
        ...sanitizedPayload,
      }
    : {
        area,
        complexity,
      };

  const leadModel = buildLeadModel({
    email,
    phone,
    project,
    company,
    estimate: '',
    payload: mergedPayload,
  });

  const siteAreaText = formatSiteArea(mergedPayload);
  const complexityText = cleanStr(mergedPayload.complexity || complexity) || 'Not specified';
  const clientReplyMailto = buildManualReviewReplyMailto({
    projectName: leadModel.projectName,
  });

  return {
    projectName: leadModel.projectName,
    siteAreaText,
    complexityText,
    siteLocation: leadModel.siteLocation,
    formattedDeliverables: leadModel.formattedDeliverables,
    hasPayload,
    recapSections: leadModel.sections.filter((section) => section.number <= 4),
    clientReplyMailto,
  };
}

function buildManualReviewReplyMailto({ projectName }) {
  const safeProj = collapseInline(projectName || 'My Project', 110) || 'My Project';
  const subject = `Re: Scoping Request - ${safeProj}`;
  const body = [
    'Hi Isaiah,',
    '',
    `Following up on my 3D laser scanning scoping request for ${safeProj}:`,
    '',
    'Here are any additional project details, drawings, or company contact info:',
    '',
  ].join('\r\n');

  const url = `mailto:${ENGINEER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (url.length <= 1800) return url;

  const fallbackSubject = 'Re: Scoping Request';
  const fallbackBody = [
    'Hi Isaiah,',
    '',
    'Following up on my 3D laser scanning scoping request:',
    '',
  ].join('\r\n');
  return `mailto:${ENGINEER_EMAIL}?subject=${encodeURIComponent(fallbackSubject)}&body=${encodeURIComponent(fallbackBody)}`;
}

function normalizeVerification(verification) {
  if (!isPlainObject(verification)) return null;
  const tier = cleanStr(verification.tier).toLowerCase();
  if (tier !== 'manual_review' && tier !== 'flagged' && tier !== 'instant') {
    return null;
  }
  const reasons = Array.isArray(verification.reasons)
    ? verification.reasons.map((r) => cleanStr(r)).filter(Boolean)
    : [];
  return {
    tier,
    emailKind: cleanStr(verification.emailKind),
    reasons,
  };
}

function renderVerificationBannerHtml(verification) {
  if (!verification || verification.tier === 'instant') return '';

  if (verification.tier === 'flagged') {
    const reasonsHtml =
      verification.reasons.length > 0
        ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:10px 0 0;border-collapse:collapse;">
            ${verification.reasons
              .map(
                (reason) => `
              <tr>
                <td valign="top" width="14" style="width:14px;padding:2px 0;color:#b91c1c;font-family:${FONT_STACK};font-size:13px;font-weight:700;line-height:1.45;">&bull;</td>
                <td valign="top" style="padding:2px 0;color:#7f1d1d;font-family:${FONT_STACK};font-size:13px;line-height:1.45;word-break:break-word;">${escapeHtml(reason)}</td>
              </tr>`
              )
              .join('')}
          </table>`
        : '';

    return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;border-collapse:separate;background:#fef2f2;border:1px solid #fecaca;border-left:5px solid ${BRAND.ctaRed};border-radius:10px;">
        <tr>
          <td style="padding:16px 20px;">
            <p style="margin:0 0 6px;color:#b91c1c;font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:0.9px;line-height:1.4;text-transform:uppercase;">Flagged Submission &middot; Pricing &amp; Client Email Withheld</p>
            <p style="margin:0;color:#7f1d1d;font-family:${FONT_STACK};font-size:13px;line-height:1.55;">No automated estimate email or edit link was sent to the submitter. Lead was saved as <strong style="color:#7f1d1d;">closed</strong> to keep your active pipeline clean.</p>
            ${reasonsHtml}
          </td>
        </tr>
      </table>`;
  }

  if (verification.tier === 'manual_review') {
    return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 18px;border-collapse:separate;background:${BRAND.diffBackground};border:1px solid ${BRAND.diffBorder};border-left:5px solid ${BRAND.orange};border-radius:10px;">
        <tr>
          <td style="padding:16px 20px;">
            <p style="margin:0 0 6px;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:0.9px;line-height:1.4;text-transform:uppercase;">Manual Review Required &middot; Personal Email Domain</p>
            <p style="margin:0;color:${BRAND.navy};font-family:${FONT_STACK};font-size:13px;line-height:1.55;">Automated pricing &amp; edit link were <strong>WITHHELD</strong> from the client (personal email domain). Review the scope below and reply directly if legitimate.</p>
          </td>
        </tr>
      </table>`;
  }

  return '';
}

function normalizeOrigin(origin) {
  if (!isPlainObject(origin)) return null;
  const city = cleanOriginStr(origin.city);
  const region = cleanOriginStr(origin.region);
  const country = cleanOriginStr(origin.country);
  const location = [city, region, country].filter(Boolean).join(', ');

  const isp = cleanOriginStr(origin.isp || origin.asOrganization);
  const rawAsn = cleanOriginStr(origin.asn).replace(/^AS/i, '').trim();
  const asn = rawAsn ? `AS${rawAsn}` : '';
  const network = isp && asn ? `${isp} (${asn})` : isp || asn;

  const ip = cleanOriginStr(origin.ip);
  const timezone = cleanOriginStr(origin.timezone);

  if (!location && !network && !ip) return null;
  return { location, network, ip, timezone };
}

function cleanOriginStr(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function renderOriginCardHtml(origin) {
  if (!origin) return '';

  const rows = [];
  if (origin.location) {
    rows.push({ label: 'Location', html: escapeHtml(origin.location) });
  }
  if (origin.network) {
    rows.push({ label: 'Network / ISP', html: escapeHtml(origin.network) });
  }
  if (origin.ip) {
    rows.push({
      label: 'IP Address',
      html: `<span style="font-family:Consolas, Monaco, monospace;font-size:12px;color:${BRAND.navy};">${escapeHtml(origin.ip)}</span>`,
    });
  }
  if (rows.length === 0) return '';

  const rowsHtml = rows
    .map((row, idx) => {
      const isLast = idx === rows.length - 1;
      const borderStyle = isLast ? '' : `border-bottom:1px solid ${BRAND.border};`;
      return `
        <tr>
          <td width="38%" valign="top" style="width:38%;padding:9px 14px 9px 16px;${borderStyle}color:${BRAND.muted};font-family:${FONT_STACK};font-size:12px;font-weight:600;line-height:1.5;">${escapeHtml(row.label)}</td>
          <td width="62%" valign="top" style="width:62%;padding:9px 16px 9px 0;${borderStyle}color:${BRAND.navy};font-family:${FONT_STACK};font-size:13px;line-height:1.5;word-break:break-word;">${row.html}</td>
        </tr>`;
    })
    .join('');

  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="${BRAND.background}" style="margin:18px 0 0;border-collapse:separate;background:${BRAND.background};border:1px solid ${BRAND.border};border-radius:8px;">
        <tr>
          <td colspan="2" style="padding:10px 16px;border-bottom:1px solid ${BRAND.border};">
            <p style="margin:0;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:11px;font-weight:700;letter-spacing:0.9px;line-height:1.4;text-transform:uppercase;">SUBMISSION NETWORK &middot; ADMIN ONLY</p>
          </td>
        </tr>
        ${rowsHtml}
      </table>`;
}

function buildLeadModel({
  leadId,
  email,
  phone,
  project,
  company,
  estimate,
  payload,
  withholdEstimateInReply = false,
}) {
  const p = isPlainObject(payload) ? payload : {};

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
        withholdEstimateInReply,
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
        { label: 'Accuracy Requirement', text: formatAccuracyLabel(p.accuracy) },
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
    formattedDeliverables,
    sections,
  };
}

function renderClientOnBehalfHtml() {
  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;border-collapse:separate;background:${BRAND.background};border:1px solid ${BRAND.border};border-radius:8px;">
        <tr>
          <td style="padding:10px 14px;">
            <p style="margin:0;color:${BRAND.navy};font-family:${FONT_STACK};font-size:12px;font-weight:600;line-height:1.45;">
              Sent via 3D Scan Metrics Instant Estimator &middot; <span style="color:${BRAND.orangeText};">on behalf of Isaiah Mpofu</span>
            </p>
            <p style="margin:3px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:11px;line-height:1.45;">
              Replies go directly to <a href="mailto:${ENGINEER_EMAIL}" style="color:${BRAND.ctaRed};text-decoration:none;font-weight:600;">${ENGINEER_EMAIL}</a>
            </p>
          </td>
        </tr>
      </table>`;
}

function renderIsaiahSignatureHtml() {
  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 0;border-collapse:collapse;">
        <tr>
          <td style="padding:18px 0 0;border-top:1px solid ${BRAND.border};">
            <p style="margin:0 0 12px;color:${BRAND.bodyText};font-family:${FONT_STACK};font-size:15px;line-height:1.5;">Kind regards,</p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              <tr>
                <td style="border-left:3px solid ${BRAND.red};padding:2px 0 2px 14px;">
                  <p style="margin:0;color:${BRAND.navy};font-family:${FONT_STACK};font-size:16px;font-weight:700;line-height:1.3;">Isaiah Mpofu</p>
                  <p style="margin:2px 0 0;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:13px;font-weight:600;line-height:1.4;">3D Scan Metrics Laser Scanning</p>
                  <p style="margin:4px 0 8px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.45;">Freelance Geomatics ZA (Pty) Ltd t/a 3D Scan Metrics &middot; Reg: 2018/643721/07</p>
                  <p style="margin:0 0 4px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.55;">
                    <a href="tel:+27827336873" style="color:${BRAND.ctaRed};text-decoration:none;font-weight:600;">+27 82 733 6873</a>
                    &nbsp;&middot;&nbsp;
                    <a href="mailto:${ENGINEER_EMAIL}" style="color:${BRAND.ctaRed};text-decoration:none;font-weight:600;">${ENGINEER_EMAIL}</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${WEBSITE_URL}" target="_blank" rel="noopener noreferrer" style="color:${BRAND.ctaRed};text-decoration:none;font-weight:600;">www.3dscanmetrics.co.za</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${LINKEDIN_URL}" target="_blank" rel="noopener noreferrer" style="color:${BRAND.ctaRed};text-decoration:none;font-weight:600;">LinkedIn</a>
                  </p>
                  <p style="margin:0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.45;">Johannesburg, South Africa</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>`;
}

function renderIsaiahSignatureText() {
  return [
    'Kind regards,',
    '',
    'Isaiah Mpofu',
    '3D Scan Metrics Laser Scanning',
    'Freelance Geomatics ZA (Pty) Ltd t/a 3D Scan Metrics · Reg: 2018/643721/07',
    `Tel: +27 82 733 6873 | Email: ${ENGINEER_EMAIL}`,
    `Web: ${WEBSITE_URL} | LinkedIn: ${LINKEDIN_URL}`,
    'Johannesburg, South Africa',
  ].join('\n');
}

function renderClientActionBar(model) {
  const replyBtn = `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="display:inline-table;vertical-align:top;margin:0 10px 8px 0;border-collapse:separate;">
      <tr>
        <td align="center" bgcolor="${BRAND.ctaRed}" style="background-color:${BRAND.ctaRed};border:1px solid ${BRAND.ctaRed};border-radius:8px;mso-padding-alt:12px 20px;">
          <a href="${escapeHtml(model.clientReplyMailto)}" style="display:inline-block;padding:12px 20px;background-color:${BRAND.ctaRed};border:1px solid ${BRAND.ctaRed};border-radius:7px;color:${BRAND.white};font-family:${FONT_STACK};font-size:14px;font-weight:700;line-height:1.2;text-decoration:none;">Reply to Confirm or Ask a Question</a>
        </td>
      </tr>
    </table>`;

  const editBtn = model.safeEditUrl
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="display:inline-table;vertical-align:top;margin:0 0 8px 0;border-collapse:separate;">
        <tr>
          <td align="center" bgcolor="${BRAND.white}" style="background-color:${BRAND.white};border:1px solid #cbd5e1;border-radius:8px;mso-padding-alt:12px 18px;">
            <a href="${escapeHtml(model.safeEditUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 18px;background-color:${BRAND.white};border:1px solid ${BRAND.white};border-radius:7px;color:${BRAND.navy};font-family:${FONT_STACK};font-size:14px;font-weight:700;line-height:1.2;text-decoration:none;">Edit Your Answers</a>
          </td>
        </tr>
      </table>`
    : '';

  const msoBoth = Boolean(editBtn);
  const helperNote = model.safeEditUrl
    ? `<p style="margin:6px 0 0;color:${BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.55;">Need to adjust your area, deliverables, or dates? Your edit link stays active for 7 days while our engineer reviews your request.</p>`
    : '';

  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0 6px;border-collapse:collapse;">
        <tr>
          <td align="left" style="padding:0;">
            ${msoBoth ? '<!--[if mso]><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td valign="top" style="padding-right:10px;"><![endif]-->' : ''}
            ${replyBtn}
            ${msoBoth ? '<!--[if mso]></td><td valign="top"><![endif]-->' : ''}
            ${editBtn}
            ${msoBoth ? '<!--[if mso]></td></tr></table><![endif]-->' : ''}
            ${helperNote}
          </td>
        </tr>
      </table>`;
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

function renderChangesCard(changes) {
  const rowsHtml =
    changes.length > 0
      ? changes
          .map((change, idx) => {
            const isLast = idx === changes.length - 1;
            const borderStyle = isLast ? '' : `border-bottom:1px solid ${BRAND.diffDivider};`;
            return `
        <tr>
          <td width="38%" valign="top" style="width:38%;padding:10px 14px 10px 16px;${borderStyle}color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;font-weight:600;line-height:1.5;">${escapeHtml(change.label)}</td>
          <td width="62%" valign="top" style="width:62%;padding:10px 16px 10px 0;${borderStyle}color:${BRAND.navy};font-family:${FONT_STACK};font-size:13px;line-height:1.5;word-break:break-word;">
            <span style="color:${BRAND.muted};text-decoration:line-through;">${escapeHtml(change.from)}</span>
            <span style="color:${BRAND.orangeText};font-weight:700;"> &rarr; </span>
            <strong style="color:${BRAND.navy};">${escapeHtml(change.to)}</strong>
          </td>
        </tr>`;
          })
          .join('')
      : `
        <tr>
          <td colspan="2" style="padding:12px 16px;color:${BRAND.muted};font-family:${FONT_STACK};font-size:13px;line-height:1.5;">No field values changed (client re-confirmed their scope).</td>
        </tr>`;

  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 6px;border-collapse:separate;background:${BRAND.diffBackground};border:1px solid ${BRAND.diffBorder};border-left:5px solid ${BRAND.orange};border-radius:10px;">
        <tr>
          <td colspan="2" style="padding:11px 16px;border-bottom:1px solid ${BRAND.diffBorder};">
            <p style="margin:0;color:${BRAND.orangeText};font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:0.8px;line-height:1.4;text-transform:uppercase;">Changes Made by Client</p>
          </td>
        </tr>
        ${rowsHtml}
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

function buildClientReplyMailto({ projectName, estimateStr, isRevision }) {
  const safeProj = collapseInline(projectName || 'My Project', 110) || 'My Project';
  const safeEst = collapseInline(estimateStr, 60);
  const prefix = isRevision ? 'Updated' : 'Indicative';

  const subject = `Re: ${prefix} Scoping Estimate - ${safeProj}`;
  const estClause = safeEst ? ` (indicative range: ${safeEst})` : '';
  const body = [
    'Hi Isaiah,',
    '',
    `Regarding my 3D laser scanning estimate for ${safeProj}${estClause}:`,
    '',
    'I would like to confirm my project scope / ask a question:',
    '',
  ].join('\r\n');

  const url = `mailto:${ENGINEER_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  if (url.length <= 1800) return url;

  const fallbackSubject = `Re: ${prefix} Scoping Estimate`;
  const fallbackBody = [
    'Hi Isaiah,',
    '',
    'Regarding my 3D laser scanning estimate, I would like to confirm my project scope or ask a question:',
    '',
  ].join('\r\n');
  return `mailto:${ENGINEER_EMAIL}?subject=${encodeURIComponent(fallbackSubject)}&body=${encodeURIComponent(fallbackBody)}`;
}

function buildReplyMailto({
  email,
  contactName,
  projectName,
  estimateStr,
  withholdEstimateInReply = false,
}) {
  const safeProj = collapseInline(projectName || 'Your Project', 110) || 'Your Project';
  const safeContact = collapseInline(contactName, 60);
  const safeEst = withholdEstimateInReply ? '' : collapseInline(estimateStr, 60);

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

function normalizeLeadChanges(changes, { includeEstimateChange, previousEstimate, currentEstimate }) {
  const items = [];
  if (Array.isArray(changes)) {
    for (const item of changes) {
      if (!item || typeof item !== 'object') continue;
      const label = cleanStr(item.label);
      if (!label) continue;
      items.push({
        label,
        from: cleanStr(item.from) || 'Not specified',
        to: cleanStr(item.to) || 'Not specified',
      });
    }
  }

  const hasEstimateRow = items.some((item) => item.label.toLowerCase() === 'estimate range');
  if (includeEstimateChange && !hasEstimateRow) {
    items.unshift({
      label: 'Estimate Range',
      from: cleanStr(previousEstimate) || 'Not specified',
      to: cleanStr(currentEstimate) || 'Not specified',
    });
  }

  return items;
}

function normalizeDeliverableCodes(deliverables) {
  if (!Array.isArray(deliverables)) return [];
  const unique = Array.from(new Set(deliverables.map((d) => cleanStr(d)).filter(Boolean)));
  return unique.sort((a, b) => {
    const idxA = DELIVERABLE_ORDER.indexOf(a);
    const idxB = DELIVERABLE_ORDER.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });
}

function normalizeSystemsList(systems) {
  const formatted = Array.from(new Set(formatSystems(systems)));
  const sorted = [...formatted].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  return {
    key: sorted.map((s) => s.toLowerCase()).join('|'),
    display: sorted.join(', '),
  };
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
  if (code === 'viewer') return 'Web-Based 3D Viewer (Legacy)';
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

function formatAccuracyLabel(raw) {
  const val = cleanStr(raw);
  if (!val) return 'Not specified';
  if (val.toLowerCase() === 'standard') {
    return 'Standard — Hybrid TLS Control + SLAM Infill (±5–10mm)';
  }
  if (val.toLowerCase() === 'high precision') {
    return 'High Precision — Terrestrial TLS Only (±2mm)';
  }
  return val;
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

export function parseSafeHttpUrl(raw) {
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

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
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
                <a href="${WEBSITE_URL}" target="_blank" rel="noopener noreferrer" style="color:${BRAND.ctaRed};font-family:${FONT_STACK};font-size:12px;font-weight:700;text-decoration:none;">www.3dscanmetrics.co.za</a>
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
