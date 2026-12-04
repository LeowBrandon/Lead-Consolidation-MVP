import type { HttpApp } from '../http/router.ts';
import {
  LEAD_STATUSES,
  TERMINAL_STATUSES,
  type LeadStatus,
} from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { hydrateException, hydrateLead, hydrateNotification, type LeadDbRow } from '../engine/leadMapper.ts';
import type { RawLeadInput } from '../engine/normalizer.ts';
import { revalidateLead } from '../engine/pipeline.ts';
import { loadSystemConfig } from '../engine/sla.ts';
import { applyFieldLevelSecurity, hasPermission, requirePermission } from '../middleware/rbac.ts';

export function registerLeadRoutes(app: HttpApp, db: Database): void {
  // List Central Lead Register with rich multi-facet filtering & RBAC scoping
  app.get('/api/leads', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const config = loadSystemConfig(db);
    const now = new Date();

    const conditions: string[] = [];
    const params: (string | number)[] = [];

    // RBAC visibility scoping (Lead User sees own assigned leads or leads they created; other roles see enterprise register)
    if (req.actor.role === 'Lead User' && !hasPermission(req.actor, 'lead:view_all')) {
      conditions.push('(assigned_owner_id = ? OR backup_owner_id = ? OR created_by = ?)');
      params.push(req.actor.id, req.actor.id, req.actor.name);
    }

    if (q.status && q.status !== 'All') {
      conditions.push('status = ?');
      params.push(q.status);
    }
    if (q.channel && q.channel !== 'All') {
      conditions.push('intake_channel = ?');
      params.push(q.channel);
    }
    if (q.region && q.region !== 'All') {
      conditions.push('country_region = ?');
      params.push(q.region);
    }
    if (q.product && q.product !== 'All') {
      conditions.push('product_interest = ?');
      params.push(q.product);
    }
    if (q.owner && q.owner !== 'All') {
      conditions.push('assigned_owner_id = ?');
      params.push(q.owner);
    }
    if (q.search && q.search.trim()) {
      const like = `%${q.search.trim().toLowerCase()}%`;
      conditions.push(
        '(LOWER(lead_id) LIKE ? OR LOWER(lead_name) LIKE ? OR LOWER(company) LIKE ? OR LOWER(contact_name) LIKE ? OR LOWER(email) LIKE ? OR LOWER(phone) LIKE ?)',
      );
      params.push(like, like, like, like, like, like);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.all<LeadDbRow>(`SELECT * FROM leads ${where} ORDER BY created_at DESC`, ...params);

    let leads = rows.map((r) => applyFieldLevelSecurity(hydrateLead(r, config, now), req.actor));

    // Apply live-computed filters (SLA status, Ageing category, Operational queue presets)
    if (q.sla_status && q.sla_status !== 'All') {
      leads = leads.filter((l) => l.sla_status === q.sla_status);
    }
    if (q.ageing && q.ageing !== 'All') {
      leads = leads.filter((l) => l.ageing_category === q.ageing);
    }

    if (q.queue) {
      switch (q.queue) {
        case 'my_new':
          leads = leads.filter((l) =>
            (l.status === 'New' || l.status === 'Assigned') &&
            (req.actor.role === 'Lead User' ? l.assigned_owner_id === req.actor.id : true),
          );
          break;
        case 'my_overdue':
          leads = leads.filter(
            (l) =>
              l.sla_status === 'Breached' &&
              !(TERMINAL_STATUSES as readonly string[]).includes(l.status) &&
              (req.actor.role === 'Lead User' ? l.assigned_owner_id === req.actor.id : true),
          );
          break;
        case 'approaching_sla':
          leads = leads.filter(
            (l) =>
              l.sla_status === 'Approaching SLA' &&
              !(TERMINAL_STATUSES as readonly string[]).includes(l.status),
          );
          break;
        case 'duplicate_reviews':
          leads = leads.filter((l) => l.status === 'Duplicate Review');
          break;
        case 'open_exceptions':
          leads = leads.filter((l) => l.exception_flag);
          break;
        case 'completed':
          leads = leads.filter((l) => (TERMINAL_STATUSES as readonly string[]).includes(l.status));
          break;
      }
    }

    // Optional CSV Export
    if (q.format === 'csv') {
      const cols = [
        'lead_id',
        'lead_name',
        'company',
        'contact_name',
        'email',
        'phone',
        'country_region',
        'industry',
        'product_interest',
        'lead_type',
        'lead_source',
        'intake_channel',
        'assigned_owner_name',
        'team',
        'status',
        'sla_status',
        'ageing_category',
        'created_at',
      ] as const;
      const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [
        cols.join(','),
        ...leads.map((l) => cols.map((c) => escape(l[c])).join(',')),
      ].join('\n');
      return { csv, count: leads.length };
    }

    return { leads, total: leads.length };
  });

  // Get Single Lead 360-degree Detail (PDF Section 12)
  app.get('/api/leads/:leadId', async (req, reply) => {
    const { leadId } = req.params as { leadId: string };
    const config = loadSystemConfig(db);
    const now = new Date();
    const row = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId);
    if (!row) {
      return reply.code(404).send({ error: `Lead ${leadId} not found.` });
    }

    // RBAC check for Lead User
    if (
      req.actor.role === 'Lead User' &&
      row.assigned_owner_id !== req.actor.id &&
      row.backup_owner_id !== req.actor.id &&
      row.created_by !== req.actor.name
    ) {
      return reply.code(403).send({
        error: 'Forbidden',
        message: 'Lead Users can only view leads assigned to them or created by them.',
      });
    }

    const lead = applyFieldLevelSecurity(hydrateLead(row, config, now), req.actor);
    const exceptions = db
      .all('SELECT * FROM exceptions WHERE lead_id = ? ORDER BY created_at DESC', leadId)
      .map(hydrateException);
    const auditLogs = db.all(
      'SELECT * FROM audit_logs WHERE lead_id = ? ORDER BY created_at DESC, id DESC',
      leadId,
    );
    const intakeRecord = req.actor.role === 'Management'
      ? null
      : db.get('SELECT * FROM intake_records WHERE lead_id = ? ORDER BY id DESC LIMIT 1', leadId) ?? null;
    const notifications = db
      .all('SELECT * FROM notifications WHERE lead_id = ? ORDER BY created_at DESC', leadId)
      .map(hydrateNotification);

    let matchedLead = null;
    if (lead.duplicate_of_lead_id) {
      const mRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', lead.duplicate_of_lead_id);
      if (mRow && (req.actor.role !== 'Lead User' ||
          mRow.assigned_owner_id === req.actor.id || mRow.backup_owner_id === req.actor.id ||
          mRow.created_by === req.actor.name)) {
        matchedLead = applyFieldLevelSecurity(hydrateLead(mRow, config, now), req.actor);
      }
    }

    return {
      lead,
      matchedLead,
      exceptions,
      auditLogs,
      intakeRecord,
      notifications,
    };
  });

  // Update Lead Status or Details (Role-controlled)
  app.patch('/api/leads/:leadId', async (req, reply) => {
    const { leadId } = req.params as { leadId: string };
    const body = (req.body ?? {}) as {
      status?: LeadStatus;
      note?: string;
      lead_description?: string;
      priority?: string;
      industry?: string;
    };

    const row = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId);
    if (!row) return reply.code(404).send({ error: `Lead ${leadId} not found.` });

    const canUpdateAny = hasPermission(req.actor, 'lead:update_any');
    const canUpdateOwn =
      hasPermission(req.actor, 'lead:update_assigned') &&
      (row.assigned_owner_id === req.actor.id || row.backup_owner_id === req.actor.id);

    if (!canUpdateAny && !canUpdateOwn) {
      return reply.code(403).send({
        error: 'Forbidden',
        message: `Role "${req.actor.role}" cannot modify lead ${leadId}.`,
      });
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const config = loadSystemConfig(db);

    if (body.status && !(LEAD_STATUSES as readonly string[]).includes(body.status)) {
      return reply.code(400).send({ error: `Invalid lead status: ${body.status}` });
    }

    db.transaction(() => {
      const nextStatus = body.status ?? (row.status as LeadStatus);
      let firstResponseAt = row.first_response_at;
      let completionAt = row.completion_at;
      let slaStatus = row.sla_status;

      // Stamp First Response Time automatically when lead enters active engagement
      if (
        !firstResponseAt &&
        ['In Progress', 'Waiting for Customer', 'Qualified', 'Converted', 'Closed', 'Rejected'].includes(nextStatus)
      ) {
        firstResponseAt = nowIso;
      }

      // Stamp Completion Time on terminal closure & auto-resolve open SLA exceptions
      if ((TERMINAL_STATUSES as readonly string[]).includes(nextStatus)) {
        completionAt = completionAt ?? nowIso;
        slaStatus = row.sla_due_at && new Date(completionAt) <= new Date(row.sla_due_at) ? 'Met' : 'Breached';
        db.run(
          `UPDATE exceptions
           SET status = 'Resolved', resolution = ?, resolved_at = ?
           WHERE lead_id = ? AND status != 'Resolved'`,
          `Auto-resolved upon lead transition to ${nextStatus} by ${req.actor.name}.`,
          nowIso,
          leadId,
        );
      }

      const openExcCount =
        db.get<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM exceptions WHERE lead_id = ? AND status != 'Resolved'",
          leadId,
        )?.cnt ?? 0;

      db.run(
        `UPDATE leads
         SET status = ?,
             lead_description = COALESCE(?, lead_description),
             priority = COALESCE(?, priority),
             industry = COALESCE(?, industry),
             first_response_at = ?,
             completion_at = ?,
             sla_status = ?,
             exception_flag = ?,
             updated_at = ?,
             modified_by = ?
         WHERE lead_id = ?`,
        nextStatus,
        body.lead_description ?? null,
        body.priority ?? null,
        body.industry ?? null,
        firstResponseAt,
        completionAt,
        slaStatus,
        openExcCount > 0 ? 1 : 0,
        nowIso,
        req.actor.name,
        leadId,
      );

      const actionLabel =
        body.status && body.status !== row.status
          ? `Status changed to ${body.status}`
          : 'Lead details updated';

      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        leadId,
        req.actor.name,
        req.actor.role,
        actionLabel,
        body.note || (body.status ? `Transitioned from ${row.status} -> ${body.status}.` : 'Updated lead attributes.'),
        nowIso,
      );
    });

    const updated = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId)!;
    return { lead: applyFieldLevelSecurity(hydrateLead(updated, config, now), req.actor) };
  });

  // Inline Correction & Revalidation for Validation Failed leads (PDF Section 5)
  app.post(
    '/api/leads/:leadId/revalidate',
    { preHandler: [requirePermission('validation:review')] },
    async (req, reply) => {
      const { leadId } = req.params as { leadId: string };
      const updates = (req.body ?? {}) as Partial<RawLeadInput>;
      try {
        const result = revalidateLead(db, leadId, updates, {
          name: req.actor.name,
          role: req.actor.role,
        });
        return result;
      } catch (err) {
        return reply.code(404).send({ error: (err as Error).message });
      }
    },
  );

  // Manual Reassignment (Team Lead / Administrator)
  app.post(
    '/api/leads/:leadId/reassign',
    { preHandler: [requirePermission('lead:reassign')] },
    async (req, reply) => {
      const { leadId } = req.params as { leadId: string };
      const { owner_id, reason } = (req.body ?? {}) as { owner_id?: string; reason?: string };

      if (!owner_id) return reply.code(400).send({ error: 'owner_id is required.' });

      const leadRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId);
      if (!leadRow) return reply.code(404).send({ error: `Lead ${leadId} not found.` });

      const targetOwner = db.get<{ id: string; name: string; team: string }>(
        'SELECT id, name, team FROM users WHERE id = ?',
        owner_id,
      );
      if (!targetOwner) return reply.code(404).send({ error: `Owner ${owner_id} not found.` });

      const now = new Date();
      const nowIso = now.toISOString();
      const config = loadSystemConfig(db);

      db.transaction(() => {
        const nextStatus = leadRow.status === 'New' ? 'Assigned' : leadRow.status;
        db.run(
          `UPDATE leads
           SET assigned_owner_id = ?, assigned_owner_name = ?, team = ?,
               assignment_date = ?, assigned_by = ?, status = ?, updated_at = ?, modified_by = ?
           WHERE lead_id = ?`,
          targetOwner.id,
          targetOwner.name,
          targetOwner.team,
          nowIso,
          `${req.actor.name} (Manual)`,
          nextStatus,
          nowIso,
          req.actor.name,
          leadId,
        );

        // Resolve any open No owner available / Assignment failure exceptions
        db.run(
          `UPDATE exceptions
           SET status = 'Resolved', resolution = ?, resolved_at = ?
           WHERE lead_id = ? AND exception_type IN ('No owner available', 'Assignment failure') AND status != 'Resolved'`,
          `Manually assigned to ${targetOwner.name} by ${req.actor.name}.`,
          nowIso,
          leadId,
        );

        const openExcCount =
          db.get<{ cnt: number }>(
            "SELECT COUNT(*) as cnt FROM exceptions WHERE lead_id = ? AND status != 'Resolved'",
            leadId,
          )?.cnt ?? 0;
        db.run('UPDATE leads SET exception_flag = ? WHERE lead_id = ?', openExcCount > 0 ? 1 : 0, leadId);

        db.run(
          `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
           VALUES (?, ?, ?, 'Lead User', 'New Lead', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
          leadId,
          targetOwner.id,
          targetOwner.name,
          `Lead Reassigned to You: ${leadId}`,
          `Lead "${leadRow.lead_name}" (${leadRow.company}) was assigned to you by ${req.actor.name}.${reason ? ` Note: ${reason}` : ''}`,
          leadRow.sla_due_at,
          nowIso,
        );

        db.run(
          `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          leadId,
          req.actor.name,
          req.actor.role,
          `Reassigned to ${targetOwner.name}`,
          `Previous owner: ${leadRow.assigned_owner_name ?? 'Unassigned'} -> ${targetOwner.name} (${targetOwner.team}).${reason ? ` Reason: ${reason}` : ''}`,
          nowIso,
        );
      });

      const updated = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId)!;
      return { lead: hydrateLead(updated, config, now) };
    },
  );

  // Manual Escalation along Owner -> Team Lead -> Department Manager (PDF Section 8)
  app.post(
    '/api/leads/:leadId/escalate',
    { preHandler: [requirePermission('escalation:manage')] },
    async (req, reply) => {
      const { leadId } = req.params as { leadId: string };
      const { reason } = (req.body ?? {}) as { reason?: string };

      const leadRow = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId);
      if (!leadRow) return reply.code(404).send({ error: `Lead ${leadId} not found.` });

      const now = new Date();
      const nowIso = now.toISOString();
      const config = loadSystemConfig(db);
      const nextLevel = Math.min(2, leadRow.escalation_level + 1);
      const targetRole = nextLevel >= 2 ? 'Management' : 'Team Lead';
      const targetUser = db.get<{ id: string; name: string }>(
        'SELECT id, name FROM users WHERE role = ? LIMIT 1',
        targetRole,
      );

      db.transaction(() => {
        db.run(
          'UPDATE leads SET escalation_level = ?, exception_flag = 1, updated_at = ?, modified_by = ? WHERE lead_id = ?',
          nextLevel,
          nowIso,
          req.actor.name,
          leadId,
        );

        const openSlaExc = db.get<{ exception_id: string }>(
          "SELECT exception_id FROM exceptions WHERE lead_id = ? AND exception_type = 'SLA breach' AND status != 'Resolved'",
          leadId,
        );
        if (openSlaExc) {
          db.run(
            "UPDATE exceptions SET status = 'Escalated', severity = 'Critical' WHERE exception_id = ?",
            openSlaExc.exception_id,
          );
        } else {
          const excId = db.nextSequence('EXC');
          db.run(
            `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, details)
             VALUES (?, ?, 'SLA breach', 'Critical', ?, ?, ?, 'Escalated', ?)`,
            excId,
            leadId,
            targetUser?.id ?? null,
            targetUser?.name ?? targetRole,
            nowIso,
            reason || `Escalated to ${targetRole} (Level ${nextLevel}) by ${req.actor.name}.`,
          );
        }

        if (targetUser) {
          db.run(
            `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
             VALUES (?, ?, ?, ?, 'Escalation', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
            leadId,
            targetUser.id,
            targetUser.name,
            targetRole,
            `Escalation L${nextLevel}: ${leadId} (${leadRow.company})`,
            `Lead "${leadRow.lead_name}" escalated to ${targetRole} (${targetUser.name}) by ${req.actor.name}.${reason ? ` Reason: ${reason}` : ''}`,
            leadRow.sla_due_at,
            nowIso,
          );
        }

        db.run(
          `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          leadId,
          req.actor.name,
          req.actor.role,
          `Escalated to ${targetRole} (Level ${nextLevel})`,
          reason || `Manual escalation executed along Owner -> Team Lead -> Department Manager chain.`,
          nowIso,
        );
      });

      const updated = db.get<LeadDbRow>('SELECT * FROM leads WHERE lead_id = ?', leadId)!;
      return { lead: hydrateLead(updated, config, now) };
    },
  );
}
