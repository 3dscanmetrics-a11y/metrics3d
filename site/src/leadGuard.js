const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'mailinator.net',
  'mailinator2.com',
  'guerrillamail.com',
  'guerrillamail.org',
  'guerrillamail.net',
  'guerrillamail.biz',
  'guerrillamail.de',
  'guerrillamailblock.com',
  'sharklasers.com',
  'grr.la',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'tempail.com',
  'tempmailo.com',
  '10minutemail.com',
  '10minutemail.net',
  'yopmail.com',
  'yopmail.fr',
  'throwaway.email',
  'getnada.com',
  'nada.email',
  'trashmail.com',
  'trashmail.net',
  'trashmail.org',
  'dispostable.com',
  'maildrop.cc',
  'fakeinbox.com',
  'mohmal.com',
  'mailnesia.com',
  'mintemail.com',
  'burnermail.io',
  'mailcatch.com',
  'mailtemp.info',
  'mail-temp.com',
  'emailondeck.com',
  'emailfake.com',
  'discard.email',
  'moakt.com',
  'tmpmail.org',
  'tmpmail.net',
  'inboxbear.com',
  'dropmail.me',
  'simplelogin.co',
  'simplelogin.com',
  'simplelogin.fr',
  'aleeas.com',
  'slmail.me',
  'anonaddy.me',
  'anonaddy.com',
  'addy.io',
  'duck.com',
  'relay.firefox.com',
  'mozmail.com',
  'privaterelay.appleid.com',
  'example.com',
  'example.org',
  'example.net',
  'test.com',
]);

const APPLE_DOMAINS = new Set(['icloud.com', 'me.com', 'mac.com']);

const APPLE_BURNER_PATTERNS = [
  /^[a-z]{3,16}[._-][a-z]{3,16}[._-]\d{1,2}[a-z]?$/i,
  /^[a-z]{3,16}[._-]\d{2,4}[._-][a-z]{3,16}$/i,
];

const PERSONAL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'icloud.com',
  'me.com',
  'mac.com',
  'yahoo.com',
  'yahoo.co.za',
  'yahoo.co.uk',
  'ymail.com',
  'rocketmail.com',
  'outlook.com',
  'outlook.co.za',
  'hotmail.com',
  'hotmail.co.za',
  'hotmail.co.uk',
  'live.com',
  'live.co.za',
  'msn.com',
  'aol.com',
  'proton.me',
  'protonmail.com',
  'pm.me',
  'gmx.com',
  'gmx.net',
  'mail.com',
  'zoho.com',
  'webmail.co.za',
  'mweb.co.za',
  'telkomsa.net',
  'vodamail.co.za',
  'absamail.co.za',
  'polka.co.za',
  'lantic.net',
  'iafrica.com',
  'yebo.co.za',
  'iburst.co.za',
  'tiscali.co.za',
  'isat.co.za',
]);

const PLACEHOLDER_CONTACTS = new Set([
  'jane doe',
  'john doe',
  'joe bloggs',
  'test',
  'testing',
  'test user',
  'asdf',
  'qwerty',
  'none',
  'n/a',
  'na',
  'null',
  'unknown',
  'anon',
  'anonymous',
  'abc',
  'xyz',
  'foo',
  'bar',
  'fake',
  'admin',
  'user',
  'me',
  'myself',
  'something',
  'someone',
]);

const PLACEHOLDER_COMPANIES = new Set([
  'ta dah',
  'tadah',
  'ta-dah',
  'acme',
  'acme architects',
  'acme corp',
  'test',
  'testing',
  'test company',
  'none',
  'n/a',
  'na',
  'asdf',
  'qwerty',
  'abc',
  'xyz',
  'company',
  'my company',
  'self',
  'personal',
  'private',
  'fake',
  'null',
  'unknown',
  'lol',
  'haha',
  'idk',
  'nothing',
]);

const PROBE_PROJECT_TITLES = new Set([
  'estimate calculation',
  'estimate',
  'price check',
  'pricing check',
  'cost check',
  'cost estimate',
  'just checking',
  'test',
  'testing',
  'test project',
  'asdf',
  'qwerty',
  'none',
  'n/a',
  'na',
  'tbd',
  'quote',
  'calculation',
  'pricing',
  'price',
]);

const SA_FAKE_PHONE_RE =
  /^(082|083|084|072|073|074|076|078|079|060|061|062)(0000000|1111111|1234567|9999999)$/;

const MIN_HUMAN_ELAPSED_MS = 6000;

export function classifyEmail(email) {
  const normalized = String(email ?? '').trim().toLowerCase();
  const atIdx = normalized.lastIndexOf('@');
  if (atIdx <= 0 || atIdx === normalized.length - 1) {
    return {
      domain: '',
      localPart: normalized,
      kind: 'disposable',
      reason: 'Invalid email address format',
    };
  }

  const localPart = normalized.slice(0, atIdx);
  const domain = normalized.slice(atIdx + 1);

  if (isDisposableDomain(domain)) {
    return {
      domain,
      localPart,
      kind: 'disposable',
      reason: `Disposable or relay email domain (${domain})`,
    };
  }

  if (APPLE_DOMAINS.has(domain) && APPLE_BURNER_PATTERNS.some((re) => re.test(localPart))) {
    return {
      domain,
      localPart,
      kind: 'burner',
      reason: `Apple Hide My Email / burner alias pattern (${domain})`,
    };
  }

  if (PERSONAL_DOMAINS.has(domain)) {
    return {
      domain,
      localPart,
      kind: 'personal',
      reason: `Personal / consumer email domain (${domain})`,
    };
  }

  return {
    domain,
    localPart,
    kind: 'business',
  };
}

export function evaluateLeadSubmission({
  email,
  phone,
  contact,
  company,
  project,
  location: _location,
  websiteHoneypot,
  formElapsedMs,
} = {}) {
  const reasons = [];
  let botTrapped = false;
  let flaggedSignal = false;

  // Layer 1: Bot traps (honeypot + unrealistic fill speed)
  if (String(websiteHoneypot ?? '').trim().length > 0) {
    botTrapped = true;
    reasons.push('Honeypot field filled');
  }

  if (formElapsedMs !== undefined && formElapsedMs !== null) {
    const elapsed = Number(formElapsedMs);
    if (!Number.isFinite(elapsed) || elapsed < MIN_HUMAN_ELAPSED_MS) {
      botTrapped = true;
      reasons.push('Form submitted unrealistically fast (< 6s)');
    }
  }

  // Layer 2: Email classification
  const emailInfo = classifyEmail(email);
  const emailKind = emailInfo.kind;

  if (emailKind === 'disposable' || emailKind === 'burner') {
    flaggedSignal = true;
    reasons.push(emailInfo.reason || `Blocked email type (${emailKind})`);
  }

  // Layer 3: Placeholder / spy / gibberish content checks
  const contactRaw = String(contact ?? '').trim();
  const contactNorm = normalizePhrase(contactRaw);
  if (contactNorm) {
    const contactLetters = contactNorm.replace(/[^a-z]/g, '');
    if (PLACEHOLDER_CONTACTS.has(contactNorm)) {
      flaggedSignal = true;
      reasons.push(`Placeholder contact name ("${contactRaw}")`);
    } else if (contactLetters.length < 2) {
      flaggedSignal = true;
      reasons.push(`Invalid contact name ("${contactRaw}")`);
    } else if (/(.)\1{3,}/.test(contactLetters)) {
      flaggedSignal = true;
      reasons.push(`Repeated-character gibberish in contact name ("${contactRaw}")`);
    }
  }

  const companyRaw = String(company ?? '').trim();
  const companyNorm = normalizePhrase(companyRaw);
  if (companyNorm) {
    const companyAlnum = companyNorm.replace(/[^a-z0-9]/g, '');
    const companyLetters = companyNorm.replace(/[^a-z]/g, '');
    if (PLACEHOLDER_COMPANIES.has(companyNorm)) {
      flaggedSignal = true;
      reasons.push(`Placeholder company name ("${companyRaw}")`);
    } else if (companyAlnum.length < 2 || companyLetters.length < 1) {
      flaggedSignal = true;
      reasons.push(`Invalid company name ("${companyRaw}")`);
    } else if (/(.)\1{3,}/.test(companyLetters)) {
      flaggedSignal = true;
      reasons.push(`Repeated-character gibberish in company name ("${companyRaw}")`);
    }
  }

  const projectRaw = String(project ?? '').trim();
  const projectNorm = normalizePhrase(projectRaw);
  if (projectNorm && PROBE_PROJECT_TITLES.has(projectNorm)) {
    flaggedSignal = true;
    reasons.push(`Pricing-probe or placeholder project title ("${projectRaw}")`);
  }

  const phoneRaw = String(phone ?? '').trim();
  if (phoneRaw) {
    const phoneIssue = detectFakePhone(phoneRaw);
    if (phoneIssue) {
      flaggedSignal = true;
      reasons.push(phoneIssue);
    }
  }

  if (botTrapped || flaggedSignal) {
    return {
      tier: 'flagged',
      reasons,
      emailKind,
      botTrapped,
    };
  }

  if (emailKind === 'personal') {
    reasons.push('Personal email domain — automated pricing withheld for manual engineer review');
    return {
      tier: 'manual_review',
      reasons,
      emailKind,
      botTrapped: false,
    };
  }

  return {
    tier: 'instant',
    reasons,
    emailKind,
    botTrapped: false,
  };
}

export async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value ?? ''));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

function isDisposableDomain(domain) {
  if (DISPOSABLE_DOMAINS.has(domain)) return true;
  const parts = domain.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    const parent = parts.slice(i).join('.');
    if (DISPOSABLE_DOMAINS.has(parent)) return true;
  }
  return false;
}

function normalizePhrase(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function detectFakePhone(phoneRaw) {
  const digits = phoneRaw.replace(/\D/g, '');
  if (digits.length < 9 || digits.length > 15) {
    return 'Phone number length out of valid range';
  }
  if (/^(\d)\1{6,}$/.test(digits)) {
    return 'Repeated-digit fake phone number';
  }
  if (
    digits.includes('012345678') ||
    digits.includes('123456789') ||
    digits.includes('987654321')
  ) {
    return 'Sequential fake phone number';
  }
  const localSa = digits.startsWith('27') && digits.length === 11 ? `0${digits.slice(2)}` : digits;
  if (SA_FAKE_PHONE_RE.test(localSa)) {
    return 'Placeholder South African phone number sequence';
  }
  return null;
}
