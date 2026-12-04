import {
  TERMINAL_STATUSES,
  type AgeingCategory,
  type LeadStatus,
  type SlaStatus,
  type SystemConfig,
} from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';

export const DEFAULT_CONFIG: SystemConfig = {
  sla_default_business_hours: 8,
  sla_approaching_threshold_hours: 4,
  sla_escalation_overdue_hours: 4,
  business_hour_start: 9,
  business_hour_end: 17,
  load_balancing_strategy: 'workload_round_robin',
};

export function loadSystemConfig(db: Database): SystemConfig {
  const rows = db.all<{ key: string; value: string }>('SELECT key, value FROM system_config');
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    sla_default_business_hours: Number(map.get('sla_default_business_hours') ?? DEFAULT_CONFIG.sla_default_business_hours),
    sla_approaching_threshold_hours: Number(map.get('sla_approaching_threshold_hours') ?? DEFAULT_CONFIG.sla_approaching_threshold_hours),
    sla_escalation_overdue_hours: Number(map.get('sla_escalation_overdue_hours') ?? DEFAULT_CONFIG.sla_escalation_overdue_hours),
    business_hour_start: Number(map.get('business_hour_start') ?? DEFAULT_CONFIG.business_hour_start),
    business_hour_end: Number(map.get('business_hour_end') ?? DEFAULT_CONFIG.business_hour_end),
    load_balancing_strategy:
      (map.get('load_balancing_strategy') as SystemConfig['load_balancing_strategy']) ??
      DEFAULT_CONFIG.load_balancing_strategy,
  };
}

function isWeekendUTC(d: Date): boolean {
  const day = d.getUTCDay();
  return day === 0 || day === 6;
}

/**
 * Adds N business hours (Mon–Fri, businessStart..businessEnd UTC) to a start timestamp.
 * Matches Proposal Section 10 Example:
 * Monday 09:00 + 8 business hours = Monday 17:00.
 */
export function addBusinessHours(
  startInput: Date | string,
  businessHours: number,
  businessStart = 9,
  businessEnd = 17,
): Date {
  const cur = new Date(typeof startInput === 'string' ? startInput : startInput.getTime());
  if (businessHours <= 0) return cur;

  let remainingMs = businessHours * 3600_000;

  // Advance cursor to the next business window if starting outside business hours
  const snapToBusinessWindow = (dt: Date): void => {
    while (isWeekendUTC(dt)) {
      dt.setUTCDate(dt.getUTCDate() + 1);
      dt.setUTCHours(businessStart, 0, 0, 0);
    }
    const hourFloat = dt.getUTCHours() + dt.getUTCMinutes() / 60 + dt.getUTCSeconds() / 3600;
    if (hourFloat < businessStart) {
      dt.setUTCHours(businessStart, 0, 0, 0);
    } else if (hourFloat >= businessEnd) {
      dt.setUTCDate(dt.getUTCDate() + 1);
      dt.setUTCHours(businessStart, 0, 0, 0);
      while (isWeekendUTC(dt)) {
        dt.setUTCDate(dt.getUTCDate() + 1);
      }
    }
  };

  snapToBusinessWindow(cur);

  while (remainingMs > 0) {
    const endOfDay = new Date(cur.getTime());
    endOfDay.setUTCHours(businessEnd, 0, 0, 0);
    const availableTodayMs = endOfDay.getTime() - cur.getTime();

    if (remainingMs <= availableTodayMs) {
      cur.setTime(cur.getTime() + remainingMs);
      remainingMs = 0;
    } else {
      remainingMs -= availableTodayMs;
      cur.setUTCDate(cur.getUTCDate() + 1);
      cur.setUTCHours(businessStart, 0, 0, 0);
      while (isWeekendUTC(cur)) {
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }
  }

  return cur;
}

/**
 * Calculates signed business hours between `from` and `to`.
 * Positive if `to > from` (time remaining), negative if `to < from` (overdue).
 */
export function businessHoursBetween(
  fromInput: Date | string,
  toInput: Date | string,
  businessStart = 9,
  businessEnd = 17,
): number {
  const a = new Date(typeof fromInput === 'string' ? fromInput : fromInput.getTime());
  const b = new Date(typeof toInput === 'string' ? toInput : toInput.getTime());

  if (a.getTime() === b.getTime()) return 0;

  const sign = b.getTime() >= a.getTime() ? 1 : -1;
  const start = sign === 1 ? new Date(a.getTime()) : new Date(b.getTime());
  const end = sign === 1 ? new Date(b.getTime()) : new Date(a.getTime());

  let totalMs = 0;
  const cursor = new Date(start.getTime());

  // Cap loop safely for extreme date spans (> 365 days falls back to fast arithmetic)
  const diffDays = (end.getTime() - start.getTime()) / 86_400_000;
  if (diffDays > 365) {
    return sign * Math.round(diffDays * (5 / 7) * (businessEnd - businessStart) * 10) / 10;
  }

  while (cursor.getTime() < end.getTime()) {
    if (!isWeekendUTC(cursor)) {
      const winStart = new Date(cursor.getTime());
      winStart.setUTCHours(businessStart, 0, 0, 0);
      const winEnd = new Date(cursor.getTime());
      winEnd.setUTCHours(businessEnd, 0, 0, 0);

      const segStart = Math.max(cursor.getTime(), winStart.getTime());
      const segEnd = Math.min(end.getTime(), winEnd.getTime());
      if (segEnd > segStart) {
        totalMs += segEnd - segStart;
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    cursor.setUTCHours(0, 0, 0, 0);
  }

  return sign * Math.round((totalMs / 3600_000) * 100) / 100;
}

export function computeAgeing(createdAt: string, now = new Date()): {
  ageing_hours: number;
  ageing_category: AgeingCategory;
} {
  const createdMs = new Date(createdAt).getTime();
  const hours = Math.max(0, Math.round(((now.getTime() - createdMs) / 3600_000) * 10) / 10);
  const days = hours / 24;

  let ageing_category: AgeingCategory;
  if (days < 1) {
    ageing_category = '< 1 day';
  } else if (days <= 2) {
    ageing_category = '1–2 days';
  } else if (days <= 5) {
    ageing_category = '3–5 days';
  } else {
    ageing_category = '> 5 days';
  }

  return { ageing_hours: hours, ageing_category };
}

export function computeLiveSla(
  lead: {
    status: LeadStatus;
    sla_due_at: string | null;
    first_response_at?: string | null;
    completion_at: string | null;
    created_at: string;
  },
  config: SystemConfig,
  now = new Date(),
): {
  sla_status: SlaStatus;
  sla_remaining_business_hours: number;
} {
  if (!lead.sla_due_at) {
    return {
      sla_status: lead.status === 'Validation Failed' || lead.status === 'Duplicate Review' ? 'Paused' : 'On Track',
      sla_remaining_business_hours: config.sla_default_business_hours,
    };
  }

  if ((TERMINAL_STATUSES as readonly string[]).includes(lead.status)) {
    const endRef = lead.first_response_at
      ? new Date(lead.first_response_at)
      : lead.completion_at
        ? new Date(lead.completion_at)
        : now;
    const rem = businessHoursBetween(endRef, lead.sla_due_at, config.business_hour_start, config.business_hour_end);
    return {
      sla_status: rem >= 0 ? 'Met' : 'Breached',
      sla_remaining_business_hours: rem,
    };
  }

  // If owner logged First Response before SLA deadline and lead is actively being worked/qualified, initial SLA is On Track (Met)
  if (
    lead.first_response_at &&
    ['In Progress', 'Waiting for Customer', 'Qualified'].includes(lead.status)
  ) {
    const respRem = businessHoursBetween(
      lead.first_response_at,
      lead.sla_due_at,
      config.business_hour_start,
      config.business_hour_end,
    );
    if (respRem >= 0) {
      return { sla_status: 'On Track', sla_remaining_business_hours: respRem };
    }
  }

  const remaining = businessHoursBetween(now, lead.sla_due_at, config.business_hour_start, config.business_hour_end);
  if (remaining <= 0) {
    return { sla_status: 'Breached', sla_remaining_business_hours: remaining };
  }
  if (remaining <= config.sla_approaching_threshold_hours) {
    return { sla_status: 'Approaching SLA', sla_remaining_business_hours: remaining };
  }
  return { sla_status: 'On Track', sla_remaining_business_hours: remaining };
}

export interface SlaSweepSummary {
  checked: number;
  approachingTriggered: number;
  breachedTriggered: number;
  escalatedTriggered: number;
  timestamp: string;
}

/**
 * Automated SLA & Escalation Monitoring Engine (PDF Sections 8 & 10).
 * Continuously evaluates active leads, updates SLA status, dispatches Approaching/Breach
 * notifications, creates SLA exceptions, and escalates repeatedly overdue leads:
 * Owner (0) -> Team Lead (1) -> Department Manager (2).
 */
export function runSlaSweep(db: Database, now = new Date()): SlaSweepSummary {
  const config = loadSystemConfig(db);
  const nowIso = now.toISOString();

  const teamLead = db.get<{ id: string; name: string }>(
    "SELECT id, name FROM users WHERE role = 'Team Lead' LIMIT 1",
  );
  const manager = db.get<{ id: string; name: string }>(
    "SELECT id, name FROM users WHERE role = 'Management' LIMIT 1",
  );

  const activeLeads = db.all<{
    lead_id: string;
    lead_name: string;
    company: string;
    status: LeadStatus;
    sla_status: SlaStatus;
    sla_due_at: string | null;
    first_response_at: string | null;
    completion_at: string | null;
    created_at: string;
    assigned_owner_id: string | null;
    assigned_owner_name: string | null;
    escalation_level: number;
  }>(
    `SELECT lead_id, lead_name, company, status, sla_status, sla_due_at, first_response_at, completion_at, created_at,
            assigned_owner_id, assigned_owner_name, escalation_level
     FROM leads
     WHERE status NOT IN ('Converted', 'Closed', 'Rejected', 'Validation Failed', 'Duplicate Review')
       AND sla_due_at IS NOT NULL`,
  );

  let approachingTriggered = 0;
  let breachedTriggered = 0;
  let escalatedTriggered = 0;

  db.transaction(() => {
    for (const lead of activeLeads) {
      const { sla_status, sla_remaining_business_hours } = computeLiveSla(lead, config, now);

      if (sla_status !== lead.sla_status) {
        db.run('UPDATE leads SET sla_status = ?, updated_at = ? WHERE lead_id = ?', sla_status, nowIso, lead.lead_id);
      }

      // Approaching SLA transition
      if (sla_status === 'Approaching SLA') {
        const alreadyAlerted = db.get<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM notifications WHERE lead_id = ? AND type = 'Approaching SLA'",
          lead.lead_id,
        );
        if (!alreadyAlerted || alreadyAlerted.cnt === 0) {
          approachingTriggered++;
          const recipientId = lead.assigned_owner_id ?? teamLead?.id ?? 'usr-tl-1';
          const recipientName = lead.assigned_owner_name ?? teamLead?.name ?? 'Team Lead';
          db.run(
            `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
             VALUES (?, ?, ?, 'Lead User', 'Approaching SLA', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
            lead.lead_id,
            recipientId,
            recipientName,
            `SLA Approaching: ${lead.lead_id} (${lead.company})`,
            `Lead "${lead.lead_name}" has ${Math.max(0.1, sla_remaining_business_hours).toFixed(1)} business hours remaining before SLA due time.`,
            lead.sla_due_at,
            nowIso,
          );
          db.run(
            `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
             VALUES (?, 'SLA Monitor', 'System', 'SLA approaching', ?, ?)`,
            lead.lead_id,
            `Reminder sent to ${recipientName} (${sla_remaining_business_hours.toFixed(1)}h business hours remaining).`,
            nowIso,
          );
        }
      }

      // SLA Breached transition
      if (sla_status === 'Breached') {
        const existingBreachExc = db.get<{ exception_id: string }>(
          "SELECT exception_id FROM exceptions WHERE lead_id = ? AND exception_type = 'SLA breach' AND status != 'Resolved'",
          lead.lead_id,
        );

        if (!existingBreachExc) {
          breachedTriggered++;
          const excId = db.nextSequence('EXC');
          const ownerId = lead.assigned_owner_id ?? teamLead?.id ?? 'usr-tl-1';
          const ownerName = lead.assigned_owner_name ?? teamLead?.name ?? 'Team Lead';

          db.run(
            `INSERT INTO exceptions (exception_id, lead_id, exception_type, severity, owner_id, owner_name, created_at, status, details)
             VALUES (?, ?, 'SLA breach', 'High', ?, ?, ?, 'Open', ?)`,
            excId,
            lead.lead_id,
            ownerId,
            ownerName,
            nowIso,
            `SLA breached by ${Math.abs(sla_remaining_business_hours).toFixed(1)} business hours (Due: ${lead.sla_due_at}).`,
          );

          db.run(
            'UPDATE leads SET exception_flag = 1, escalation_level = MAX(escalation_level, 1), updated_at = ? WHERE lead_id = ?',
            nowIso,
            lead.lead_id,
          );

          // Notify Owner
          if (lead.assigned_owner_id) {
            db.run(
              `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
               VALUES (?, ?, ?, 'Lead User', 'SLA Breached', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
              lead.lead_id,
              lead.assigned_owner_id,
              lead.assigned_owner_name ?? 'Owner',
              `SLA Breached: ${lead.lead_id} (${lead.company})`,
              `Lead "${lead.lead_name}" has exceeded its SLA deadline. Exception ${excId} created and Team Lead notified.`,
              lead.sla_due_at,
              nowIso,
            );
          }

          // Notify Team Lead
          if (teamLead) {
            db.run(
              `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
               VALUES (?, ?, ?, 'Team Lead', 'SLA Breached', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
              lead.lead_id,
              teamLead.id,
              teamLead.name,
              `Team SLA Breach: ${lead.lead_id} (${lead.company})`,
              `Assigned owner ${lead.assigned_owner_name ?? 'Unassigned'} breached SLA on "${lead.lead_name}". Exception ${excId} opened.`,
              lead.sla_due_at,
              nowIso,
            );
          }

          db.run(
            `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
             VALUES (?, 'SLA Monitor', 'System', 'SLA breached', ?, ?)`,
            lead.lead_id,
            `Marked SLA as Breached; created exception ${excId}; notified owner and Team Lead.`,
            nowIso,
          );
        }

        // Level 2 Escalation to Department Manager when overdue exceeds escalation threshold
        const overdueHours = Math.abs(sla_remaining_business_hours);
        if (overdueHours >= config.sla_escalation_overdue_hours && lead.escalation_level < 2 && manager) {
          escalatedTriggered++;
          db.run('UPDATE leads SET escalation_level = 2, updated_at = ? WHERE lead_id = ?', nowIso, lead.lead_id);
          db.run(
            "UPDATE exceptions SET status = 'Escalated', severity = 'Critical' WHERE lead_id = ? AND exception_type = 'SLA breach' AND status != 'Resolved'",
            lead.lead_id,
          );
          db.run(
            `INSERT INTO notifications (lead_id, recipient_id, recipient_name, recipient_role, type, title, message, sla_due_at, channels, is_read, created_at)
             VALUES (?, ?, ?, 'Management', 'Escalation', ?, ?, ?, '["In-App","Email","Teams"]', 0, ?)`,
            lead.lead_id,
            manager.id,
            manager.name,
            `Management Escalation (L2): ${lead.lead_id}`,
            `Lead "${lead.lead_name}" (${lead.company}) is overdue by ${overdueHours.toFixed(1)} business hours. Escalated Owner -> Team Lead -> Department Manager.`,
            lead.sla_due_at,
            nowIso,
          );
          db.run(
            `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
             VALUES (?, 'Escalation Flow', 'System', 'Escalated to Department Manager', ?, ?)`,
            lead.lead_id,
            `Repeated overdue breach (${overdueHours.toFixed(1)}h overdue). Escalation chain: Owner -> Team Lead -> ${manager.name}.`,
            nowIso,
          );
        }
      }
    }
  });

  return {
    checked: activeLeads.length,
    approachingTriggered,
    breachedTriggered,
    escalatedTriggered,
    timestamp: nowIso,
  };
}
