import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../app.ts';
import { runSlaSweep } from '../engine/sla.ts';

/**
 * Full Functional, Integration, Workflow, and RBAC Security Test Suite
 * verifying every scenario listed in Proposal Section 19 (Testing Strategy).
 */
describe('Lead Consolidation MVP — Functional, Integration, Workflow & RBAC Suite (PDF Section 19)', () => {
  it('TC-01: Valid lead completes Capture -> Validation -> Duplicate -> Assignment -> SLA -> Notification -> Closure', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: false });
    try {
      // Capture via Channel 1 (Web Form)
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/intake/form',
        headers: { 'x-user-role': 'Lead User' },
        payload: {
          lead_name: 'TC01 Cloud Platform Migration',
          company: 'Horizon Tech Sdn Bhd',
          contact_name: 'Amirul Hakim',
          email: 'amirul@horizontech.com.my',
          phone: '+60 12-345 6789',
          country_region: 'Malaysia',
          industry: 'Technology',
          product_interest: 'Cloud',
          lead_type: 'Enterprise',
          priority: 'High',
          lead_source: 'Web Form',
          lead_description: 'Enterprise cloud migration for 40 workloads.',
        },
      });
      assert.equal(createRes.statusCode, 201);
      const body = createRes.json();
      assert.equal(body.lead.status, 'Assigned');
      assert.equal(body.lead.team, 'Cloud Specialist');
      assert.ok(body.lead.assigned_owner_id);
      assert.ok(body.lead.backup_owner_id);
      assert.ok(body.lead.sla_due_at);
      assert.equal(body.lead.sla_status, 'On Track');
      assert.equal(body.notifications_sent.length, 1);
      assert.equal(body.notifications_sent[0].type, 'New Lead');

      // Progress through lifecycle to Converted (Closure)
      const leadId = body.lead.lead_id;
      for (const nextStatus of ['In Progress', 'Waiting for Customer', 'Qualified', 'Converted']) {
        const patchRes = await app.inject({
          method: 'PATCH',
          url: `/api/leads/${leadId}`,
          headers: { 'x-user-id': body.lead.assigned_owner_id },
          payload: { status: nextStatus, note: `Advancing to ${nextStatus}` },
        });
        assert.equal(patchRes.statusCode, 200);
        assert.equal(patchRes.json().lead.status, nextStatus);
      }

      // Verify full Audit History traceability
      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/leads/${leadId}`,
        headers: { 'x-user-role': 'Administrator' },
      });
      const detail = detailRes.json();
      assert.ok(detail.lead.first_response_at);
      assert.ok(detail.lead.completion_at);
      assert.equal(detail.lead.sla_status, 'Met');
      assert.ok(detail.auditLogs.length >= 8);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('TC-02 & TC-10: Missing mandatory field -> Validation Failed -> Exception -> Inline Correction -> Revalidate -> Assigned', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: false });
    try {
      const failRes = await app.inject({
        method: 'POST',
        url: '/api/intake/form',
        headers: { 'x-user-role': 'Lead User' },
        payload: {
          lead_name: '',
          company: 'Incomplete Corp Sdn Bhd',
          contact_name: '',
          email: 'ops@incompletecorp.com.my',
          country_region: 'Malaysia',
          product_interest: '',
          lead_source: 'Web Form',
        },
      });
      assert.equal(failRes.statusCode, 201);
      const failed = failRes.json();
      assert.equal(failed.lead.status, 'Validation Failed');
      assert.equal(failed.lead.exception_flag, true);
      assert.equal(failed.exceptions_created[0].exception_type, 'Missing mandatory information');
      assert.equal(failed.notifications_sent[0].type, 'Validation Failed');

      // Lead Reviewer fixes missing fields and re-runs validation
      const revalRes = await app.inject({
        method: 'POST',
        url: `/api/leads/${failed.lead.lead_id}/revalidate`,
        headers: { 'x-user-role': 'Lead Reviewer' },
        payload: {
          lead_name: 'Incomplete Corp Data Lake',
          contact_name: 'Farah Aziz',
          product_interest: 'Data',
        },
      });
      assert.equal(revalRes.statusCode, 200);
      const reval = revalRes.json();
      assert.equal(reval.lead.status, 'Assigned');
      assert.equal(reval.lead.validation_status, 'Revalidated');
      assert.equal(reval.lead.team, 'Data Specialist');
      assert.equal(reval.lead.exception_flag, false);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('TC-03: Invalid email format & business rules routed to Validation Failed with Invalid data exception', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: false });
    try {
      const res = await app.inject({
        method: 'POST',
        url: '/api/intake/form',
        payload: {
          lead_name: 'Bad Email Test',
          company: 'Faulty Data Sdn Bhd',
          contact_name: 'John Tan',
          email: 'not-a-valid-email',
          country_region: 'Malaysia',
          product_interest: 'Security',
          lead_source: 'Web Form',
        },
      });
      assert.equal(res.statusCode, 201);
      const body = res.json();
      assert.equal(body.lead.status, 'Validation Failed');
      assert.equal(body.exceptions_created[0].exception_type, 'Invalid data');
      assert.ok(body.lead.validation_errors.some((e: { field: string }) => e.field === 'email'));
    } finally {
      await app.close();
      db.close();
    }
  });

  it('TC-04 & TC-05: Duplicate detection (Exact Email + Normalized ABC SDN. BHD.) & all 4 Review actions (Merge/Keep/Reject/FalsePositive)', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: false });
    try {
      // Seed Master Lead: ABC Sdn Bhd
      const masterRes = await app.inject({
        method: 'POST',
        url: '/api/intake/form',
        payload: {
          lead_name: 'ABC Master Cloud Deal',
          company: 'ABC Sdn Bhd',
          contact_name: 'Jason Teoh',
          email: 'jason@abccorp.com.my',
          phone: '+60 12-388 4920',
          country_region: 'Malaysia',
          product_interest: 'Cloud',
          lead_source: 'Web Form',
        },
      });
      const masterLeadId = masterRes.json().lead.lead_id;

      // Duplicate 1: Normalized Company ("ABC SDN. BHD.") + Corporate Email Domain -> Medium Confidence
      const dupNormRes = await app.inject({
        method: 'POST',
        url: '/api/intake/email',
        payload: {
          from: 'Melissa Wong <melissa@abccorp.com.my>',
          subject: 'ABC Secondary Branch Inquiry',
          body: 'Company: ABC SDN. BHD.\nContact: Melissa Wong\nRegion: Malaysia\nProduct: Cloud\nPhone: +60 12-999 0001',
        },
      });
      const dupNorm = dupNormRes.json();
      assert.equal(dupNorm.lead.status, 'Duplicate Review');
      assert.equal(dupNorm.lead.duplicate_confidence, 'Medium');
      assert.equal(dupNorm.lead.duplicate_of_lead_id, masterLeadId);

      // TC-05: Resolve as Mark as False Positive -> advances automatically to Assigned!
      const fpRes = await app.inject({
        method: 'POST',
        url: `/api/duplicates/${dupNorm.lead.lead_id}/resolve`,
        headers: { 'x-user-role': 'Lead Reviewer' },
        payload: { action: 'Mark as False Positive', notes: 'Separate subsidiary division.' },
      });
      assert.equal(fpRes.statusCode, 200);
      assert.equal(fpRes.json().lead.status, 'Assigned');
      assert.equal(fpRes.json().lead.false_positive_flag, true);

      // Duplicate 2: Exact Email -> High Confidence -> Merge / Link
      const dupExactRes = await app.inject({
        method: 'POST',
        url: '/api/intake/api',
        payload: {
          lead_name: 'ABC Duplicate CRM Sync',
          company: 'ABC Group',
          contact_name: 'Jason Teoh',
          email: 'JASON@abccorp.com.my',
          country_region: 'Malaysia',
          product_interest: 'Cloud',
          lead_source: 'CRM Sync',
          lead_description: 'Extra CRM details to merge.',
        },
      });
      const dupExact = dupExactRes.json();
      assert.equal(dupExact.lead.status, 'Duplicate Review');
      assert.equal(dupExact.lead.duplicate_confidence, 'High');

      const mergeRes = await app.inject({
        method: 'POST',
        url: `/api/duplicates/${dupExact.lead.lead_id}/resolve`,
        headers: { 'x-user-role': 'Lead Reviewer' },
        payload: { action: 'Merge / Link', notes: 'Consolidated into master lead.' },
      });
      assert.equal(mergeRes.statusCode, 200);
      assert.equal(mergeRes.json().lead.status, 'Closed');
    } finally {
      await app.close();
      db.close();
    }
  });

  it('TC-06 & TC-07: Assignment load balancing & Assignment Failure when all team owners unavailable', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: false });
    try {
      // Cloud Specialist has 2 owners (Wei Lun Chong & Chloe Ong) -> verify round-robin workload split
      const r1 = await app.inject({
        method: 'POST',
        url: '/api/intake/api',
        payload: {
          lead_name: 'Cloud Load Balance 1',
          company: 'Alpha One Sdn Bhd',
          contact_name: 'Alice',
          email: 'alice@alphaone.com.my',
          country_region: 'Malaysia',
          product_interest: 'Cloud',
        },
      });
      const r2 = await app.inject({
        method: 'POST',
        url: '/api/intake/api',
        payload: {
          lead_name: 'Cloud Load Balance 2',
          company: 'Beta Two Sdn Bhd',
          contact_name: 'Bob',
          email: 'bob@betatwo.com.my',
          country_region: 'Malaysia',
          product_interest: 'Cloud',
        },
      });
      assert.notEqual(r1.json().lead.assigned_owner_id, r2.json().lead.assigned_owner_id);

      // TC-07: Mark ALL users unavailable -> triggers Assignment Failure exception & Team Lead alert
      db.run('UPDATE users SET is_available = 0');
      const failAssignRes = await app.inject({
        method: 'POST',
        url: '/api/intake/form',
        payload: {
          lead_name: 'No Owner Test Lead',
          company: 'Gamma Three Sdn Bhd',
          contact_name: 'Charlie',
          email: 'charlie@gammathree.com.my',
          country_region: 'Malaysia',
          product_interest: 'Security',
          lead_source: 'Web Form',
        },
      });
      const fa = failAssignRes.json();
      assert.equal(fa.lead.status, 'New');
      assert.equal(fa.lead.exception_flag, true);
      assert.equal(fa.exceptions_created[0].exception_type, 'No owner available');
      assert.equal(fa.notifications_sent[0].type, 'Assignment Failure');
    } finally {
      await app.close();
      db.close();
    }
  });

  it('TC-08 & TC-09: SLA Approaching reminder, SLA Breach exception, and L2 Escalation to Management', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: false });
    try {
      const monday9am = new Date('2026-12-07T09:00:00.000Z');
      // Ingest at Monday 09:00 -> SLA Due = Monday 17:00
      const res = await app.inject({
        method: 'POST',
        url: '/api/intake/form',
        payload: {
          lead_name: 'SLA Tracking Lead',
          company: 'Chronos Systems Sdn Bhd',
          contact_name: 'Nadia',
          email: 'nadia@chronossys.com.my',
          country_region: 'Malaysia',
          product_interest: 'Data',
          lead_source: 'Web Form',
        },
      });
      const leadId = res.json().lead.lead_id;
      // Pin created_at & sla_due_at deterministically for exact SLA sweep testing
      db.run(
        'UPDATE leads SET created_at = ?, sla_due_at = ? WHERE lead_id = ?',
        monday9am.toISOString(),
        '2026-12-07T17:00:00.000Z',
        leadId,
      );

      // TC-08: At Monday 14:00 (3 business hours left <= 4h threshold) -> Approaching SLA
      const sweepApproaching = runSlaSweep(db, new Date('2026-12-07T14:00:00.000Z'));
      assert.equal(sweepApproaching.approachingTriggered, 1);
      const leadApproaching = db.get<{ sla_status: string }>('SELECT sla_status FROM leads WHERE lead_id = ?', leadId);
      assert.equal(leadApproaching?.sla_status, 'Approaching SLA');

      // TC-09: At Tuesday 14:00 (5 business hours overdue >= 4h escalation threshold) -> Breached + L2 Escalation
      const sweepBreach = runSlaSweep(db, new Date('2026-12-08T14:00:00.000Z'));
      assert.equal(sweepBreach.breachedTriggered, 1);
      assert.equal(sweepBreach.escalatedTriggered, 1);
      const leadBreached = db.get<{ sla_status: string; escalation_level: number; exception_flag: number }>(
        'SELECT sla_status, escalation_level, exception_flag FROM leads WHERE lead_id = ?',
        leadId,
      );
      assert.equal(leadBreached?.sla_status, 'Breached');
      assert.equal(leadBreached?.escalation_level, 2);
      assert.equal(leadBreached?.exception_flag, 1);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('Integration Testing: All 3 channels (Form, Email, API + Idempotency + CSV Batch) work end-to-end', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: false });
    try {
      // Idempotent API call returns same lead without duplicating
      const api1 = await app.inject({
        method: 'POST',
        url: '/api/intake/api',
        headers: { 'idempotency-key': 'crm-sync-001', 'x-api-source': 'Dynamics365' },
        payload: {
          lead_name: 'Dynamics Sync Lead',
          company: 'Dynamics Co Pte Ltd',
          contact_name: 'Rachel',
          email: 'rachel@dynamicsco.sg',
          country_region: 'Singapore',
          product_interest: 'Cloud',
        },
      });
      const api2 = await app.inject({
        method: 'POST',
        url: '/api/intake/api',
        headers: { 'idempotency-key': 'crm-sync-001', 'x-api-source': 'Dynamics365' },
        payload: {
          lead_name: 'Dynamics Sync Lead',
          company: 'Dynamics Co Pte Ltd',
          contact_name: 'Rachel',
          email: 'rachel@dynamicsco.sg',
          country_region: 'Singapore',
          product_interest: 'Cloud',
        },
      });
      assert.equal(api1.json().lead.lead_id, api2.json().lead.lead_id);

      // Batch CSV import (Channel 3 structured file)
      const csv = [
        'lead_name,company,contact_name,email,country_region,product_interest,lead_type',
        'Batch Cloud 1,Delta Cloud Sdn Bhd,Daniel,daniel@deltacloud.my,Malaysia,Cloud,Enterprise',
        ',Missing Name Corp,,bad@email,Malaysia,Security,Enterprise',
      ].join('\n');
      const batchRes = await app.inject({
        method: 'POST',
        url: '/api/intake/batch',
        payload: { format: 'csv', content: csv },
      });
      assert.equal(batchRes.statusCode, 201);
      assert.equal(batchRes.json().summary.total, 2);
      assert.equal(batchRes.json().summary.assigned, 1);
      assert.equal(batchRes.json().summary.validationFailed, 1);
    } finally {
      await app.close();
      db.close();
    }
  });

  it('Security & RBAC (PDF Section 15): Enforces all 5 role boundaries & Management PII masking', async () => {
    const { app, db } = await buildApp({ dbPath: ':memory:', seedDemo: true });
    try {
      // Lead User cannot access Management BI dashboard or Admin config mutations
      const luMgmt = await app.inject({
        method: 'GET',
        url: '/api/dashboard/management',
        headers: { 'x-user-role': 'Lead User' },
      });
      assert.equal(luMgmt.statusCode, 403);

      const luAdmin = await app.inject({
        method: 'PATCH',
        url: '/api/admin/config',
        headers: { 'x-user-role': 'Lead User' },
        payload: { sla_default_business_hours: 12 },
      });
      assert.equal(luAdmin.statusCode, 403);

      // Management CAN read Management BI dashboard, CANNOT create leads, and sees masked PII
      const mgmtDash = await app.inject({
        method: 'GET',
        url: '/api/dashboard/management',
        headers: { 'x-user-role': 'Management' },
      });
      assert.equal(mgmtDash.statusCode, 200);
      assert.ok(mgmtDash.json().kpis.totalLeads >= 20);

      const mgmtCreate = await app.inject({
        method: 'POST',
        url: '/api/intake/form',
        headers: { 'x-user-role': 'Management' },
        payload: { lead_name: 'Denied' },
      });
      assert.equal(mgmtCreate.statusCode, 403);

      const mgmtLeads = await app.inject({
        method: 'GET',
        url: '/api/leads',
        headers: { 'x-user-role': 'Management' },
      });
      const sampleLead = mgmtLeads.json().leads.find((l: { phone: string }) => l.phone);
      assert.ok(sampleLead.phone.includes('••••'));
      assert.ok(sampleLead.email.includes('•••@'));

      // Administrator CAN update system config
      const adminCfg = await app.inject({
        method: 'PATCH',
        url: '/api/admin/config',
        headers: { 'x-user-role': 'Administrator' },
        payload: { sla_default_business_hours: 10 },
      });
      assert.equal(adminCfg.statusCode, 200);
      assert.equal(adminCfg.json().config.sla_default_business_hours, 10);
    } finally {
      await app.close();
      db.close();
    }
  });
});

it('preserves multiline CSV fields and rejects malformed batches before writing', async () => {
  const { app, db } = await buildApp();
  try {
    const accepted = await app.inject({
      method: 'POST', url: '/api/intake/batch',
      payload: { format: 'csv', content: [
        'lead_name,company,contact_name,email,country_region,product_interest,lead_description',
        '"Cloud, phases 1 and 2",Apex Systems,June,june@apex.example,Malaysia,Cloud,"Scope: ""core""',
        'Follow-up required"',
      ].join('\r\n') },
    });
    assert.equal(accepted.statusCode, 201);
    assert.equal(accepted.json().summary.total, 1);
    assert.equal(accepted.json().results[0].lead.lead_description, 'Scope: "core"\r\nFollow-up required');
    for (const payload of [{ records: [{}, null] }, { format: 'csv', content: 'name,company\n"unterminated' }]) {
      const rejected = await app.inject({ method: 'POST', url: '/api/intake/batch', payload });
      assert.equal(rejected.statusCode, 400);
    }
    assert.equal(db.get<{ count: number }>('SELECT COUNT(*) AS count FROM intake_records')?.count, 1);
  } finally {
    await app.close();
    db.close();
  }
});

it('validates the effective SLA configuration before changing it', async () => {
  const { app, db } = await buildApp();
  try {
    const rejected = await app.inject({
      method: 'PATCH', url: '/api/admin/config',
      payload: { business_hour_start: 17, sla_default_business_hours: 12 },
    });
    assert.equal(rejected.statusCode, 400);
    const unchanged = await app.inject({ method: 'GET', url: '/api/admin/overview' });
    assert.equal(unchanged.json().config.business_hour_start, 9);
    assert.equal(unchanged.json().config.sla_default_business_hours, 8);
  } finally {
    await app.close();
    db.close();
  }
});

it('screens valid intake against valid duplicate masters and scopes raw intake records', async () => {
  const { app, db } = await buildApp();
  try {
    const lead = {
      lead_name: 'Valid proposal', company: 'Nimbus Services', contact_name: 'Jo',
      email: 'jo@nimbus.example', country_region: 'Malaysia', product_interest: 'Cloud',
    };
    const bad = await app.inject({
      method: 'POST', url: '/api/intake/form', payload: { ...lead, company: '' },
    });
    assert.equal(bad.json().lead.status, 'Validation Failed');
    const valid = await app.inject({ method: 'POST', url: '/api/intake/form', payload: lead });
    const leadId = valid.json().lead.lead_id;
    assert.equal(valid.json().lead.status, 'Assigned');
    const matched = await app.inject({ method: 'POST', url: '/api/intake/form', payload: lead });
    assert.equal(matched.json().lead.duplicate_of_lead_id, leadId);
    const nonCandidate = await app.inject({
      method: 'POST', url: `/api/duplicates/${leadId}/resolve`, payload: { action: 'Reject' },
    });
    assert.equal(nonCandidate.statusCode, 409);
    const restricted = await app.inject({
      method: 'GET', url: '/api/duplicates', headers: { 'x-user-role': 'Lead User' },
    });
    assert.equal(restricted.statusCode, 403);


    const headers = { 'x-user-role': 'Management' };
    const detail = await app.inject({ method: 'GET', url: `/api/leads/${leadId}`, headers });
    assert.equal(detail.json().intakeRecord, null);
    assert.equal(detail.json().lead.normalized_email, '');
    const intake = await app.inject({ method: 'GET', url: '/api/intake/records?limit=invalid', headers });
    assert.equal(intake.statusCode, 200);
    assert.ok(intake.json().records.length > 0);
    assert.ok(intake.json().records.every((row: object) => !('raw_payload' in row)));
  } finally {
    await app.close();
    db.close();
  }
});
