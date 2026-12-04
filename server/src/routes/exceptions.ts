import type { HttpApp } from '../http/router.ts';
import { EXCEPTION_STATUSES, type ExceptionStatus } from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { hydrateException } from '../engine/leadMapper.ts';
import { requirePermission } from '../middleware/rbac.ts';

export function registerExceptionRoutes(app: HttpApp, db: Database): void {
  app.get('/api/exceptions', async (req) => {
    const q = req.query as Record<string, string | undefined>;
    const conditions: string[] = [];
    const params: string[] = [];

    if (q.status && q.status !== 'All') {
      conditions.push('e.status = ?');
      params.push(q.status);
    }
    if (q.type && q.type !== 'All') {
      conditions.push('e.exception_type = ?');
      params.push(q.type);
    }
    if (q.severity && q.severity !== 'All') {
      conditions.push('e.severity = ?');
      params.push(q.severity);
    }
    if (q.search && q.search.trim()) {
      const like = `%${q.search.trim().toLowerCase()}%`;
      conditions.push(
        '(LOWER(e.exception_id) LIKE ? OR LOWER(e.lead_id) LIKE ? OR LOWER(e.exception_type) LIKE ? OR LOWER(l.company) LIKE ?)',
      );
      params.push(like, like, like, like);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.all(
      `SELECT e.*, l.lead_name, l.company
       FROM exceptions e
       LEFT JOIN leads l ON l.lead_id = e.lead_id
       ${where}
       ORDER BY
         CASE e.status WHEN 'Escalated' THEN 1 WHEN 'Open' THEN 2 WHEN 'In Review' THEN 3 ELSE 4 END,
         e.created_at DESC`,
      ...params,
    );

    const summary = db.get<{
      total: number;
      open: number;
      escalated: number;
      resolved: number;
      critical_high: number;
    }>(
      `SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN status IN ('Open', 'In Review') THEN 1 ELSE 0 END) AS open,
        SUM(CASE WHEN status = 'Escalated' THEN 1 ELSE 0 END) AS escalated,
        SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved,
        SUM(CASE WHEN status != 'Resolved' AND severity IN ('Critical', 'High') THEN 1 ELSE 0 END) AS critical_high
       FROM exceptions`,
    );

    return {
      exceptions: rows.map(hydrateException),
      summary: {
        total: Number(summary?.total ?? 0),
        open: Number(summary?.open ?? 0),
        escalated: Number(summary?.escalated ?? 0),
        resolved: Number(summary?.resolved ?? 0),
        criticalHigh: Number(summary?.critical_high ?? 0),
      },
    };
  });

  app.patch(
    '/api/exceptions/:exceptionId',
    { preHandler: [requirePermission('exception:resolve')] },
    async (req, reply) => {
      const { exceptionId } = req.params as { exceptionId: string };
      const body = (req.body ?? {}) as { status?: ExceptionStatus; resolution?: string };

      const existing = db.get<{
        exception_id: string;
        lead_id: string;
        exception_type: string;
        status: string;
      }>('SELECT * FROM exceptions WHERE exception_id = ?', exceptionId);
      if (!existing) return reply.code(404).send({ error: `Exception ${exceptionId} not found.` });

      if (body.status && !(EXCEPTION_STATUSES as readonly string[]).includes(body.status)) {
        return reply.code(400).send({ error: `Invalid exception status: ${body.status}` });
      }

      const nowIso = new Date().toISOString();
      const nextStatus = body.status ?? (existing.status as ExceptionStatus);
      const resolvedAt = nextStatus === 'Resolved' ? nowIso : null;

      db.transaction(() => {
        db.run(
          `UPDATE exceptions
           SET status = ?, resolution = COALESCE(?, resolution), resolved_at = COALESCE(?, resolved_at)
           WHERE exception_id = ?`,
          nextStatus,
          body.resolution ?? null,
          resolvedAt,
          exceptionId,
        );

        const openCnt =
          db.get<{ cnt: number }>(
            "SELECT COUNT(*) as cnt FROM exceptions WHERE lead_id = ? AND status != 'Resolved'",
            existing.lead_id,
          )?.cnt ?? 0;

        db.run(
          'UPDATE leads SET exception_flag = ?, updated_at = ?, modified_by = ? WHERE lead_id = ?',
          openCnt > 0 ? 1 : 0,
          nowIso,
          req.actor.name,
          existing.lead_id,
        );

        db.run(
          `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          existing.lead_id,
          req.actor.name,
          req.actor.role,
          `Exception ${exceptionId} marked ${nextStatus}`,
          `${existing.exception_type}${body.resolution ? ` — Resolution: ${body.resolution}` : ''}`,
          nowIso,
        );
      });

      const updated = db.get(
        `SELECT e.*, l.lead_name, l.company FROM exceptions e LEFT JOIN leads l ON l.lead_id = e.lead_id WHERE e.exception_id = ?`,
        exceptionId,
      )!;
      return { exception: hydrateException(updated) };
    },
  );
}
