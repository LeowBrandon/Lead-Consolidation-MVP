import type { HttpApp } from '../http/router.ts';
import {
  DUPLICATE_ACTIONS,
  type DuplicateAction,
  type DuplicatePair,
  type ExceptionRecord,
  type NotificationRecord,
} from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { hydrateException, hydrateLead, type LeadDbRow } from '../engine/leadMapper.ts';
import { finalizeAssignmentAndSla } from '../engine/pipeline.ts';
import { loadSystemConfig } from '../engine/sla.ts';
import { applyFieldLevelSecurity, requirePermission } from '../middleware/rbac.ts';

export function registerDuplicateRoutes(app: HttpApp, db: Database): void {
  // List Duplicate Review Queue (and optionally recently resolved duplicate reviews)
  app.get('/api/duplicates', { preHandler: [requirePermission('duplicate:review')] }, async (req) => {
    const q = req.query as { include_resolved?: string };
    const config = loadSystemConfig(db);
    const now = new Date();

    const rows =
      q.include_resolved === 'true'
        ? db.all<LeadDbRow>(
            `SELECT * FROM leads
             WHERE status = 'Duplicate Review'
                OR duplicate_of_lead_id IS NOT NULL
                OR false_positive_flag = 1
             ORDER BY created_at DESC`,
          )
        : db.all<LeadDbRow>(
            `SELECT * FROM leads WHERE status = 'Duplicate Review' ORDER BY created_at DESC`,
          );

    const pairs: DuplicatePair[] = rows.map((row) => {
      const newLead = applyFieldLevelSecurity(hydrateLead(row, config, now), req.actor);
      let existingLead = null;
      if (row.duplicate_of_lead_id) {
        const matchRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', row.duplicate_of_lead_id);
        if (matchRow) {
          existingLead = applyFieldLevelSecurity(hydrateLead(matchRow, config, now), req.actor);
        }
      }
      const excRow = db.get(
        "SELECT * FROM exceptions WHERE lead_id = ? AND exception_type = 'Possible duplicate' ORDER BY id DESC LIMIT 1",
        row.lead_id,
      );
      return {
        newLead,
        existingLead,
        exception: excRow ? hydrateException(excRow) : null,
      };
    });

    return { pairs, total: pairs.length };
  });

  // Resolve Duplicate with ALL 4 exact actions from PDF Section 6:
  // Merge / Link | Keep as New | Reject | Mark as False Positive
  app.post(
    '/api/duplicates/:leadId/resolve',
    { preHandler: [requirePermission('duplicate:review')] },
    async (req, reply) => {
      const { leadId } = req.params as { leadId: string };
      const { action, notes } = (req.body ?? {}) as { action?: DuplicateAction; notes?: string };

      if (!action || !(DUPLICATE_ACTIONS as readonly string[]).includes(action)) {
        return reply.code(400).send({
          error: `Invalid action. Must be one of: ${DUPLICATE_ACTIONS.join(', ')}`,
        });
      }

      const newRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId);
      if (!newRow) return reply.code(404).send({ error: `Lead ${leadId} not found.` });
      if (newRow.status !== 'Duplicate Review') {
        return reply.code(409).send({ error: 'This lead is no longer pending duplicate review.' });
      }

      const now = new Date();
      const nowIso = now.toISOString();
      const config = loadSystemConfig(db);
      const teamLead = db.get<{ id: string; name: string }>(
        "SELECT id, name FROM users WHERE role = 'Team Lead' LIMIT 1",
      );

      const createdExceptions: ExceptionRecord[] = [];
      const createdNotifications: NotificationRecord[] = [];

      db.transaction(() => {
        const resolutionText = `${action} by ${req.actor.name}.${notes ? ` Notes: ${notes}` : ''}`;

        // Resolve the open duplicate exception
        db.run(
          `UPDATE exceptions
           SET status = 'Resolved', resolution = ?, resolved_at = ?
           WHERE lead_id = ? AND exception_type = 'Possible duplicate' AND status != 'Resolved'`,
          resolutionText,
          nowIso,
          leadId,
        );

        if (action === 'Merge / Link') {
          // Enrich existing lead with any missing phone/industry/description context
          if (newRow.duplicate_of_lead_id) {
            const existingRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', newRow.duplicate_of_lead_id);
            if (existingRow) {
              const mergedDesc = [
                existingRow.lead_description,
                `[Merged from ${leadId} via ${newRow.intake_channel} on ${nowIso.slice(0, 10)}]: ${newRow.lead_description || newRow.lead_name}`,
              ]
                .filter(Boolean)
                .join('\n');

              db.run(
                `UPDATE leads
                 SET phone = CASE WHEN phone = '' THEN ? ELSE phone END,
                     normalized_phone = CASE WHEN normalized_phone = '' THEN ? ELSE normalized_phone END,
                     industry = CASE WHEN industry = '' THEN ? ELSE industry END,
                     lead_description = ?,
                     updated_at = ?,
                     modified_by = ?
                 WHERE lead_id = ?`,
                newRow.phone,
                newRow.normalized_phone,
                newRow.industry,
                mergedDesc,
                nowIso,
                req.actor.name,
                existingRow.lead_id,
              );

              db.run(
                `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
                 VALUES (?, ?, ?, 'Duplicate merged into lead', ?, ?)`,
                existingRow.lead_id,
                req.actor.name,
                req.actor.role,
                `Linked and merged duplicate intake ${leadId} (${newRow.company} / ${newRow.contact_name}).`,
                nowIso,
              );
            }
          }

          db.run(
            `UPDATE leads
             SET status = 'Closed', completion_at = ?, sla_status = 'Met',
                 exception_flag = 0, duplicate_flag = 1, updated_at = ?, modified_by = ?
             WHERE lead_id = ?`,
            nowIso,
            nowIso,
            req.actor.name,
            leadId,
          );
          db.run(
            `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
             VALUES (?, ?, ?, 'Duplicate resolved: Merge / Link', ?, ?)`,
            leadId,
            req.actor.name,
            req.actor.role,
            `Merged & linked into master lead ${newRow.duplicate_of_lead_id ?? 'N/A'}.${notes ? ` Notes: ${notes}` : ''}`,
            nowIso,
          );
        } else if (action === 'Reject') {
          db.run(
            `UPDATE leads
             SET status = 'Rejected', completion_at = ?, sla_status = 'Met',
                 exception_flag = 0, duplicate_flag = 1, updated_at = ?, modified_by = ?
             WHERE lead_id = ?`,
            nowIso,
            nowIso,
            req.actor.name,
            leadId,
          );
          db.run(
            `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
             VALUES (?, ?, ?, 'Duplicate resolved: Reject', ?, ?)`,
            leadId,
            req.actor.name,
            req.actor.role,
            `Rejected as duplicate of ${newRow.duplicate_of_lead_id ?? 'existing lead'}.${notes ? ` Notes: ${notes}` : ''}`,
            nowIso,
          );
        } else {
          // Keep as New OR Mark as False Positive -> clear duplicate hold and continue workflow (Assign + Start SLA + Notify)!
          const isFalsePositive = action === 'Mark as False Positive';
          db.run(
            `UPDATE leads
             SET status = 'New', duplicate_flag = 0, duplicate_confidence = 'Low',
                 duplicate_of_lead_id = NULL, false_positive_flag = ?, exception_flag = 0,
                 updated_at = ?, modified_by = ?
             WHERE lead_id = ?`,
            isFalsePositive ? 1 : 0,
            nowIso,
            req.actor.name,
            leadId,
          );
          db.run(
            `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
            leadId,
            req.actor.name,
            req.actor.role,
            `Duplicate resolved: ${action}`,
            `${isFalsePositive ? 'Marked match as false positive.' : 'Approved to keep as separate new lead.'} Resuming auto-assignment & SLA workflow.${notes ? ` Notes: ${notes}` : ''}`,
            nowIso,
          );

          finalizeAssignmentAndSla(db, leadId, now, teamLead, createdExceptions, createdNotifications, config);
        }
      });

      const updatedRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId)!;
      return {
        lead: hydrateLead(updatedRow, config, now),
        action,
        exceptions_created: createdExceptions,
        notifications_sent: createdNotifications,
      };
    },
  );
}
