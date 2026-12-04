import type { HttpApp } from '../http/router.ts';
import { ROLE_PERMISSIONS } from '../../../shared/types.ts';
import type { Database } from '../db/connection.ts';

export function registerAuthRoutes(app: HttpApp, db: Database): void {
  app.get('/api/auth/me', async (req) => {
    const unread = db.get<{ cnt: number }>(
      'SELECT COUNT(*) as cnt FROM notifications WHERE recipient_id = ? AND is_read = 0',
      req.actor.id,
    )?.cnt ?? 0;

    return {
      actor: req.actor,
      unreadNotifications: unread,
    };
  });

  app.get('/api/auth/users', async () => {
    const users = db.all<Record<string, unknown>>(
      `SELECT u.id, u.name, u.email, u.role, u.team, u.region, u.specialty,
              u.is_available, u.max_capacity, u.last_assigned_at,
              COUNT(l.id) AS active_leads
       FROM users u
       LEFT JOIN leads l
         ON l.assigned_owner_id = u.id
        AND l.status IN ('New', 'Assigned', 'In Progress', 'Waiting for Customer', 'Qualified')
       GROUP BY u.id
       ORDER BY
         CASE u.role
           WHEN 'Administrator' THEN 1
           WHEN 'Management' THEN 2
           WHEN 'Team Lead' THEN 3
           WHEN 'Lead Reviewer' THEN 4
           ELSE 5
         END, u.name ASC`,
    );

    return {
      users: users.map((u) => ({
        ...u,
        is_available: Boolean(u.is_available),
        active_leads: Number(u.active_leads ?? 0),
        permissions: ROLE_PERMISSIONS[u.role as keyof typeof ROLE_PERMISSIONS] ?? [],
      })),
    };
  });
}
