export const MAX_REMINDER_RECIPIENTS = 10;

export const CONTROL_CHAR_REGEX = /[\r\n\x00-\x1f\x7f]/;
const CONTROL_CHAR_GLOBAL_REGEX = /[\r\n\x00-\x1f\x7f]+/g;
const FORBIDDEN_EMAIL_CHARS_REGEX = /[\s<>",;'\\]/;
const LOCAL_PART_REGEX = /^[a-zA-Z0-9.!#$%&*+/=?^_`{|}~-]+$/;
const DOMAIN_LABEL_REGEX = /^[a-zA-Z0-9-]+$/;
const TLD_REGEX = /^[a-zA-Z]{2,63}$/;

export interface ParsedReminderEmailList {
  valid: string[];
  invalid: string[];
  tooMany: boolean;
}

export function isValidStrictEmail(raw: string): boolean {
  if (typeof raw !== 'string') return false;
  if (CONTROL_CHAR_REGEX.test(raw)) return false;

  const trimmed = raw.trim();
  if (!trimmed || trimmed !== raw || trimmed.length > 254) return false;
  if (FORBIDDEN_EMAIL_CHARS_REGEX.test(trimmed)) return false;

  const parts = trimmed.split('@');
  if (parts.length !== 2) return false;

  const [localPart, domainPart] = parts;
  if (!localPart || localPart.length > 64) return false;
  if (localPart.startsWith('.') || localPart.endsWith('.') || localPart.includes('..')) {
    return false;
  }
  if (!LOCAL_PART_REGEX.test(localPart)) return false;

  if (!domainPart || domainPart.length > 253 || domainPart.includes('..')) {
    return false;
  }
  const labels = domainPart.split('.');
  if (labels.length < 2) return false;

  for (const label of labels) {
    if (!label || label.length > 63) return false;
    if (label.startsWith('-') || label.endsWith('-')) return false;
    if (!DOMAIN_LABEL_REGEX.test(label)) return false;
  }

  const tld = labels[labels.length - 1];
  if (!TLD_REGEX.test(tld)) return false;

  return true;
}

function sanitizeControlCharSnippet(raw: string): string {
  const cleaned = raw.replace(CONTROL_CHAR_GLOBAL_REGEX, ' ').trim();
  return cleaned || '(invalid characters)';
}

export function parseReminderEmailList(
  input: unknown,
  existing: string[] = []
): ParsedReminderEmailList {
  const valid: string[] = [];
  const invalid: string[] = [];
  const seen = new Set<string>();
  let tooMany = false;

  if (Array.isArray(existing)) {
    for (const entry of existing) {
      if (typeof entry !== 'string') continue;
      if (CONTROL_CHAR_REGEX.test(entry)) continue;
      const trimmed = entry.trim();
      if (!isValidStrictEmail(trimmed)) continue;
      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (valid.length < MAX_REMINDER_RECIPIENTS) {
        valid.push(trimmed);
      }
    }
  }

  if (input == null) {
    return { valid, invalid: [], tooMany: false };
  }

  const processString = (rawStr: string) => {
    if (CONTROL_CHAR_REGEX.test(rawStr)) {
      invalid.push(sanitizeControlCharSnippet(rawStr));
      return;
    }

    const pieces = rawStr.split(/[,;]+/);
    for (const piece of pieces) {
      const trimmed = piece.trim();
      if (!trimmed) continue;

      if (!isValidStrictEmail(trimmed)) {
        invalid.push(trimmed);
        continue;
      }

      const key = trimmed.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);

      if (valid.length < MAX_REMINDER_RECIPIENTS) {
        valid.push(trimmed);
      } else {
        tooMany = true;
      }
    }
  };

  if (Array.isArray(input)) {
    for (const el of input) {
      if (typeof el !== 'string') {
        invalid.push(String(el));
        continue;
      }
      processString(el);
    }
  } else if (typeof input === 'string') {
    processString(input);
  } else {
    invalid.push(String(input));
  }

  return { valid, invalid, tooMany };
}
