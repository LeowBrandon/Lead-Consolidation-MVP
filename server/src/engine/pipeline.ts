import { performance } from 'node:perf_hooks';
import type {
  ExceptionRecord,
  IntakeChannel,
  IntakeResult,
  LeadRecord,
  NotificationRecord,
  PipelineStepTrace,
  SystemConfig,
} from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { assignLeadOwner } from './assigner.ts';
import { detectDuplicate } from './deduplicator.ts';
import { hydrateException, hydrateLead, hydrateNotification, type LeadDbRow } from './leadMapper.ts';
import { normalizeLeadInput, type RawLeadInput } from './normalizer.ts';
import { addBusinessHours, loadSystemConfig } from './sla.ts';
import { validateLead } from './validator.ts';

export interface IntakeContext {
  channel: IntakeChannel;
  actorName: string;
  actorRole: string;
  rawPayload: unknown;
  idempotencyKey?: string;
  now?: Date;
}

/**
 * Executes the complete 9-step Common Intake Flow (PDF Section 3):
 * 1. Lead Received & Create Intake Record
 * 2. Normalize Data
 * 3. Validate Mandatory Fields (Completeness, Format, Consistency, Business Rules)
 * 4. Check Duplicate (High / Medium / Low)
 * 5. Create / Update Lead in Central Lead Register
 * 6. Assign Owner (Rule-based + Load Balancing)
 * 7. Start SLA (Business Hours calculation)
 * 8. Notify Owner / Reviewer / Team Lead
 * 9. Record complete Audit History
 */
export function executeIntakePipeline(
  db: Database,
  rawInput: RawLeadInput,
  ctx: IntakeContext,
): IntakeResult {
  const startTotal = performance.now();
  const now = ctx.now ?? new Date();
  const nowIso = now.toISOString();
  const config = loadSystemConfig(db);
  const pipeline: PipelineStepTrace[] = [];
  const createdExceptions: ExceptionRecord[] = [];
  const createdNotifications: NotificationRecord[] = [];

  const reviewer = db.get<{ id: string; name: string }>(
    "SELECT id, name FROM users WHERE role = 'Lead Reviewer' LIMIT 1",
  );
  const teamLead = db.get<{ id: string; name: string }>(
    "SELECT id, name FROM users WHERE role = 'Team Lead' LIMIT 1",
  );

  // Check idempotency key for Channel 3 API calls
  if (ctx.idempotencyKey) {
    const existingIntake = db.get<{ intake_id: string; lead_id: string }>(
      'SELECT intake_id, lead_id FROM intake_records WHERE idempotency_key = ?',
      ctx.idempotencyKey,
    );
    if (existingIntake?.lead_id) {
      const existingRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', existingIntake.lead_id);
      if (existingRow) {
        return {
          intake_id: existingIntake.intake_id,
          lead: hydrateLead(existingRow, config, now),
          pipeline: [
            {
              step: 'Idempotency Check',
              status: 'passed',
              detail: `Idempotent replay matched intake ${existingIntake.intake_id} -> lead ${existingIntake.lead_id}.`,
              durationMs: roundMs(performance.now() - startTotal),
            },
          ],
          total_ms: roundMs(performance.now() - startTotal),
          exceptions_created: [],
          notifications_sent: [],
        };
      }
    }
  }

  let leadId = '';
  let intakeId = '';
  let matchedLead: LeadRecord | null = null;

  db.transaction(() => {
    // Step 1: Create Intake Record
    const t1 = performance.now();
    intakeId = db.nextSequence('INT');
    leadId = db.nextSequence('LD');
    pipeline.push({
      step: '1. Create Intake Record',
      status: 'passed',
      detail: `Captured via ${ctx.channel} (${intakeId}).`,
      durationMs: roundMs(performance.now() - t1),
    });

    // Step 2: Normalize Data (needed before consistency & duplicate checks)
    const t2 = performance.now();
    const normalized = normalizeLeadInput(rawInput, ctx.channel);
    pipeline.push({
      step: '2. Normalize Data',
      status: 'passed',
      detail: `Normalized company "${normalized.normalized_company || '—'}", email "${normalized.normalized_email || '—'}", phone "${normalized.normalized_phone || '—'}".`,
      durationMs: roundMs(performance.now() - t2),
    });

    // Step 3: Validate Mandatory Fields
    const t3 = performance.now();
    const validation = validateLead(normalized);
    pipeline.push({
      step: '3. Validate Mandatory Fields',
      status: validation.valid ? 'passed' : 'failed',
      detail: validation.valid
        ? 'Passed completeness, format, consistency, and business rules.'
        : `${validation.issues.length} validation issue(s): ${validation.issues.map((i) => i.field).join(', ')}.`,
      durationMs: roundMs(performance.now() - t3),
    });

    // Compute SLA target hours based on priority
    const slaTargetHours =
      normalized.priority === 'Critical'
        ? Math.max(2, Math.floor(config.sla_default_business_hours / 2))
        : config.sla_default_business_hours;

    if (!validation.valid) {
      // Incomplete / Invalid Lead Handling (PDF Section 5)
      db.run(
        `INSERT INTO leads (
          lead_id, lead_name, company, normalized_company, contact_name, email, normalized_email, email_domain,
          phone, normalized_phone, country_region, industry, product_interest, lead_type, priority,
          lead_source, intake_channel, lead_description, status, created_at, sla_target_hours,
          sla_due_at, sla_status, exception_flag, validation_status, validation_errors, updated_at, created_by, modified_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Validation Failed', ?, ?, NULL, 'Paused', 1, 'Failed', ?, ?, ?, ?)`,
        leadId,
        normalized.lead_name || '(Untitled Incomplete Lead)',
        normalized.company,
        normalized.normalized_company,
        normalized.contact_name,
        normalized.email,
        normalized.normalized_email,
        normalized.email_domain,
        normalized.phone,
        normalized.normalized_phone,
        normalized.country_region,
        normalized.industry,
        normalized.product_interest,
        normalized.lead_type,
        normalized.priority,
        normalized.lead_source,
        normalized.intake_channel,
        normalized.lead_description,
        nowIso,
        slaTargetHours,
        JSON.stringify(validation.issues),
        nowIso,
        ctx.actorName,
        ctx.actorName,
      );

      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (?, 'Intake Automation', 'System', 'Lead received', ?, ?)`,
        leadId,
        `Captured via ${ctx.channel} (${intakeId}).`,
        nowIso,
      );
      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (?, 'Validation Flow', 'System', 'Validation failed', ?, ?)`,
        leadId,
        validation.issues.map((i) => `[${i.category}] ${i.message}`).join(' | '),
        nowIso,
      );

      const excType = validation.hasMissingMandatory ? 'Missing mandatory information' : 'Invalid data';
      const excId = db.nextSequence('EXC');
      const revId = reviewer?.id ?? 'usr-rev-1';
      const revName = reviewer?.name ?? 'Lead Reviewer';
      db.run(
        `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, details)
         VALUES (?, ?, ?, 'High', ?, ?, ?, 'Open', ?)`,
        excId,
        leadId,
        excType,
        revId,
        revName,
        nowIso,
        validation.issues.map((i) => i.message).join(' '),
      );
      const excRow = db.get('SELECT * FROM exceptions WHERE exception_id = ?', excId);
      if (excRow) createdExceptions.push(hydrateException(excRow));

      const notifRes = db.run(
        `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
         VALUES (?, ?, ?, 'Lead Reviewer', 'Validation Failed', ?, ?, NULL, '["In-App","Email"]', 0, ?)`,
        leadId,
        revId,
        revName,
        `Validation Failed: ${leadId}`,
        `Lead "${normalized.lead_name || normalized.company || leadId}" failed validation (${validation.issues.length} issue(s)). Review and correct in Exception ${excId}.`,
        nowIso,
      );
      const notifRow = db.get('SELECT * FROM notifications WHERE id = ?', notifRes.lastInsertRowid);
      if (notifRow) createdNotifications.push(hydrateNotification(notifRow));

      pipeline.push(
        { step: '4. Check Duplicate', status: 'skipped', detail: 'Held pending validation correction.', durationMs: 0 },
        { step: '5. Create Lead Register Record', status: 'flagged', detail: `Stored as ${leadId} with status "Validation Failed".`, durationMs: 0 },
        { step: '6. Assign Owner', status: 'skipped', detail: 'Deferred until revalidation passes.', durationMs: 0 },
        { step: '7. Start SLA', status: 'skipped', detail: 'SLA paused until validation passes.', durationMs: 0 },
        { step: '8. Notify Reviewer', status: 'passed', detail: `Notified ${revName} & created ${excId}.`, durationMs: 0 },
      );

      db.run(
        `INSERT INTO intake_records (intake_id, lead_id, channel, idempotency_key, raw_payload, status, processing_ms, created_at)
         VALUES (?, ?, ?, ?, ?, 'Validation Failed', ?, ?)`,
        intakeId,
        leadId,
        ctx.channel,
        ctx.idempotencyKey ?? null,
        JSON.stringify(ctx.rawPayload),
        roundMs(performance.now() - startTotal),
        nowIso,
      );
      return;
    }

    // Step 4: Duplicate Detection
    const t4 = performance.now();
    const dup = detectDuplicate(db, normalized);
    const isDuplicate = dup.confidence === 'High' || dup.confidence === 'Medium';
    pipeline.push({
      step: '4. Check Duplicate',
      status: isDuplicate ? 'flagged' : 'passed',
      detail: isDuplicate
        ? `${dup.confidence}-confidence match (${dup.rule}) against ${dup.matchedLeadId}.`
        : 'No duplicate detected across email, company+phone, company+contact, or company+domain.',
      durationMs: roundMs(performance.now() - t4),
    });

    if (isDuplicate && dup.matchedLeadId) {
      const mRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', dup.matchedLeadId);
      if (mRow) matchedLead = hydrateLead(mRow, config, now);

      db.run(
        `INSERT INTO leads (
          lead_id, lead_name, company, normalized_company, contact_name, email, normalized_email, email_domain,
          phone, normalized_phone, country_region, industry, product_interest, lead_type, priority,
          lead_source, intake_channel, lead_description, status, created_at, sla_target_hours,
          sla_due_at, sla_status, duplicate_flag, duplicate_confidence, duplicate_of_lead_id, duplicate_match_reason,
          exception_flag, validation_status, validation_errors, updated_at, created_by, modified_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Duplicate Review', ?, ?, NULL, 'Paused', 1, ?, ?, ?, 1, 'Passed', '[]', ?, ?, ?)`,
        leadId,
        normalized.lead_name,
        normalized.company,
        normalized.normalized_company,
        normalized.contact_name,
        normalized.email,
        normalized.normalized_email,
        normalized.email_domain,
        normalized.phone,
        normalized.normalized_phone,
        normalized.country_region,
        normalized.industry,
        normalized.product_interest,
        normalized.lead_type,
        normalized.priority,
        normalized.lead_source,
        normalized.intake_channel,
        normalized.lead_description,
        nowIso,
        slaTargetHours,
        dup.confidence,
        dup.matchedLeadId,
        dup.reason,
        nowIso,
        ctx.actorName,
        ctx.actorName,
      );

      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (?, 'Intake Automation', 'System', 'Lead received', ?, ?)`,
        leadId,
        `Captured via ${ctx.channel} (${intakeId}).`,
        nowIso,
      );
      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (?, 'Validation Flow', 'System', 'Validation passed', 'All mandatory fields, formats, consistency, and business rules passed.', ?)`,
        leadId,
        nowIso,
      );
      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (?, 'Duplicate Flow', 'System', 'Possible duplicate flagged', ?, ?)`,
        leadId,
        `${dup.confidence}-confidence (${dup.rule}): ${dup.reason}`,
        nowIso,
      );

      const excId = db.nextSequence('EXC');
      const revId = reviewer?.id ?? 'usr-rev-1';
      const revName = reviewer?.name ?? 'Lead Reviewer';
      const sev = dup.confidence === 'High' ? 'High' : 'Medium';
      db.run(
        `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, details)
         VALUES (?, ?, 'Possible duplicate', ?, ?, ?, ?, 'Open', ?)`,
        excId,
        leadId,
        sev,
        revId,
        revName,
        nowIso,
        dup.reason,
      );
      const excRow = db.get('SELECT * FROM exceptions WHERE exception_id = ?', excId);
      if (excRow) createdExceptions.push(hydrateException(excRow));

      const notifRes = db.run(
        `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
         VALUES (?, ?, ?, 'Lead Reviewer', 'Duplicate Review', ?, ?, NULL, '["In-App","Email"]', 0, ?)`,
        leadId,
        revId,
        revName,
        `Duplicate Review (${dup.confidence}): ${leadId}`,
        `${dup.reason} Review side-by-side in Duplicate Queue.`,
        nowIso,
      );
      const notifRow = db.get('SELECT * FROM notifications WHERE id = ?', notifRes.lastInsertRowid);
      if (notifRow) createdNotifications.push(hydrateNotification(notifRow));

      pipeline.push(
        { step: '5. Create Lead Register Record', status: 'flagged', detail: `Stored as ${leadId} with status "Duplicate Review".`, durationMs: 0 },
        { step: '6. Assign Owner', status: 'skipped', detail: 'Deferred pending duplicate review decision.', durationMs: 0 },
        { step: '7. Start SLA', status: 'skipped', detail: 'SLA paused until duplicate review resolves.', durationMs: 0 },
        { step: '8. Notify Reviewer', status: 'passed', detail: `Notified ${revName} & created ${excId}.`, durationMs: 0 },
      );

      db.run(
        `INSERT INTO intake_records (intake_id, lead_id, channel, idempotency_key, raw_payload, status, processing_ms, created_at)
         VALUES (?, ?, ?, ?, ?, 'Duplicate Review', ?, ?)`,
        intakeId,
        leadId,
        ctx.channel,
        ctx.idempotencyKey ?? null,
        JSON.stringify(ctx.rawPayload),
        roundMs(performance.now() - startTotal),
        nowIso,
      );
      return;
    }

    // Step 5: Create Lead Register Record (clean valid, non-duplicate)
    const t5 = performance.now();
    db.run(
      `INSERT INTO leads (
        lead_id, lead_name, company, normalized_company, contact_name, email, normalized_email, email_domain,
        phone, normalized_phone, country_region, industry, product_interest, lead_type, priority,
        lead_source, intake_channel, lead_description, status, created_at, sla_target_hours,
        sla_due_at, sla_status, duplicate_flag, duplicate_confidence, exception_flag,
        validation_status, validation_errors, updated_at, created_by, modified_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'New', ?, ?, NULL, 'On Track', 0, 'Low', 0, 'Passed', '[]', ?, ?, ?)`,
      leadId,
      normalized.lead_name,
      normalized.company,
      normalized.normalized_company,
      normalized.contact_name,
      normalized.email,
      normalized.normalized_email,
      normalized.email_domain,
      normalized.phone,
      normalized.normalized_phone,
      normalized.country_region,
      normalized.industry,
      normalized.product_interest,
      normalized.lead_type,
      normalized.priority,
      normalized.lead_source,
      normalized.intake_channel,
      normalized.lead_description,
      nowIso,
      slaTargetHours,
      nowIso,
      ctx.actorName,
      ctx.actorName,
    );
    pipeline.push({
      step: '5. Create Lead Register Record',
      status: 'passed',
      detail: `Created master lead record ${leadId}.`,
      durationMs: roundMs(performance.now() - t5),
    });

    db.run(
      `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
       VALUES (?, 'Intake Automation', 'System', 'Lead received', ?, ?)`,
      leadId,
      `Captured via ${ctx.channel} (${intakeId}).`,
      nowIso,
    );
    db.run(
      `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
       VALUES (?, 'Validation Flow', 'System', 'Validation passed', 'All mandatory fields, formats, consistency, and business rules passed.', ?)`,
      leadId,
      nowIso,
    );
    db.run(
      `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
       VALUES (?, 'Duplicate Flow', 'System', 'No duplicate detected', 'Confidence: Low — proceeding as new lead.', ?)`,
      leadId,
      nowIso,
    );

    // Steps 6, 7, 8: Assign Owner + Start SLA + Notify
    const assignSteps = finalizeAssignmentAndSla(db, leadId, now, teamLead, createdExceptions, createdNotifications, config);
    pipeline.push(...assignSteps);

    db.run(
      `INSERT INTO intake_records (intake_id, lead_id, channel, idempotency_key, raw_payload, status, processing_ms, created_at)
       VALUES (?, ?, ?, ?, ?, 'Processed', ?, ?)`,
      intakeId,
      leadId,
      ctx.channel,
      ctx.idempotencyKey ?? null,
      JSON.stringify(ctx.rawPayload),
      roundMs(performance.now() - startTotal),
      nowIso,
    );
  });

  const finalRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId)!;

  return {
    intake_id: intakeId,
    lead: hydrateLead(finalRow, config, now),
    pipeline,
    total_ms: roundMs(performance.now() - startTotal),
    exceptions_created: createdExceptions,
    notifications_sent: createdNotifications,
    matched_lead: matchedLead,
  };
}

/**
 * Shared post-clearance workflow (Steps 6–8):
 * Used by fresh intake, post-revalidation clearance, and Duplicate Review ("Keep as New" / "False Positive").
 */
export function finalizeAssignmentAndSla(
  db: Database,
  leadId: string,
  now: Date,
  teamLead: { id: string; name: string } | undefined,
  createdExceptions: ExceptionRecord[],
  createdNotifications: NotificationRecord[],
  config: SystemConfig = loadSystemConfig(db),
): PipelineStepTrace[] {
  const steps: PipelineStepTrace[] = [];
  const nowIso = now.toISOString();

  const leadRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId);
  if (!leadRow) return steps;

  // Step 6: Assign Owner
  const t6 = performance.now();
  const assignment = assignLeadOwner(
    db,
    {
      country_region: leadRow.country_region,
      product_interest: leadRow.product_interest,
      lead_type: leadRow.lead_type,
      priority: leadRow.priority as LeadRecord['priority'],
    },
    nowIso,
    config,
  );

  // Step 7: Start SLA
  const t7 = performance.now();
  const slaDueDate = addBusinessHours(
    now,
    leadRow.sla_target_hours,
    config.business_hour_start,
    config.business_hour_end,
  );
  const slaDueIso = slaDueDate.toISOString();

  if (assignment.assigned && assignment.ownerId) {
    db.run(
      `UPDATE leads
       SET assigned_owner_id = ?, assigned_owner_name = ?, team = ?, assignment_date = ?,
           assigned_by = ?, backup_owner_id = ?, backup_owner_name = ?,
           status = 'Assigned', sla_due_at = ?, sla_status = 'On Track', updated_at = ?
       WHERE lead_id = ?`,
      assignment.ownerId,
      assignment.ownerName,
      assignment.team,
      nowIso,
      `Assignment Flow (${assignment.matchedRule ?? 'Auto'})`,
      assignment.backupOwnerId,
      assignment.backupOwnerName,
      slaDueIso,
      nowIso,
      leadId,
    );

    steps.push({
      step: '6. Assign Owner',
      status: 'passed',
      detail: `Assigned to ${assignment.ownerName} (${assignment.team}) via rule "${assignment.matchedRule}"; Backup: ${assignment.backupOwnerName ?? 'None'}.`,
      durationMs: roundMs(performance.now() - t6),
    });

    steps.push({
      step: '7. Start SLA',
      status: 'passed',
      detail: `${leadRow.sla_target_hours} business hours SLA started — Due ${slaDueIso}.`,
      durationMs: roundMs(performance.now() - t7),
    });

    db.run(
      `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
       VALUES (?, 'Assignment Flow', 'System', ?, ?, ?)`,
      leadId,
      `Assigned to ${assignment.ownerName}`,
      `Team: ${assignment.team} | Rule: ${assignment.matchedRule} | Strategy: ${assignment.strategyUsed} | Backup: ${assignment.backupOwnerName ?? 'N/A'}.`,
      nowIso,
    );

    // Step 8: Notify Owner
    const t8 = performance.now();
    const notifRes = db.run(
      `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
       VALUES (?, ?, ?, 'Lead User', 'New Lead', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
      leadId,
      assignment.ownerId,
      assignment.ownerName ?? 'Owner',
      `New Lead Assigned: ${leadId} (${leadRow.company})`,
      `You have been assigned "${leadRow.lead_name}" (${leadRow.product_interest} • ${leadRow.country_region || 'Regional'}). SLA target: ${leadRow.sla_target_hours} business hours.`,
      slaDueIso,
      nowIso,
    );
    const notifRow = db.get('SELECT * FROM notifications WHERE id = ?', notifRes.lastInsertRowid);
    if (notifRow) createdNotifications.push(hydrateNotification(notifRow));

    db.run(
      `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
       VALUES (?, 'Notification Flow', 'System', 'Owner notified', ?, ?)`,
      leadId,
      `Dispatched New Lead notification to ${assignment.ownerName} with SLA due ${slaDueIso}.`,
      nowIso,
    );

    steps.push({
      step: '8. Notify Owner',
      status: 'passed',
      detail: `Notified ${assignment.ownerName} (In-App, Email, Teams) with SLA due date & direct link.`,
      durationMs: roundMs(performance.now() - t8),
    });
  } else {
    // Assignment Failure Handling (PDF Section 11 & 19)
    db.run(
      `UPDATE leads
       SET status = 'New', team = ?, sla_due_at = ?, sla_status = 'On Track', exception_flag = 1, updated_at = ?
       WHERE lead_id = ?`,
      assignment.team,
      slaDueIso,
      nowIso,
      leadId,
    );

    const excId = db.nextSequence('EXC');
    const tlId = teamLead?.id ?? 'usr-tl-1';
    const tlName = teamLead?.name ?? 'Team Lead';

    db.run(
      `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, details)
       VALUES (?, ?, 'No owner available', 'High', ?, ?, ?, 'Open', ?)`,
      excId,
      leadId,
      tlId,
      tlName,
      nowIso,
      assignment.failureReason ?? 'No eligible owner available for automatic assignment.',
    );
    const excRow = db.get('SELECT * FROM exceptions WHERE exception_id = ?', excId);
    if (excRow) createdExceptions.push(hydrateException(excRow));

    const notifRes = db.run(
      `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
       VALUES (?, ?, ?, 'Team Lead', 'Assignment Failure', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
      leadId,
      tlId,
      tlName,
      `Assignment Failure: ${leadId} (${leadRow.company})`,
      `${assignment.failureReason} Manual assignment required (Exception ${excId}).`,
      slaDueIso,
      nowIso,
    );
    const notifRow = db.get('SELECT * FROM notifications WHERE id = ?', notifRes.lastInsertRowid);
    if (notifRow) createdNotifications.push(hydrateNotification(notifRow));

    db.run(
      `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
       VALUES (?, 'Assignment Flow', 'System', 'Assignment failed', ?, ?)`,
      leadId,
      `${assignment.failureReason} Created exception ${excId} and alerted ${tlName}.`,
      nowIso,
    );

    steps.push(
      {
        step: '6. Assign Owner',
        status: 'failed',
        detail: assignment.failureReason ?? 'No eligible owner available.',
        durationMs: roundMs(performance.now() - t6),
      },
      {
        step: '7. Start SLA',
        status: 'passed',
        detail: `${leadRow.sla_target_hours}h SLA clock active — Due ${slaDueIso}.`,
        durationMs: roundMs(performance.now() - t7),
      },
      {
        step: '8. Notify Team Lead',
        status: 'flagged',
        detail: `Escalated assignment failure (${excId}) to ${tlName}.`,
        durationMs: 0,
      },
    );
  }

  return steps;
}

/**
 * Re-validates a previously failed lead after inline reviewer correction (PDF Section 5 & 9):
 * Validation Failed -> Correct Data -> Revalidate -> Duplicate Check -> Assignment -> SLA -> Notify
 */
export function revalidateLead(
  db: Database,
  leadId: string,
  updates: Partial<RawLeadInput>,
  actor: { name: string; role: string },
  now = new Date(),
): { lead: LeadRecord; pipeline: PipelineStepTrace[]; exceptions_created: ExceptionRecord[] } {
  const config = loadSystemConfig(db);
  const nowIso = now.toISOString();
  const existing = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId);
  if (!existing) {
    throw new Error(`Lead ${leadId} not found.`);
  }

  const mergedRaw: RawLeadInput = {
    lead_name: updates.lead_name ?? (existing.lead_name === '(Untitled Incomplete Lead)' ? '' : existing.lead_name),
    company: updates.company ?? existing.company,
    contact_name: updates.contact_name ?? existing.contact_name,
    email: updates.email ?? existing.email,
    phone: updates.phone ?? existing.phone,
    country_region: updates.country_region ?? existing.country_region,
    industry: updates.industry ?? existing.industry,
    product_interest: updates.product_interest ?? existing.product_interest,
    lead_type: updates.lead_type ?? existing.lead_type,
    priority: updates.priority ?? existing.priority,
    lead_source: updates.lead_source ?? existing.lead_source,
    intake_channel: existing.intake_channel,
    lead_description: updates.lead_description ?? existing.lead_description,
  };

  const normalized = normalizeLeadInput(mergedRaw, existing.intake_channel as IntakeChannel);
  const validation = validateLead(normalized);
  const pipeline: PipelineStepTrace[] = [];
  const createdExceptions: ExceptionRecord[] = [];
  const createdNotifications: NotificationRecord[] = [];

  const reviewer = db.get<{ id: string; name: string }>("SELECT id, name FROM users WHERE role = 'Lead Reviewer' LIMIT 1");
  const teamLead = db.get<{ id: string; name: string }>("SELECT id, name FROM users WHERE role = 'Team Lead' LIMIT 1");

  db.transaction(() => {
    // Save normalized corrections
    db.run(
      `UPDATE leads
       SET lead_name = ?, company = ?, normalized_company = ?, contact_name = ?,
           email = ?, normalized_email = ?, email_domain = ?, phone = ?, normalized_phone = ?,
           country_region = ?, industry = ?, product_interest = ?, lead_type = ?, priority = ?,
           lead_source = ?, lead_description = ?, updated_at = ?, modified_by = ?
       WHERE lead_id = ?`,
      normalized.lead_name || '(Untitled Incomplete Lead)',
      normalized.company,
      normalized.normalized_company,
      normalized.contact_name,
      normalized.email,
      normalized.normalized_email,
      normalized.email_domain,
      normalized.phone,
      normalized.normalized_phone,
      normalized.country_region,
      normalized.industry,
      normalized.product_interest,
      normalized.lead_type,
      normalized.priority,
      normalized.lead_source,
      normalized.lead_description,
      nowIso,
      actor.name,
      leadId,
    );

    if (!validation.valid) {
      db.run(
        `UPDATE leads SET status = 'Validation Failed', validation_status = 'Failed', validation_errors = ?, exception_flag = 1 WHERE lead_id = ?`,
        JSON.stringify(validation.issues),
        leadId,
      );
      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (?, ?, ?, 'Revalidation failed', ?, ?)`,
        leadId,
        actor.name,
        actor.role,
        `${validation.issues.length} issue(s) remain: ${validation.issues.map((i) => i.message).join(' | ')}`,
        nowIso,
      );
      pipeline.push({
        step: 'Revalidate Mandatory Fields',
        status: 'failed',
        detail: `${validation.issues.length} validation error(s) remain.`,
        durationMs: 0,
      });
      return;
    }

    // Resolve open validation exceptions on this lead
    db.run(
      `UPDATE exceptions
       SET status = 'Resolved', resolution = ?, resolved_at = ?
       WHERE lead_id = ? AND exception_type IN ('Missing mandatory information', 'Invalid data') AND status != 'Resolved'`,
      `Corrected and revalidated by ${actor.name}.`,
      nowIso,
      leadId,
    );

    db.run(
      `UPDATE leads SET validation_status = 'Revalidated', validation_errors = '[]', exception_flag = 0 WHERE lead_id = ?`,
      leadId,
    );
    db.run(
      `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
       VALUES (?, ?, ?, 'Revalidation passed', 'Corrected lead passed all validation rules; resuming workflow.', ?)`,
      leadId,
      actor.name,
      actor.role,
      nowIso,
    );
    pipeline.push({
      step: 'Revalidate Mandatory Fields',
      status: 'passed',
      detail: 'All mandatory fields & rules passed after correction.',
      durationMs: 0,
    });

    // Run Duplicate Check
    const dup = detectDuplicate(db, normalized, leadId);
    if (dup.confidence === 'High' || dup.confidence === 'Medium') {
      db.run(
        `UPDATE leads
         SET status = 'Duplicate Review', duplicate_flag = 1, duplicate_confidence = ?,
             duplicate_of_lead_id = ?, duplicate_match_reason = ?, exception_flag = 1
         WHERE lead_id = ?`,
        dup.confidence,
        dup.matchedLeadId,
        dup.reason,
        leadId,
      );
      const excId = db.nextSequence('EXC');
      db.run(
        `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, details)
         VALUES (?, ?, 'Possible duplicate', ?, ?, ?, ?, 'Open', ?)`,
        excId,
        leadId,
        dup.confidence === 'High' ? 'High' : 'Medium',
        reviewer?.id ?? 'usr-rev-1',
        reviewer?.name ?? 'Lead Reviewer',
        nowIso,
        dup.reason,
      );
      const excRow = db.get('SELECT * FROM exceptions WHERE exception_id = ?', excId);
      if (excRow) createdExceptions.push(hydrateException(excRow));

      pipeline.push({
        step: 'Duplicate Detection',
        status: 'flagged',
        detail: `${dup.confidence}-confidence match (${dup.rule}) against ${dup.matchedLeadId}.`,
        durationMs: 0,
      });
      return;
    }

    pipeline.push({
      step: 'Duplicate Detection',
      status: 'passed',
      detail: 'No duplicate detected.',
      durationMs: 0,
    });

    // Assign & Start SLA
    const assignSteps = finalizeAssignmentAndSla(db, leadId, now, teamLead, createdExceptions, createdNotifications, config);
    pipeline.push(...assignSteps);
  });

  const updatedRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId)!;
  return {
    lead: hydrateLead(updatedRow, config, now),
    pipeline,
    exceptions_created: createdExceptions,
  };
}

function roundMs(ms: number): number {
  return Math.round(ms * 100) / 100;
}
