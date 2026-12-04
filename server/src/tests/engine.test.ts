import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCompany, normalizeEmail, normalizeLeadInput, normalizePhone } from '../engine/normalizer.ts';
import { validateLead } from '../engine/validator.ts';
import { addBusinessHours, businessHoursBetween, computeAgeing, computeLiveSla, DEFAULT_CONFIG } from '../engine/sla.ts';
import { parseInboundEmail } from '../engine/emailParser.ts';

describe('Data Normalization Engine', () => {
  it('normalizes corporate legal suffixes identically (PDF Page 6: ABC Sdn Bhd === ABC SDN. BHD.)', () => {
    assert.equal(normalizeCompany('ABC Sdn Bhd'), 'abc');
    assert.equal(normalizeCompany('ABC SDN. BHD.'), 'abc');
    assert.equal(normalizeCompany('  Straits Maritime Logistics Pte. Ltd. '), 'straits maritime logistics');
    assert.equal(normalizeCompany('Meridian Financial Holdings Berhad'), 'meridian financial holdings');
  });

  it('normalizes emails, domains, phones, and controlled vocabulary synonyms', () => {
    const email = normalizeEmail('  Jason.Teoh@ABCCorp.com.MY ');
    assert.equal(email.normalizedEmail, 'jason.teoh@abccorp.com.my');
    assert.equal(email.emailDomain, 'abccorp.com.my');

    const phone = normalizePhone('+60 12-388 4920');
    assert.equal(phone.digits, '60123884920');

    const norm = normalizeLeadInput({
      lead_name: '  Azure Migration  ',
      company: 'ABC SDN. BHD.',
      contact_name: '  Jason   Teoh ',
      email: 'JASON@abccorp.com.my',
      country_region: 'my',
      product_interest: 'azure',
      lead_source: 'web form',
    });
    assert.equal(norm.country_region, 'Malaysia');
    assert.equal(norm.product_interest, 'Cloud');
    assert.equal(norm.lead_source, 'Web Form');
    assert.equal(norm.contact_name, 'Jason Teoh');
  });
});

describe('Mandatory-Field Validation Engine (PDF Section 5)', () => {
  it('passes a fully compliant enterprise lead', () => {
    const norm = normalizeLeadInput({
      lead_name: 'Cloud Core Modernization',
      company: 'Apex Holdings Sdn Bhd',
      contact_name: 'Mei Ling',
      email: 'meiling@apexholdings.com.my',
      phone: '+60 12-555 8899',
      country_region: 'Malaysia',
      industry: 'Manufacturing',
      product_interest: 'Cloud',
      lead_type: 'Enterprise',
      priority: 'High',
      lead_source: 'Web Form',
    });
    const res = validateLead(norm);
    assert.equal(res.valid, true);
    assert.equal(res.issues.length, 0);
  });

  it('flags missing mandatory fields with Completeness diagnostics', () => {
    const norm = normalizeLeadInput({
      lead_name: '',
      company: 'Test Corp',
      contact_name: '',
      email: 'valid@testcorp.com',
      lead_source: 'Web Form',
      product_interest: '',
      country_region: 'Malaysia',
    });
    const res = validateLead(norm);
    assert.equal(res.valid, false);
    assert.equal(res.hasMissingMandatory, true);
    const missingFields = res.issues.filter((i) => i.category === 'Completeness').map((i) => i.field);
    assert.deepEqual(missingFields.sort(), ['contact_name', 'lead_name', 'product_interest']);
  });

  it('flags invalid email format, short phone, controlled vocabulary violations, and business rules', () => {
    const norm = normalizeLeadInput({
      lead_name: 'Gov Portal Upgrade',
      company: 'Agency X',
      contact_name: 'Roslan',
      email: 'roslan@gmail.com',
      phone: '123',
      country_region: 'Mars',
      product_interest: 'UnknownProduct',
      lead_type: 'Government',
      priority: 'Critical',
      lead_source: 'Web Form',
    });
    const res = validateLead(norm);
    assert.equal(res.valid, false);
    assert.ok(res.issues.some((i) => i.category === 'Format' && i.field === 'phone'));
    assert.ok(res.issues.some((i) => i.category === 'Data Consistency' && i.field === 'country_region'));
    assert.ok(res.issues.some((i) => i.category === 'Data Consistency' && i.field === 'product_interest'));
    assert.ok(res.issues.some((i) => i.category === 'Business Rule' && i.field === 'email'));
  });
});

describe('Business-Hours SLA & Ageing Calculator (PDF Section 10)', () => {
  it('computes Monday 09:00 + 8 business hours = Monday 17:00 exact match (PDF Page 10 Example)', () => {
    // 2026-12-07 is a Monday
    const monday9am = new Date('2026-12-07T09:00:00.000Z');
    const due = addBusinessHours(monday9am, 8, 9, 17);
    assert.equal(due.toISOString(), '2026-12-07T17:00:00.000Z');
  });

  it('rolls SLA cleanly over evenings and weekends', () => {
    // Friday 2026-12-11 14:00 + 8 business hours -> 3h Friday (to 17:00) + 5h Monday (09:00 -> 14:00)
    const friday2pm = new Date('2026-12-11T14:00:00.000Z');
    const due = addBusinessHours(friday2pm, 8, 9, 17);
    assert.equal(due.toISOString(), '2026-12-14T14:00:00.000Z');

    // Verify signed remaining business hours
    const monday10am = new Date('2026-12-14T10:00:00.000Z');
    assert.equal(businessHoursBetween(monday10am, due, 9, 17), 4);
    const monday16pm = new Date('2026-12-14T16:00:00.000Z');
    assert.equal(businessHoursBetween(monday16pm, due, 9, 17), -2);
  });

  it('categorizes ageing into all 4 PDF buckets (< 1 day, 1–2 days, 3–5 days, > 5 days)', () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    assert.equal(computeAgeing('2026-12-10T04:00:00.000Z', now).ageing_category, '< 1 day');
    assert.equal(computeAgeing('2026-12-09T00:00:00.000Z', now).ageing_category, '1–2 days');
    assert.equal(computeAgeing('2026-12-06T12:00:00.000Z', now).ageing_category, '3–5 days');
    assert.equal(computeAgeing('2026-12-03T00:00:00.000Z', now).ageing_category, '> 5 days');
  });
});

describe('Channel 2 Inbound Email Parser (PDF Section 3)', () => {
  it('extracts structured and natural email inquiry fields cleanly', () => {
    const parsed = parseInboundEmail({
      from: 'Sarah Lim <sarah.lim@pacificfin.com.sg>',
      subject: 'Urgent: Security Zero-Trust RFP',
      body: `Hi Team,
Company: Pacific Finance Pte Ltd
Contact Name: Sarah Lim
Phone: +65 9223 1188
Region: Singapore
Product: Security
Industry: Financial Services
Notes: Looking to implement SIEM and zero-trust posture across Singapore HQ.`,
    });

    assert.equal(parsed.company, 'Pacific Finance Pte Ltd');
    assert.equal(parsed.contact_name, 'Sarah Lim');
    assert.equal(parsed.email, 'sarah.lim@pacificfin.com.sg');
    assert.equal(parsed.phone, '+65 9223 1188');
    assert.equal(parsed.country_region, 'Singapore');
    assert.equal(parsed.product_interest, 'Security');
    assert.equal(parsed.priority, 'High');
    assert.equal(parsed.intake_channel, 'Email');
  });
});

it('uses exact deadline timestamps for SLA outcomes and counts full UTC business weeks', () => {
  const lead = {
    status: 'Assigned' as const,
    created_at: '2026-12-04T09:00:00Z',
    sla_due_at: '2026-12-04T17:00:00Z',
    completion_at: null,
  };
  assert.equal(computeLiveSla(lead, DEFAULT_CONFIG, new Date('2026-12-04T16:59:59.999Z')).sla_status, 'Approaching SLA');
  assert.equal(computeLiveSla(lead, DEFAULT_CONFIG, new Date('2026-12-04T17:00:00.001Z')).sla_status, 'Breached');
  assert.equal(computeLiveSla({
    ...lead, status: 'Closed', completion_at: '2026-12-06T12:00:00Z',
  }, DEFAULT_CONFIG).sla_status, 'Breached');
  assert.equal(computeLiveSla({
    ...lead, status: 'Qualified', first_response_at: lead.sla_due_at,
  }, DEFAULT_CONFIG).sla_status, 'Met');
  assert.equal(businessHoursBetween('2024-01-01T00:00:00Z', '2025-01-01T00:00:00Z'), 262 * 8);
});
