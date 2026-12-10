import { GoogleGenAI, Type } from '@google/genai';
import { Resend } from 'resend';
import {
  formatZarCurrency,
  htmlToPlainText,
  renderBrandedCrmEmail,
  sanitizeEmailSubject,
} from '@/lib/emailTemplate';

export interface OverdueInvoicePromptInput {
  invoiceId: string;
  clientName: string;
  clientEmail: string;
  projectName: string;
  totalZar: number;
  dueDate: string;
}

function formatInvoiceRef(invoiceId: string): string {
  const raw = String(invoiceId ?? '').trim();
  if (!raw) return 'INV-PENDING';
  return raw.toUpperCase().startsWith('INV-')
    ? raw.toUpperCase()
    : `INV-${raw.slice(0, 8).toUpperCase()}`;
}

function buildBrandedFollowup(input: OverdueInvoicePromptInput, bodyText: string) {
  const invRef = formatInvoiceRef(input.invoiceId);
  const formattedAmount = formatZarCurrency(input.totalZar);

  return renderBrandedCrmEmail({
    preheader: `Payment reminder for ${invRef} — ${input.projectName} (${formattedAmount})`,
    eyebrow: 'Overdue Invoice Follow-Up',
    title: 'Payment Reminder',
    channelLabel: '3D Scan Metrics Accounts',
    plainBody: bodyText,
    summaryRows: [
      { label: 'Invoice Reference', value: invRef },
      { label: 'Project', value: input.projectName || '3D Laser Scanning Services' },
      { label: 'Due Date', value: input.dueDate || 'Past Due' },
    ],
    highlightLabel: 'Amount Due',
    highlightValue: formattedAmount,
    footnote:
      'If payment has already been made, please disregard this notice or reply with your proof of payment.',
  });
}

function defaultFallbackPlainBody(input: OverdueInvoicePromptInput): string {
  const invRef = formatInvoiceRef(input.invoiceId);
  const formattedAmount = formatZarCurrency(input.totalZar);
  return `Dear ${input.clientName || 'Valued Client'},\n\nThis is a polite reminder that invoice ${invRef} for ${input.projectName} (${formattedAmount}) was due on ${input.dueDate}.\n\nPlease arrange settlement at your earliest convenience or reply directly with your proof of payment so we can update your account.`;
}

/**
 * Uses Gemini 2.5 Flash to draft personalized, professional follow-up emails for overdue invoices.
 */
export async function draftOverdueInvoiceEmail(input: OverdueInvoicePromptInput) {
  const fallbackSubject = sanitizeEmailSubject(
    `Overdue Invoice Reminder: ${input.projectName || formatInvoiceRef(input.invoiceId)}`
  );
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey) {
    console.warn('[AI Follow-up] GEMINI_API_KEY is not set. Using fallback message.');
    const rendered = buildBrandedFollowup(input, defaultFallbackPlainBody(input));
    return {
      subject: fallbackSubject,
      htmlBody: rendered.html,
      textBody: rendered.text,
      urgencyScore: 5,
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const invRef = formatInvoiceRef(input.invoiceId);
  const prompt = `Draft a polite, professional payment reminder email body in plain text (no HTML tags, no markdown, and no closing signature block since a formal signature is attached automatically) for an overdue 3D laser scanning invoice.
Client: ${input.clientName}
Project: ${input.projectName}
Invoice Reference: ${invRef}
Amount Due: ${formatZarCurrency(input.totalZar)}
Due Date: ${input.dueDate}`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            subject: { type: Type.STRING },
            bodyText: { type: Type.STRING },
            urgencyScore: { type: Type.NUMBER },
          },
          required: ['subject', 'bodyText', 'urgencyScore'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}') as {
      subject?: string;
      bodyText?: string;
      htmlBody?: string;
      urgencyScore?: number;
    };

    const sanitizedPlainBody =
      htmlToPlainText(parsed.bodyText || parsed.htmlBody || '') || defaultFallbackPlainBody(input);
    const subject = sanitizeEmailSubject(parsed.subject) || fallbackSubject;
    const rendered = buildBrandedFollowup(input, sanitizedPlainBody);

    if (process.env.RESEND_API_KEY && input.clientEmail) {
      const resend = new Resend(process.env.RESEND_API_KEY);
      await resend.emails.send({
        from: '3D Scan Metrics Accounts <accounts@3dscanmetrics.co.za>',
        to: input.clientEmail,
        cc: ['isaiah@3dscanmetrics.co.za'],
        replyTo: 'isaiah@3dscanmetrics.co.za',
        subject,
        html: rendered.html,
        text: rendered.text,
      });
    }

    return {
      subject,
      htmlBody: rendered.html,
      textBody: rendered.text,
      urgencyScore: typeof parsed.urgencyScore === 'number' ? parsed.urgencyScore : 5,
    };
  } catch (error) {
    console.error('[AI Follow-up Error]:', error);
    const rendered = buildBrandedFollowup(input, defaultFallbackPlainBody(input));
    return {
      subject: fallbackSubject,
      htmlBody: rendered.html,
      textBody: rendered.text,
      urgencyScore: 5,
    };
  }
}
