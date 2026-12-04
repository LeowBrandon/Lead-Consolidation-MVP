import type { HttpApp } from '../http/router.ts';
import {
  ACTIVE_OPEN_STATUSES,
  AGEING_CATEGORIES,
  TERMINAL_STATUSES,
  type AgeingCategory,
  type ManagementAnalytics,
  type OperationalSummary,
} from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { hydrateLead, type LeadDbRow } from '../engine/leadMapper.ts';
import { loadSystemConfig } from '../engine/sla.ts';
import { hasPermission, requirePermission } from '../middleware/rbac.ts';

export function registerDashboardRoutes(app: HttpApp, db: Database): void {
  // Operational Workspace Queue Counts (PDF Section 12 — exact 6 views)
  app.get('/api/dashboard/operational', async (req) => {
    const config = loadSystemConfig(db);
    const now = new Date();

    const isScopedUser = req.actor.role === 'Lead User' && !hasPermission(req.actor, 'lead:view_all');
    const rows = isScopedUser
      ? db.all<LeadDbRow>(
          'SELECT * FROM leads WHERE assigned_owner_id = ? OR backup_owner_id = ? OR created_by = ?',
          req.actor.id,
          req.actor.id,
          req.actor.name,
        )
      : db.all<LeadDbRow>('SELECT * FROM leads');

    const hydrated = rows.map((r) => hydrateLead(r, config, now));

    const summary: OperationalSummary = {
      myNewLeads: hydrated.filter(
        (l) =>
          (l.status === 'New' || l.status === 'Assigned') &&
          (isScopedUser ? l.assigned_owner_id === req.actor.id : true),
      ).length,
      myOverdueLeads: hydrated.filter(
        (l) =>
          l.sla_status === 'Breached' &&
          !(TERMINAL_STATUSES as readonly string[]).includes(l.status) &&
          (isScopedUser ? l.assigned_owner_id === req.actor.id : true),
      ).length,
      approachingSla: hydrated.filter(
        (l) =>
          l.sla_status === 'Approaching SLA' &&
          !(TERMINAL_STATUSES as readonly string[]).includes(l.status),
      ).length,
      duplicateReviews: hydrated.filter((l) => l.status === 'Duplicate Review').length,
      openExceptions: hydrated.filter((l) => l.exception_flag).length,
      completedLeads: hydrated.filter((l) => (TERMINAL_STATUSES as readonly string[]).includes(l.status)).length,
      totalVisible: hydrated.length,
    };

    return summary;
  });

  // Executive Management BI Dashboard (PDF Section 13 — 8 KPIs + 6 Recommended Visuals + Interactive Slicers)
  app.get(
    '/api/dashboard/management',
    { preHandler: [requirePermission('dashboard:management')] },
    async (req) => {
      const q = req.query as Record<string, string | undefined>;
      const config = loadSystemConfig(db);
      const now = new Date();

      const conditions: string[] = [];
      const params: string[] = [];

      if (q.region && q.region !== 'All') {
        conditions.push('country_region = ?');
        params.push(q.region);
      }
      if (q.channel && q.channel !== 'All') {
        conditions.push('intake_channel = ?');
        params.push(q.channel);
      }
      if (q.product && q.product !== 'All') {
        conditions.push('product_interest = ?');
        params.push(q.product);
      }
      if (q.lead_type && q.lead_type !== 'All') {
        conditions.push('lead_type = ?');
        params.push(q.lead_type);
      }

      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const rows = db.all<LeadDbRow>(`SELECT * FROM leads ${where}`, ...params);
      const leads = rows.map((r) => hydrateLead(r, config, now));
      const totalLeads = leads.length;

      const newLeads = leads.filter((l) => l.status === 'New' || l.ageing_hours <= 24).length;
      const assignedLeads = leads.filter((l) => Boolean(l.assigned_owner_id)).length;
      const openLeads = leads.filter((l) => (ACTIVE_OPEN_STATUSES as readonly string[]).includes(l.status)).length;
      const convertedLeads = leads.filter((l) => l.status === 'Converted').length;

      // SLA compliance across all leads that have entered SLA tracking (excludes Paused validation/dup holds)
      const slaTracked = leads.filter((l) => l.sla_due_at !== null);
      const slaCompliantCount = slaTracked.filter((l) => l.sla_status !== 'Breached').length;
      const slaCompliancePct =
        slaTracked.length > 0 ? Math.round((slaCompliantCount / slaTracked.length) * 1000) / 10 : 100;

      const overdueLeads = leads.filter(
        (l) => l.sla_status === 'Breached' && !(TERMINAL_STATUSES as readonly string[]).includes(l.status),
      ).length;

      const duplicateLeads = leads.filter((l) => l.duplicate_flag || l.duplicate_of_lead_id !== null).length;
      const duplicateRatePct = totalLeads > 0 ? Math.round((duplicateLeads / totalLeads) * 1000) / 10 : 0;

      // Visual 1: Lead Volume by Source / Channel
      const sourceMap = new Map<string, { channel: string; count: number }>();
      for (const l of leads) {
        const label = l.lead_source || l.intake_channel;
        const cur = sourceMap.get(label) ?? { channel: l.intake_channel, count: 0 };
        cur.count++;
        sourceMap.set(label, cur);
      }
      const volumeBySource = [...sourceMap.entries()]
        .map(([label, val]) => ({
          label,
          channel: val.channel,
          count: val.count,
          pct: totalLeads > 0 ? Math.round((val.count / totalLeads) * 1000) / 10 : 0,
        }))
        .sort((a, b) => b.count - a.count);

      // Visual 2: Lead Volume by Owner (Workload Distribution)
      const owners = db.all<{ id: string; name: string; team: string; max_capacity: number }>(
        "SELECT id, name, team, max_capacity FROM users WHERE role IN ('Lead User', 'Team Lead') ORDER BY name",
      );
      const ownerStatsMap = new Map<
        string,
        { ownerId: string; ownerName: string; team: string; active: number; converted: number; overdue: number; total: number; capacity: number }
      >();
      for (const o of owners) {
        ownerStatsMap.set(o.id, {
          ownerId: o.id,
          ownerName: o.name,
          team: o.team,
          active: 0,
          converted: 0,
          overdue: 0,
          total: 0,
          capacity: o.max_capacity,
        });
      }
      for (const l of leads) {
        if (!l.assigned_owner_id) continue;
        const entry = ownerStatsMap.get(l.assigned_owner_id) ?? {
          ownerId: l.assigned_owner_id,
          ownerName: l.assigned_owner_name ?? 'Unknown',
          team: l.team ?? 'General',
          active: 0,
          converted: 0,
          overdue: 0,
          total: 0,
          capacity: 10,
        };
        entry.total++;
        if (l.status === 'Converted') entry.converted++;
        if ((ACTIVE_OPEN_STATUSES as readonly string[]).includes(l.status)) entry.active++;
        if (l.sla_status === 'Breached' && !(TERMINAL_STATUSES as readonly string[]).includes(l.status)) entry.overdue++;
        ownerStatsMap.set(l.assigned_owner_id, entry);
      }
      const volumeByOwner = [...ownerStatsMap.values()]
        .filter((o) => o.total > 0)
        .sort((a, b) => b.total - a.total);

      // Visual 3: Lead Ageing (4 exact buckets from PDF Page 10)
      const ageingCounts = new Map<AgeingCategory, number>(AGEING_CATEGORIES.map((c) => [c, 0]));
      for (const l of leads) {
        ageingCounts.set(l.ageing_category, (ageingCounts.get(l.ageing_category) ?? 0) + 1);
      }
      const leadAgeing = AGEING_CATEGORIES.map((category) => ({
        category,
        count: ageingCounts.get(category) ?? 0,
      }));

      // Visual 4: SLA Performance (On Track / Approaching SLA / Breached)
      const onTrack = slaTracked.filter((l) => l.sla_status === 'On Track' || l.sla_status === 'Met').length;
      const approaching = slaTracked.filter((l) => l.sla_status === 'Approaching SLA').length;
      const breached = slaTracked.filter((l) => l.sla_status === 'Breached').length;
      const slaDenom = Math.max(1, onTrack + approaching + breached);
      const slaPerformance: ManagementAnalytics['slaPerformance'] = [
        { status: 'On Track', count: onTrack, pct: Math.round((onTrack / slaDenom) * 1000) / 10 },
        { status: 'Approaching SLA', count: approaching, pct: Math.round((approaching / slaDenom) * 1000) / 10 },
        { status: 'Breached', count: breached, pct: Math.round((breached / slaDenom) * 1000) / 10 },
      ];

      // Visual 5: Lead Status Funnel (New -> Assigned -> Qualified -> Converted)
      const reachedAssigned = leads.filter((l) =>
        ['Assigned', 'In Progress', 'Waiting for Customer', 'Qualified', 'Converted', 'Closed'].includes(l.status),
      ).length;
      const reachedQualified = leads.filter((l) => ['Qualified', 'Converted'].includes(l.status)).length;
      const reachedConverted = convertedLeads;
      const funnelBase = Math.max(1, totalLeads);
      const statusFunnel = [
        { stage: 'New (Captured)', count: totalLeads, conversionPct: 100 },
        { stage: 'Assigned', count: reachedAssigned, conversionPct: Math.round((reachedAssigned / funnelBase) * 1000) / 10 },
        { stage: 'Qualified', count: reachedQualified, conversionPct: Math.round((reachedQualified / funnelBase) * 1000) / 10 },
        { stage: 'Converted', count: reachedConverted, conversionPct: Math.round((reachedConverted / funnelBase) * 1000) / 10 },
      ];

      // Visual 6: Exception Analysis (scoped to filtered lead IDs)
      const leadIdSet = new Set(leads.map((l) => l.lead_id));
      const allExceptions = db.all<{ lead_id: string; exception_type: string; status: string }>(
        'SELECT lead_id, exception_type, status FROM exceptions',
      );
      const excMap = new Map<string, { open: number; resolved: number; total: number }>();
      for (const e of allExceptions) {
        if (!leadIdSet.has(e.lead_id)) continue;
        const cur = excMap.get(e.exception_type) ?? { open: 0, resolved: 0, total: 0 };
        cur.total++;
        if (e.status === 'Resolved') cur.resolved++;
        else cur.open++;
        excMap.set(e.exception_type, cur);
      }
      const exceptionAnalysis = [...excMap.entries()]
        .map(([type, val]) => ({ type, ...val }))
        .sort((a, b) => b.total - a.total);

      const analytics: ManagementAnalytics = {
        kpis: {
          totalLeads,
          newLeads,
          assignedLeads,
          openLeads,
          convertedLeads,
          slaCompliancePct,
          overdueLeads,
          duplicateRatePct,
        },
        volumeBySource,
        volumeByOwner,
        leadAgeing,
        slaPerformance,
        statusFunnel,
        exceptionAnalysis,
      };

      return analytics;
    },
  );
}
