import {
  APPROVED_COUNTRIES,
  APPROVED_INDUSTRIES,
  APPROVED_LEAD_SOURCES,
  APPROVED_PRODUCTS,
  LEAD_TYPES,
  PRIORITY_LEVELS,
} from '../../../shared/types.ts';

export const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'yahoo.com',
  'yahoo.com.my',
  'yahoo.com.sg',
  'hotmail.com',
  'outlook.com',
  'live.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'protonmail.com',
  'proton.me',
  'mail.com',
  'zoho.com',
]);

export const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'tempmail.com',
  'guerrillamail.com',
  '10minutemail.com',
  'yopmail.com',
  'throwaway.email',
]);

const LEGAL_SUFFIX_REGEX =
  /\b(sdn\.?\s*bhd\.?|sendirian\s+berhad|berhad|bhd\.?|pte\.?\s*ltd\.?|pvt\.?\s*ltd\.?|private\s+limited|limited|ltd\.?|llc|llp|inc\.?|incorporated|corp\.?|corporation|company|co\.?|plc|gmbh|tbk\.?|s\.a\.?)\b/gi;

const COUNTRY_SYNONYMS: Record<string, string> = {
  my: 'Malaysia',
  malaysia: 'Malaysia',
  sg: 'Singapore',
  singapore: 'Singapore',
  id: 'Indonesia',
  indonesia: 'Indonesia',
  th: 'Thailand',
  thailand: 'Thailand',
  vn: 'Vietnam',
  vietnam: 'Vietnam',
  ph: 'Philippines',
  philippines: 'Philippines',
  apac: 'APAC Regional',
  'apac regional': 'APAC Regional',
  regional: 'APAC Regional',
};

const PRODUCT_SYNONYMS: Record<string, string> = {
  cloud: 'Cloud',
  'cloud migration': 'Cloud',
  'cloud infrastructure': 'Cloud',
  azure: 'Cloud',
  security: 'Security',
  cybersecurity: 'Security',
  'cyber security': 'Security',
  soc: 'Security',
  data: 'Data',
  'data platform': 'Data',
  'data warehouse': 'Data',
  bi: 'Data',
  ai: 'AI & Analytics',
  analytics: 'AI & Analytics',
  'ai & analytics': 'AI & Analytics',
  erp: 'ERP / Enterprise Suite',
  'erp / enterprise suite': 'ERP / Enterprise Suite',
  'enterprise suite': 'ERP / Enterprise Suite',
  managed: 'Managed Services',
  'managed services': 'Managed Services',
};

/**
 * Normalizes a company name for deterministic duplicate comparison.
 * Example: "ABC Sdn Bhd" and "ABC SDN. BHD." both normalize to "abc".
 */
export function normalizeCompany(raw: string | null | undefined): string {
  if (!raw) return '';
  let cleaned = raw
    .toLowerCase()
    .replace(/[.,&()'"/\\-]+/g, ' ')
    .replace(LEGAL_SUFFIX_REGEX, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Run second pass in case chained suffixes existed (e.g., "Co. Ltd.")
  cleaned = cleaned.replace(LEGAL_SUFFIX_REGEX, ' ').replace(/\s+/g, ' ').trim();
  return cleaned;
}

export function normalizeEmail(raw: string | null | undefined): {
  email: string;
  normalizedEmail: string;
  emailDomain: string;
} {
  const trimmed = (raw ?? '').trim();
  const normalizedEmail = trimmed.toLowerCase();
  const atIdx = normalizedEmail.lastIndexOf('@');
  const emailDomain = atIdx > 0 ? normalizedEmail.slice(atIdx + 1) : '';
  return { email: trimmed, normalizedEmail, emailDomain };
}

export function isPublicEmailDomain(domain: string): boolean {
  return PUBLIC_EMAIL_DOMAINS.has(domain.toLowerCase());
}

export function isDisposableEmailDomain(domain: string): boolean {
  return DISPOSABLE_EMAIL_DOMAINS.has(domain.toLowerCase());
}

export function normalizePhone(raw: string | null | undefined): {
  formatted: string;
  digits: string;
} {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { formatted: '', digits: '' };
  const digits = trimmed.replace(/\D/g, '');
  return { formatted: trimmed.replace(/\s+/g, ' '), digits };
}

export function normalizeContactName(raw: string | null | undefined): string {
  return (raw ?? '')
    .trim()
    .replace(/\s+/g, ' ');
}

function matchVocabulary(value: string | null | undefined, allowed: readonly string[], synonyms?: Record<string, string>): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  if (synonyms && synonyms[lower]) {
    return synonyms[lower];
  }
  const exact = allowed.find((item) => item.toLowerCase() === lower);
  return exact ?? trimmed;
}

export interface RawLeadInput {
  lead_name?: string;
  company?: string;
  contact_name?: string;
  email?: string;
  phone?: string;
  country_region?: string;
  industry?: string;
  product_interest?: string;
  lead_type?: string;
  priority?: string;
  lead_source?: string;
  intake_channel?: string;
  lead_description?: string;
}

export interface NormalizedLeadInput {
  lead_name: string;
  company: string;
  normalized_company: string;
  contact_name: string;
  email: string;
  normalized_email: string;
  email_domain: string;
  phone: string;
  normalized_phone: string;
  country_region: string;
  industry: string;
  product_interest: string;
  lead_type: 'Enterprise' | 'SME' | 'Government';
  priority: 'Critical' | 'High' | 'Normal' | 'Low';
  lead_source: string;
  intake_channel: 'Web Form' | 'Email' | 'API / CRM';
  lead_description: string;
}

export function normalizeLeadInput(raw: RawLeadInput, defaultChannel: 'Web Form' | 'Email' | 'API / CRM' = 'Web Form'): NormalizedLeadInput {
  const company = (raw.company ?? '').trim().replace(/\s+/g, ' ');
  const { email, normalizedEmail, emailDomain } = normalizeEmail(raw.email);
  const { formatted: phone, digits: normalizedPhone } = normalizePhone(raw.phone);

  const matchedLeadType = matchVocabulary(raw.lead_type || 'Enterprise', LEAD_TYPES);
  const leadType = (LEAD_TYPES as readonly string[]).includes(matchedLeadType)
    ? (matchedLeadType as 'Enterprise' | 'SME' | 'Government')
    : 'Enterprise';

  const matchedPriority = matchVocabulary(raw.priority || 'Normal', PRIORITY_LEVELS);
  const priority = (PRIORITY_LEVELS as readonly string[]).includes(matchedPriority)
    ? (matchedPriority as 'Critical' | 'High' | 'Normal' | 'Low')
    : 'Normal';

  const channelCandidate = (raw.intake_channel ?? defaultChannel).trim();
  const intake_channel: 'Web Form' | 'Email' | 'API / CRM' =
    channelCandidate === 'Email' || channelCandidate === 'API / CRM' || channelCandidate === 'Web Form'
      ? channelCandidate
      : defaultChannel;

  return {
    lead_name: (raw.lead_name ?? '').trim().replace(/\s+/g, ' '),
    company,
    normalized_company: normalizeCompany(company),
    contact_name: normalizeContactName(raw.contact_name),
    email,
    normalized_email: normalizedEmail,
    email_domain: emailDomain,
    phone,
    normalized_phone: normalizedPhone,
    country_region: matchVocabulary(raw.country_region, APPROVED_COUNTRIES, COUNTRY_SYNONYMS),
    industry: matchVocabulary(raw.industry, APPROVED_INDUSTRIES),
    product_interest: matchVocabulary(raw.product_interest, APPROVED_PRODUCTS, PRODUCT_SYNONYMS),
    lead_type: leadType,
    priority,
    lead_source: matchVocabulary(raw.lead_source, APPROVED_LEAD_SOURCES),
    intake_channel,
    lead_description: (raw.lead_description ?? '').trim(),
  };
}
