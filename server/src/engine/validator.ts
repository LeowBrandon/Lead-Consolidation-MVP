import {
  APPROVED_COUNTRIES,
  APPROVED_INDUSTRIES,
  APPROVED_LEAD_SOURCES,
  APPROVED_PRODUCTS,
  type ValidationIssue,
} from '../../../shared/types.ts';
import {
  isDisposableEmailDomain,
  isPublicEmailDomain,
  type NormalizedLeadInput,
} from './normalizer.ts';

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const PHONE_ALLOWED_CHARS = /^[+\d\s().-]+$/;

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  hasMissingMandatory: boolean;
  hasInvalidData: boolean;
}

/**
 * 4-layer Mandatory-Field Validation Engine (PDF Section 5):
 * 1. Completeness (Lead Name, Company, Contact Name, Email, Lead Source, Product / Service Interest)
 * 2. Format (Email RFC format, Phone format)
 * 3. Data Consistency (Approved Country/Region, Lead Source, Product Categories, Industry)
 * 4. Business Rules (Enterprise/Government mandatory details, public/disposable email checks, Critical priority checks)
 */
export function validateLead(input: NormalizedLeadInput): ValidationResult {
  const issues: ValidationIssue[] = [];

  // 1. Completeness — 6 Mandatory Fields from Proposal Section 5
  const mandatoryFields: Array<{ key: keyof NormalizedLeadInput; label: string }> = [
    { key: 'lead_name', label: 'Lead Name' },
    { key: 'company', label: 'Company / Organization' },
    { key: 'contact_name', label: 'Contact Name' },
    { key: 'email', label: 'Email' },
    { key: 'lead_source', label: 'Lead Source' },
    { key: 'product_interest', label: 'Product / Service Interest' },
  ];

  for (const field of mandatoryFields) {
    const val = String(input[field.key] ?? '').trim();
    if (!val) {
      issues.push({
        field: field.key,
        category: 'Completeness',
        message: `${field.label} is required and cannot be blank.`,
      });
    }
  }

  // 2. Format Rules
  if (input.email) {
    if (!EMAIL_REGEX.test(input.normalized_email)) {
      issues.push({
        field: 'email',
        category: 'Format',
        message: `Email "${input.email}" does not follow a valid email address format.`,
      });
    } else if (isDisposableEmailDomain(input.email_domain)) {
      issues.push({
        field: 'email',
        category: 'Business Rule',
        message: `Disposable email domain "@${input.email_domain}" is not permitted.`,
      });
    }
  }

  if (input.phone) {
    if (!PHONE_ALLOWED_CHARS.test(input.phone) || input.normalized_phone.length < 7 || input.normalized_phone.length > 15) {
      issues.push({
        field: 'phone',
        category: 'Format',
        message: `Phone "${input.phone}" must contain 7 to 15 digits using valid phone formatting.`,
      });
    }
  }

  // 3. Data Consistency (Controlled Vocabularies)
  if (input.country_region && !(APPROVED_COUNTRIES as readonly string[]).includes(input.country_region)) {
    issues.push({
      field: 'country_region',
      category: 'Data Consistency',
      message: `Country / Region "${input.country_region}" is not in the approved selection list (${APPROVED_COUNTRIES.join(', ')}).`,
    });
  }

  if (input.lead_source && !(APPROVED_LEAD_SOURCES as readonly string[]).includes(input.lead_source)) {
    issues.push({
      field: 'lead_source',
      category: 'Data Consistency',
      message: `Lead Source "${input.lead_source}" is not a controlled value.`,
    });
  }

  if (input.product_interest && !(APPROVED_PRODUCTS as readonly string[]).includes(input.product_interest)) {
    issues.push({
      field: 'product_interest',
      category: 'Data Consistency',
      message: `Product / Service Interest "${input.product_interest}" is not a standardized product category.`,
    });
  }

  if (input.industry && !(APPROVED_INDUSTRIES as readonly string[]).includes(input.industry)) {
    issues.push({
      field: 'industry',
      category: 'Data Consistency',
      message: `Industry "${input.industry}" is not in the approved industry directory.`,
    });
  }

  // 4. Business Rules
  if ((input.lead_type === 'Enterprise' || input.lead_type === 'Government') && !input.country_region) {
    issues.push({
      field: 'country_region',
      category: 'Business Rule',
      message: `${input.lead_type} leads require Country / Region for regional routing compliance.`,
    });
  }

  if (input.lead_type === 'Government' && input.email_domain && isPublicEmailDomain(input.email_domain)) {
    issues.push({
      field: 'email',
      category: 'Business Rule',
      message: `Government leads must use an official organizational email domain instead of "@${input.email_domain}".`,
    });
  }

  if (input.priority === 'Critical' && !input.phone) {
    issues.push({
      field: 'phone',
      category: 'Business Rule',
      message: 'Critical priority leads require a direct Phone number for immediate escalation.',
    });
  }

  const hasMissingMandatory = issues.some((i) => i.category === 'Completeness');
  const hasInvalidData = issues.some((i) => i.category !== 'Completeness');

  return {
    valid: issues.length === 0,
    issues,
    hasMissingMandatory,
    hasInvalidData,
  };
}
