import type { HttpApp } from '../http/router.ts';
import type { Database } from '../db/connection.ts';
import { requirePermission } from '../middleware/rbac.ts';

export function registerAuditRoutes(app: HttpApp, db: Database): void {
  app.get(
    '/api/audit',
    { preHandler: [requirePermission('audit:view')] },
    async (req) => {
      const q = req.query as {
        lead_id?: string;
        actor?: string;
        search?: string;
        limit?: string;
        format?: string;
      };
      const conditions: string[] = [];
      const params: (string | number)[] = [];

      if (q.lead_id && q.lead_id.trim()) {
        conditions.push('LOWER(lead_id) LIKE ?');
        params.push(`%${q.lead_id.trim().toLowerCase()}%`);
      }
      if (q.actor && q.actor !== 'All') {
        conditions.push('actor = ?');
        params.push(q.actor);
      }
      if (q.search && q.search.trim()) {
        const like = `%${q.search.trim().toLowerCase()}%`;
        conditions.push('(LOWER(lead_id) LIKE ? OR LOWER(actor) LIKE ? OR LOWER(action) LIKE ? OR LOWER(details) LIKE ?)');
        params.push(like, like, like, like);
      }

      const limit = Math.min(500, Math.max(10, Number(q.limit ?? 150)));
      const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
      const logs = db.all<Record<string, unknown>>(
        `SELECT * FROM audit_logs ${where} ORDER BY created_at DESC, id DESC LIMIT ?`,
        ...params,
        limit,
      );

      if (q.format === 'csv') {
        const cols = ['created_at', 'lead_id', 'actor', 'actor_role', 'action', 'details'];
        const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const csv = [cols.join(','), ...logs.map((r) => cols.map((c) => escape(r[c])).join(','))].join('\n');
        return { csv, total: logs.length };
      }

      const actors = db
        .all<{ actor: string }>('SELECT DISTINCT actor FROM audit_logs ORDER BY actor ASC')
        .map((r) => r.actor);

      return { logs, actors, total: logs.length };
    },
  );
}
