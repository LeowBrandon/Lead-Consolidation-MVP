import type { HttpApp } from '../http/router.ts';
import {
  APPROVED_COUNTRIES,
  APPROVED_INDUSTRIES,
  APPROVED_LEAD_SOURCES,
  APPROVED_PRODUCTS,
  ROLE_PERMISSIONS,
  type SystemConfig,
} from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';
import { isValidSlaConfig, loadSystemConfig } from '../engine/sla.ts';
import { requirePermission } from '../middleware/rbac.ts';

export function registerAdminRoutes(app: HttpApp, db: Database): void {
  // Read configuration, rules, and vocabularies (readable for transparency; edits require admin:manage)
  app.get('/api/admin/overview', async () => {
    const config = loadSystemConfig(db);
    const rules = db.all<Record<string, unknown>>(
      'SELECT * FROM assignment_rules ORDER BY priority_order ASC, id ASC',
    );
    const users = db.all<Record<string, unknown>>(
      `SELECT u.id, u.name, u.email, u.role, u.team, u.region, u.specialty,
              u.is_available, u.max_capacity, u.last_assigned_at,
              COUNT(l.id) AS active_leads
       FROM users u
       LEFT JOIN leads l
         ON l.assigned_owner_id = u.id
        AND l.status IN ('New', 'Assigned', 'In Progress', 'Waiting for Customer', 'Qualified')
       GROUP BY u.id
       ORDER BY u.team ASC, u.name ASC`,
    );

    return {
      config,
      rules: rules.map((r) => ({ ...r, is_active: Boolean(r.is_active) })),
      users: users.map((u) => ({
        ...u,
        is_available: Boolean(u.is_available),
        active_leads: Number(u.active_leads ?? 0),
      })),
      vocabularies: {
        countries: APPROVED_COUNTRIES,
        industries: APPROVED_INDUSTRIES,
        products: APPROVED_PRODUCTS,
        leadSources: APPROVED_LEAD_SOURCES,
      },
      rbacMatrix: ROLE_PERMISSIONS,
    };
  });

  // Update System SLA & Load Balancing Config (Admin only)
  app.patch(
    '/api/admin/config',
    { preHandler: [requirePermission('admin:manage')] },
    async (req, reply) => {
      const body = (req.body ?? {}) as Partial<SystemConfig>;
      const allowedKeys: Array<keyof SystemConfig> = [
        'sla_default_business_hours',
        'sla_approaching_threshold_hours',
        'sla_escalation_overdue_hours',
        'business_hour_start',
        'business_hour_end',
        'load_balancing_strategy',
      ];
      const proposed = { ...loadSystemConfig(db) };
      for (const key of allowedKeys) {
        if (body[key] !== undefined) Object.assign(proposed, { [key]: body[key] });
      }
      if (!isValidSlaConfig(proposed)) {
        return reply.code(400).send({
          error: 'Invalid SLA or assignment configuration. Use a valid UTC business window and positive SLA target up to 80 hours.',
        });
      }
      const nowIso = new Date().toISOString();

      db.transaction(() => {
        for (const key of allowedKeys) {
          db.run('INSERT OR REPLACE INTO system_config (key, value) VALUES (?, ?)', key, String(proposed[key]));
        }
        db.run(
          `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
           VALUES (NULL, ?, ?, 'Configuration updated', ?, ?)`,
          req.actor.name,
          req.actor.role,
          `Updated system configuration: ${JSON.stringify(body)}`,
          nowIso,
        );
      });

      return { config: loadSystemConfig(db) };
    },
  );

  // Create Assignment Rule (Admin only)
  app.post(
    '/api/admin/rules',
    { preHandler: [requirePermission('admin:manage')] },
    async (req, reply) => {
      const body = (req.body ?? {}) as {
        rule_name?: string;
        rule_type?: 'Region' | 'Product' | 'Lead Type';
        match_value?: string;
        target_team?: string;
        priority_order?: number;
      };
      if (!body.rule_name || !body.rule_type || !body.match_value || !body.target_team) {
        return reply.code(400).send({ error: 'rule_name, rule_type, match_value, and target_team are required.' });
      }
      const res = db.run(
        `INSERT INTO assignment_rules (rule_name, rule_type, match_value, target_team, priority_order, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`,
        body.rule_name,
        body.rule_type,
        body.match_value,
        body.target_team,
        body.priority_order ?? 10,
      );
      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (NULL, ?, ?, 'Assignment rule created', ?, ?)`,
        req.actor.name,
        req.actor.role,
        `${body.rule_name}: ${body.rule_type} = "${body.match_value}" -> ${body.target_team}`,
        new Date().toISOString(),
      );
      const rule = db.get('SELECT * FROM assignment_rules WHERE id = ?', res.lastInsertRowid);
      return reply.code(201).send({ rule });
    },
  );

  // Update Assignment Rule (toggle active / change team / priority)
  app.patch(
    '/api/admin/rules/:id',
    { preHandler: [requirePermission('admin:manage')] },
    async (req, reply) => {
      const { id } = req.params as { id: string };
      const body = (req.body ?? {}) as {
        is_active?: boolean;
        target_team?: string;
        priority_order?: number;
      };
      const existing = db.get('SELECT * FROM assignment_rules WHERE id = ?', Number(id));
      if (!existing) return reply.code(404).send({ error: 'Rule not found.' });

      db.run(
        `UPDATE assignment_rules
         SET is_active = COALESCE(?, is_active),
             target_team = COALESCE(?, target_team),
             priority_order = COALESCE(?, priority_order)
         WHERE id = ?`,
        body.is_active === undefined ? null : body.is_active ? 1 : 0,
        body.target_team ?? null,
        body.priority_order ?? null,
        Number(id),
      );
      const updated = db.get('SELECT * FROM assignment_rules WHERE id = ?', Number(id));
      return { rule: updated ? { ...updated, is_active: Boolean(updated.is_active) } : null };
    },
  );

  app.delete(
    '/api/admin/rules/:id',
    { preHandler: [requirePermission('admin:manage')] },
    async (req) => {
      const { id } = req.params as { id: string };
      db.run('DELETE FROM assignment_rules WHERE id = ?', Number(id));
      return { ok: true };
    },
  );

  // Update User Availability & Capacity (Admin / Team Lead)
  app.patch(
    '/api/admin/users/:userId',
    { preHandler: [requirePermission('admin:manage')] },
    async (req, reply) => {
      const { userId } = req.params as { userId: string };
      const body = (req.body ?? {}) as { is_available?: boolean; max_capacity?: number };

      const existing = db.get<{ id: string; name: string }>('SELECT id, name FROM users WHERE id = ?', userId);
      if (!existing) return reply.code(404).send({ error: 'User not found.' });

      db.run(
        `UPDATE users
         SET is_available = COALESCE(?, is_available),
             max_capacity = COALESCE(?, max_capacity)
         WHERE id = ?`,
        body.is_available === undefined ? null : body.is_available ? 1 : 0,
        body.max_capacity ?? null,
        userId,
      );

      db.run(
        `INSERT INTO audit_logs (lead_id, actor, actor_role, action, details, created_at)
         VALUES (NULL, ?, ?, 'Owner capacity updated', ?, ?)`,
        req.actor.name,
        req.actor.role,
        `Updated ${existing.name}: available=${body.is_available ?? 'unchanged'}, max_capacity=${body.max_capacity ?? 'unchanged'}.`,
        new Date().toISOString(),
      );

      const updated = db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', userId);
      return { user: updated ? { ...updated, is_available: Boolean(updated.is_available) } : null };
    },
  );
}
