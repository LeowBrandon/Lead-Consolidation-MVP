import type { DuplicateConfidence } from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { isPublicEmailDomain, type NormalizedLeadInput } from './normalizer.ts';

export interface DuplicateCheckResult {
  confidence: DuplicateConfidence;
  matchedLeadId: string | null;
  reason: string | null;
  rule: string | null;
}

/**
 * Rule-based multi-field duplicate detection engine (PDF Section 6).
 * Uses indexed SQLite queries for O(log N) lookup performance:
 * 1. High-confidence: Email == existing email
 * 2. High-confidence (Additional match): Normalized Company + Normalized Phone
 * 3. Medium-confidence: Normalized Company + Contact Name
 * 4. Medium-confidence (Additional comparison): Normalized Company + Corporate Email Domain
 */
export function detectDuplicate(
  db: Database,
  input: NormalizedLeadInput,
  excludeLeadId?: string,
): DuplicateCheckResult {
  const excludeClause = excludeLeadId ? 'AND lead_id != ?' : '';
  const excludeParams = excludeLeadId ? [excludeLeadId] : [];

  // Rule 1: High-confidence — Exact normalized email match
  if (input.normalized_email) {
    const emailMatch = db.get<{ lead_id: string; email: string }>(
      `SELECT lead_id, email FROM leads
       WHERE normalized_email = ? AND normalized_email != ''
         AND status NOT IN ('Rejected', 'Validation Failed', 'Duplicate Review')
         AND duplicate_of_lead_id IS NULL
         ${excludeClause}
       ORDER BY created_at ASC, id ASC LIMIT 1`,
      input.normalized_email,
      ...excludeParams,
    );
    if (emailMatch) {
      return {
        confidence: 'High',
        matchedLeadId: emailMatch.lead_id,
        rule: 'Exact Email Match',
        reason: `Exact normalized email match ("${input.normalized_email}") with existing lead ${emailMatch.lead_id}.`,
      };
    }
  }

  // Rule 2: High-confidence (Additional match) — Normalized Company + Phone Number
  if (input.normalized_company && input.normalized_phone && input.normalized_phone.length >= 7) {
    const compPhoneMatch = db.get<{ lead_id: string; company: string; phone: string }>(
      `SELECT lead_id, company, phone FROM leads
       WHERE normalized_company = ? AND normalized_company != ''
         AND normalized_phone = ? AND normalized_phone != ''
         AND status NOT IN ('Rejected', 'Validation Failed', 'Duplicate Review')
         AND duplicate_of_lead_id IS NULL
         ${excludeClause}
       ORDER BY created_at ASC, id ASC LIMIT 1`,
      input.normalized_company,
      input.normalized_phone,
      ...excludeParams,
    );
    if (compPhoneMatch) {
      return {
        confidence: 'High',
        matchedLeadId: compPhoneMatch.lead_id,
        rule: 'Company + Phone Number',
        reason: `Normalized company ("${input.normalized_company}") and phone ("${input.phone}") match existing lead ${compPhoneMatch.lead_id} (${compPhoneMatch.company}).`,
      };
    }
  }

  // Rule 3: Medium-confidence — Normalized Company + Contact Name
  if (input.normalized_company && input.contact_name) {
    const compContactMatch = db.get<{ lead_id: string; company: string; contact_name: string }>(
      `SELECT lead_id, company, contact_name FROM leads
       WHERE normalized_company = ? AND normalized_company != ''
         AND LOWER(contact_name) = LOWER(?)
         AND status NOT IN ('Rejected', 'Validation Failed', 'Duplicate Review')
         AND duplicate_of_lead_id IS NULL
         ${excludeClause}
       ORDER BY created_at ASC, id ASC LIMIT 1`,
      input.normalized_company,
      input.contact_name,
      ...excludeParams,
    );
    if (compContactMatch) {
      return {
        confidence: 'Medium',
        matchedLeadId: compContactMatch.lead_id,
        rule: 'Company + Contact Name',
        reason: `Normalized company ("${input.normalized_company}") and contact "${input.contact_name}" match existing lead ${compContactMatch.lead_id} (${compContactMatch.company}).`,
      };
    }
  }

  // Rule 4: Medium-confidence (Additional comparison) — Normalized Company + Corporate Email Domain
  if (input.normalized_company && input.email_domain && !isPublicEmailDomain(input.email_domain)) {
    const compDomainMatch = db.get<{ lead_id: string; company: string; email_domain: string }>(
      `SELECT lead_id, company, email_domain FROM leads
       WHERE normalized_company = ? AND normalized_company != ''
         AND email_domain = ? AND email_domain != ''
         AND status NOT IN ('Rejected', 'Validation Failed', 'Duplicate Review')
         AND duplicate_of_lead_id IS NULL
         ${excludeClause}
       ORDER BY created_at ASC, id ASC LIMIT 1`,
      input.normalized_company,
      input.email_domain,
      ...excludeParams,
    );
    if (compDomainMatch) {
      return {
        confidence: 'Medium',
        matchedLeadId: compDomainMatch.lead_id,
        rule: 'Normalized Company + Email Domain',
        reason: `Normalized company "${input.company}" -> "${input.normalized_company}" matches "${compDomainMatch.company}" with corporate domain "@${input.email_domain}" (${compDomainMatch.lead_id}).`,
      };
    }
  }

  return {
    confidence: 'Low',
    matchedLeadId: null,
    rule: null,
    reason: null,
  };
}
