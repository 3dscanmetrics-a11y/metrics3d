export const EMAIL_BRAND = {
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
  white: '#ffffff',
  successText: '#047857',
  dangerText: '#b91c1c',
} as const;

export const FONT_STACK = "'Outfit', Arial, sans-serif";

export const ISAIAH_IDENTITY = {
  name: 'Isaiah Mpofu',
  brand: '3D Scan Metrics Laser Scanning',
  legalLine: 'Freelance Geomatics ZA (Pty) Ltd t/a 3D Scan Metrics · Reg: 2018/643721/07',
  phoneDisplay: '+27 82 733 6873',
  phoneHref: 'tel:+27827336873',
  email: 'isaiah@3dscanmetrics.co.za',
  emailHref: 'mailto:isaiah@3dscanmetrics.co.za',
  websiteDisplay: 'www.3dscanmetrics.co.za',
  websiteUrl: 'https://www.3dscanmetrics.co.za',
  linkedinUrl: 'https://www.linkedin.com/company/3d-scan-metrics/',
  location: 'Johannesburg, South Africa',
  logoUrl: 'https://www.3dscanmetrics.co.za/logo.png',
} as const;

export interface EmailSummaryRow {
  label: string;
  value: string;
  tone?: 'default' | 'muted' | 'success' | 'danger';
}

export interface BrandedCrmEmailOptions {
  preheader?: string;
  eyebrow: string;
  title: string;
  channelLabel: string;
  plainBody: string;
  summaryRows?: EmailSummaryRow[];
  highlightLabel?: string;
  highlightValue?: string;
  attachmentNames?: string[];
  calloutTitle?: string;
  calloutText?: string;
  footnote?: string;
}

export interface RenderedEmail {
  html: string;
  text: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function parseSafeHttpUrl(raw: unknown): string | null {
  const trimmed = String(raw ?? '').trim();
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

export function formatZarCurrency(value: number): string {
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency: 'ZAR',
  }).format(Number.isFinite(value) ? value : 0);
}

/**
 * Sanitizes email Subject headers by collapsing control characters/newlines/tabs
 * into single spaces, trimming, and capping length safely by Unicode code points.
 */
export function sanitizeEmailSubject(value: unknown, maxLen = 200): string {
  const collapsed = String(value ?? '')
    .replace(/[\x00-\x1f\x7f\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const limit = Math.max(1, Math.floor(maxLen));
  const chars = Array.from(collapsed);
  if (chars.length <= limit) return collapsed;
  return `${chars.slice(0, Math.max(0, limit - 1)).join('').trimEnd()}…`;
}

/**
 * Safely strips HTML tags/entities into clean plain-text paragraphs.
 * Used when sanitizing AI-drafted bodies before rendering through formatPlainTextToHtml.
 */
export function htmlToPlainText(rawHtml: unknown): string {
  const raw = String(rawHtml ?? '');
  if (!raw.trim()) return '';

  const withBreaks = raw
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|blockquote)>/gi, '\n\n')
    .replace(/<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^<>]*)?\/?>/g, '');

  const decoded = withBreaks
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&rsquo;|&lsquo;/gi, "'")
    .replace(/&rdquo;|&ldquo;/gi, '"')
    .replace(/&ndash;/gi, '–')
    .replace(/&mdash;/gi, '—')
    .replace(/&middot;|&bull;/gi, '·')
    .replace(/&amp;/gi, '&');

  return decoded
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Escapes all HTML and splits plain text on blank lines into Outlook/Titan-safe <p> blocks
 * with <br> for single line breaks. Never relies on CSS white-space: pre-line.
 */
export function formatPlainTextToHtml(plainText: string): string {
  const normalized = String(plainText ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';

  const paragraphs = normalized
    .split(/\n\s*\n/)
    .map((para) => para.trim())
    .filter(Boolean);

  return paragraphs
    .map((para) => {
      const safeLines = para
        .split('\n')
        .map((line) => escapeHtml(line.trim()))
        .join('<br>');
      return `<p style="margin:0 0 14px;color:${EMAIL_BRAND.bodyText};font-family:${FONT_STACK};font-size:15px;line-height:1.65;">${safeLines}</p>`;
    })
    .join('\n');
}

/**
 * Checks whether the end of a cover message already contains a closing salutation
 * so we do not duplicate "Kind regards," right above Isaiah Mpofu's signature card.
 */
export function hasClosingSalutation(plainText: string): boolean {
  const lines = String(plainText ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return false;

  const tailLines = lines.slice(-2);
  const closingPattern =
    /^(kind regards|best regards|warm regards|regards|sincerely|yours sincerely|yours faithfully|many thanks|with thanks|thank you|thanks)[,!.]?$/i;

  return tailLines.some((line) => closingPattern.test(line));
}

export function renderIsaiahSignatureHtml(options?: { includeClosing?: boolean }): string {
  const includeClosing = options?.includeClosing ?? true;
  const closingHtml = includeClosing
    ? `<p style="margin:0 0 12px;color:${EMAIL_BRAND.bodyText};font-family:${FONT_STACK};font-size:15px;line-height:1.5;">Kind regards,</p>`
    : '';

  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0 0;border-collapse:collapse;">
        <tr>
          <td style="padding:18px 0 0;border-top:1px solid ${EMAIL_BRAND.border};">
            ${closingHtml}
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              <tr>
                <td style="border-left:3px solid ${EMAIL_BRAND.red};padding:2px 0 2px 14px;">
                  <p style="margin:0;color:${EMAIL_BRAND.navy};font-family:${FONT_STACK};font-size:16px;font-weight:700;line-height:1.3;">${escapeHtml(ISAIAH_IDENTITY.name)}</p>
                  <p style="margin:2px 0 0;color:${EMAIL_BRAND.orangeText};font-family:${FONT_STACK};font-size:13px;font-weight:600;line-height:1.4;">${escapeHtml(ISAIAH_IDENTITY.brand)}</p>
                  <p style="margin:4px 0 8px;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.45;">Freelance Geomatics ZA (Pty) Ltd t/a 3D Scan Metrics &middot; Reg: 2018/643721/07</p>
                  <p style="margin:0 0 4px;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.55;">
                    <a href="${ISAIAH_IDENTITY.phoneHref}" style="color:${EMAIL_BRAND.ctaRed};text-decoration:none;font-weight:600;">${escapeHtml(ISAIAH_IDENTITY.phoneDisplay)}</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${ISAIAH_IDENTITY.emailHref}" style="color:${EMAIL_BRAND.ctaRed};text-decoration:none;font-weight:600;">${escapeHtml(ISAIAH_IDENTITY.email)}</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${ISAIAH_IDENTITY.websiteUrl}" target="_blank" rel="noopener noreferrer" style="color:${EMAIL_BRAND.ctaRed};text-decoration:none;font-weight:600;">${escapeHtml(ISAIAH_IDENTITY.websiteDisplay)}</a>
                    &nbsp;&middot;&nbsp;
                    <a href="${ISAIAH_IDENTITY.linkedinUrl}" target="_blank" rel="noopener noreferrer" style="color:${EMAIL_BRAND.ctaRed};text-decoration:none;font-weight:600;">LinkedIn</a>
                  </p>
                  <p style="margin:0;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.45;">${escapeHtml(ISAIAH_IDENTITY.location)}</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>`;
}

export function renderIsaiahSignatureText(options?: { includeClosing?: boolean }): string {
  const includeClosing = options?.includeClosing ?? true;
  const lines: string[] = [];

  if (includeClosing) {
    lines.push('Kind regards,', '');
  }

  lines.push(
    ISAIAH_IDENTITY.name,
    ISAIAH_IDENTITY.brand,
    ISAIAH_IDENTITY.legalLine,
    `Tel: ${ISAIAH_IDENTITY.phoneDisplay} | Email: ${ISAIAH_IDENTITY.email}`,
    `Web: ${ISAIAH_IDENTITY.websiteUrl} | LinkedIn: ${ISAIAH_IDENTITY.linkedinUrl}`,
    ISAIAH_IDENTITY.location
  );

  return lines.join('\n');
}

function renderOnBehalfHtml(channelLabel: string): string {
  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;border-collapse:separate;background:${EMAIL_BRAND.background};border:1px solid ${EMAIL_BRAND.border};border-radius:8px;">
        <tr>
          <td style="padding:10px 14px;">
            <p style="margin:0;color:${EMAIL_BRAND.navy};font-family:${FONT_STACK};font-size:12px;font-weight:600;line-height:1.45;">
              Sent via ${escapeHtml(channelLabel)} &middot; <span style="color:${EMAIL_BRAND.orangeText};">on behalf of ${escapeHtml(ISAIAH_IDENTITY.name)}</span>
            </p>
            <p style="margin:3px 0 0;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:11px;line-height:1.45;">
              Direct replies go straight to <a href="${ISAIAH_IDENTITY.emailHref}" style="color:${EMAIL_BRAND.ctaRed};text-decoration:none;font-weight:600;">${escapeHtml(ISAIAH_IDENTITY.email)}</a>
            </p>
          </td>
        </tr>
      </table>`;
}

function renderSummaryCardHtml(
  summaryRows: EmailSummaryRow[],
  highlightLabel?: string,
  highlightValue?: string,
  attachmentNames?: string[]
): string {
  const cleanRows = summaryRows.filter((row) => row.label && row.value);
  const cleanAttachments = (attachmentNames || []).map((name) => String(name || '').trim()).filter(Boolean);
  const hasHighlight = Boolean(highlightLabel && highlightValue);

  if (cleanRows.length === 0 && cleanAttachments.length === 0 && !hasHighlight) {
    return '';
  }

  const rowHtmlList: string[] = cleanRows.map((row) => {
    let valueColor: string = EMAIL_BRAND.navy;
    let labelColor: string = EMAIL_BRAND.muted;
    if (row.tone === 'success') {
      valueColor = EMAIL_BRAND.successText;
      labelColor = EMAIL_BRAND.successText;
    } else if (row.tone === 'danger') {
      valueColor = EMAIL_BRAND.dangerText;
    } else if (row.tone === 'muted') {
      valueColor = EMAIL_BRAND.muted;
    }

    return `
        <tr>
          <td valign="top" style="width:152px;padding:0 12px 10px 0;color:${labelColor};font-family:${FONT_STACK};font-size:13px;font-weight:600;line-height:1.5;">${escapeHtml(row.label)}</td>
          <td valign="top" style="padding:0 0 10px;color:${valueColor};font-family:${FONT_STACK};font-size:14px;font-weight:600;line-height:1.5;word-break:break-word;">${escapeHtml(row.value)}</td>
        </tr>`;
  });

  if (cleanAttachments.length > 0) {
    const attachLabel = cleanAttachments.length === 1 ? 'Attached Document' : 'Attached Documents';
    const attachContent =
      cleanAttachments.length === 1
        ? escapeHtml(cleanAttachments[0])
        : cleanAttachments.map((name) => `&bull;&nbsp;${escapeHtml(name)}`).join('<br>');

    rowHtmlList.push(`
        <tr>
          <td valign="top" style="width:152px;padding:0 12px 10px 0;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:13px;font-weight:600;line-height:1.5;">${attachLabel}</td>
          <td valign="top" style="padding:0 0 10px;color:${EMAIL_BRAND.navy};font-family:${FONT_STACK};font-size:13px;line-height:1.55;word-break:break-word;">${attachContent}</td>
        </tr>`);
  }

  const highlightHtml = hasHighlight
    ? `
        <tr>
          <td colspan="2" style="padding:${rowHtmlList.length > 0 ? '16px' : '0'} 0 0;${rowHtmlList.length > 0 ? `border-top:1px solid ${EMAIL_BRAND.border};` : ''}">
            <p style="margin:0 0 5px;color:${EMAIL_BRAND.orangeText};font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:1.1px;line-height:1.4;text-transform:uppercase;">${escapeHtml(highlightLabel)}</p>
            <p style="margin:0;color:${EMAIL_BRAND.red};font-family:${FONT_STACK};font-size:25px;font-weight:700;line-height:1.25;">${escapeHtml(highlightValue)}</p>
          </td>
        </tr>`
    : '';

  return `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:20px 0 0;border-collapse:separate;background:${EMAIL_BRAND.background};border:1px solid ${EMAIL_BRAND.border};border-left:5px solid ${EMAIL_BRAND.red};border-radius:10px;">
        <tr>
          <td style="padding:20px 22px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
              ${rowHtmlList.join('')}
              ${highlightHtml}
            </table>
          </td>
        </tr>
      </table>`;
}

export function renderBrandedCrmEmail(options: BrandedCrmEmailOptions): RenderedEmail {
  const {
    preheader,
    eyebrow,
    title,
    channelLabel,
    plainBody,
    summaryRows = [],
    highlightLabel,
    highlightValue,
    attachmentNames = [],
    calloutTitle,
    calloutText,
    footnote,
  } = options;

  const cleanBody = String(plainBody ?? '').replace(/\r\n?/g, '\n').trim();
  const safePreheader = escapeHtml(preheader || `${title} — 3D Scan Metrics`);
  const onBehalfHtml = renderOnBehalfHtml(channelLabel);
  const bodyHtml = formatPlainTextToHtml(cleanBody);
  const summaryHtml = renderSummaryCardHtml(summaryRows, highlightLabel, highlightValue, attachmentNames);

  const calloutHtml =
    calloutTitle && calloutText
      ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:16px 0 0;border-collapse:separate;background:${EMAIL_BRAND.rowDivider};border:1px solid ${EMAIL_BRAND.border};border-radius:8px;">
        <tr>
          <td style="padding:12px 14px;">
            <p style="margin:0 0 3px;color:${EMAIL_BRAND.navy};font-family:${FONT_STACK};font-size:12px;font-weight:700;line-height:1.45;">${escapeHtml(calloutTitle)}</p>
            <p style="margin:0;color:${EMAIL_BRAND.bodyText};font-family:${FONT_STACK};font-size:12px;line-height:1.55;">${escapeHtml(calloutText)}</p>
          </td>
        </tr>
      </table>`
      : '';

  const footnoteHtml = footnote
    ? `<p style="margin:16px 0 0;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.6;">${escapeHtml(footnote)}</p>`
    : '';

  const includeClosing = !hasClosingSalutation(cleanBody);
  const signatureHtml = renderIsaiahSignatureHtml({ includeClosing });

  const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light">
    <meta name="supported-color-schemes" content="light">
    <title>${escapeHtml(title)}</title>
  </head>
  <body style="margin:0;padding:0;background:${EMAIL_BRAND.background};color:${EMAIL_BRAND.navy};">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;line-height:1px;mso-hide:all;">${safePreheader}</div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;border-collapse:collapse;background:${EMAIL_BRAND.background};">
      <tr>
        <td align="center" style="padding:24px 12px;">
          <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;border-collapse:separate;background:${EMAIL_BRAND.white};border:1px solid ${EMAIL_BRAND.border};border-radius:12px;">
            <tr>
              <td style="padding:22px 28px;border-bottom:4px solid ${EMAIL_BRAND.red};">
                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse;">
                  <tr>
                    <td width="54" valign="middle" style="width:54px;padding:0 14px 0 0;">
                      <img src="${ISAIAH_IDENTITY.logoUrl}" width="52" height="52" alt="3D Scan Metrics" style="display:block;width:52px;height:52px;border:0;border-radius:50%;object-fit:contain;">
                    </td>
                    <td valign="middle" style="padding:0;">
                      <p style="margin:0;color:${EMAIL_BRAND.navy};font-family:${FONT_STACK};font-size:20px;font-weight:700;line-height:1.2;">3D Scan Metrics</p>
                      <p style="margin:5px 0 0;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.4;">Precision reality capture &amp; digital delivery</p>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:32px 28px 34px;">
                <p style="margin:0 0 8px;color:${EMAIL_BRAND.orangeText};font-family:${FONT_STACK};font-size:12px;font-weight:700;letter-spacing:1.2px;line-height:1.4;text-transform:uppercase;">${escapeHtml(eyebrow)}</p>
                <h1 style="margin:0 0 14px;color:${EMAIL_BRAND.navy};font-family:${FONT_STACK};font-size:28px;font-weight:700;letter-spacing:-0.4px;line-height:1.2;">${escapeHtml(title)}</h1>
                <table role="presentation" width="36" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 20px;border-collapse:collapse;">
                  <tr>
                    <td height="3" bgcolor="${EMAIL_BRAND.orange}" style="height:3px;line-height:3px;font-size:0;background-color:${EMAIL_BRAND.orange};border-radius:2px;">&nbsp;</td>
                  </tr>
                </table>
                ${onBehalfHtml}
                ${bodyHtml}
                ${summaryHtml}
                ${calloutHtml}
                ${footnoteHtml}
                ${signatureHtml}
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:20px 28px;background:${EMAIL_BRAND.background};border-top:1px solid ${EMAIL_BRAND.border};border-radius:0 0 12px 12px;">
                <p style="margin:0 0 5px;color:${EMAIL_BRAND.muted};font-family:${FONT_STACK};font-size:12px;line-height:1.5;">3D Scan Metrics &middot; South Africa</p>
                <a href="${ISAIAH_IDENTITY.websiteUrl}" target="_blank" rel="noopener noreferrer" style="color:${EMAIL_BRAND.ctaRed};font-family:${FONT_STACK};font-size:12px;font-weight:700;text-decoration:none;">${escapeHtml(ISAIAH_IDENTITY.websiteDisplay)}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  // Plain-text version
  const heading = `3D SCAN METRICS — ${title.toUpperCase()}`;
  const textLines: string[] = [
    heading,
    '='.repeat(heading.length),
    `Sent via ${channelLabel} · on behalf of ${ISAIAH_IDENTITY.name}`,
    `Direct replies go straight to ${ISAIAH_IDENTITY.email}`,
    '',
  ];

  if (cleanBody) {
    textLines.push(cleanBody);
  }

  const cleanRows = summaryRows.filter((row) => row.label && row.value);
  const cleanAttachments = attachmentNames.map((name) => String(name || '').trim()).filter(Boolean);
  const hasHighlight = Boolean(highlightLabel && highlightValue);

  if (cleanRows.length > 0 || cleanAttachments.length > 0 || hasHighlight) {
    textLines.push('', 'SUMMARY', '-------');
    for (const row of cleanRows) {
      textLines.push(`${row.label}: ${row.value}`);
    }
    if (hasHighlight) {
      textLines.push(`${highlightLabel}: ${highlightValue}`);
    }
    if (cleanAttachments.length > 0) {
      textLines.push(
        `${cleanAttachments.length === 1 ? 'Attached Document' : 'Attached Documents'}: ${cleanAttachments.join(', ')}`
      );
    }
  }

  if (calloutTitle && calloutText) {
    textLines.push('', `${calloutTitle.toUpperCase()}`, calloutText);
  }

  if (footnote) {
    textLines.push('', footnote);
  }

  textLines.push(
    '',
    renderIsaiahSignatureText({ includeClosing }),
    '',
    '---',
    `3D Scan Metrics · South Africa · ${ISAIAH_IDENTITY.websiteUrl}`
  );

  return {
    html,
    text: textLines.join('\n'),
  };
}
