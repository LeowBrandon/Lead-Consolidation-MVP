import type { HttpApp } from '../http/router.ts';
import type { Database } from '../db/connection.ts';
import { hydrateNotification } from '../engine/leadMapper.ts';
import { runSlaSweep } from '../engine/sla.ts';

export function registerNotificationRoutes(app: HttpApp, db: Database): void {
  app.get('/api/notifications', async (req) => {
    const q = req.query as { scope?: string; type?: string; unread_only?: string };
    const conditions: string[] = [];
    const params: (string | number)[] = [];

    // By default, Administrator & Team Lead can view all or "mine"; Lead User sees own notifications
    if (q.scope === 'mine' || req.actor.role === 'Lead User') {
      conditions.push('recipient_id = ?');
      params.push(req.actor.id);
    }
    if (q.type && q.type !== 'All') {
      conditions.push('type = ?');
      params.push(q.type);
    }
    if (q.unread_only === 'true') {
      conditions.push('is_read = 0');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db.all(
      `SELECT * FROM notifications ${where} ORDER BY created_at DESC, id DESC LIMIT 100`,
      ...params,
    );

    const unreadCount =
      db.get<{ cnt: number }>(
        req.actor.role === 'Lead User'
          ? 'SELECT COUNT(*) as cnt FROM notifications WHERE recipient_id = ? AND is_read = 0'
          : 'SELECT COUNT(*) as cnt FROM notifications WHERE is_read = 0',
        ...(req.actor.role === 'Lead User' ? [req.actor.id] : []),
      )?.cnt ?? 0;

    return {
      notifications: rows.map(hydrateNotification),
      unreadCount,
    };
  });

  app.patch('/api/notifications/:id/read', async (req) => {
    const { id } = req.params as { id: string };
    db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', Number(id));
    return { ok: true };
  });

  app.post('/api/notifications/read-all', async (req) => {
    if (req.actor.role === 'Lead User') {
      db.run('UPDATE notifications SET is_read = 1 WHERE recipient_id = ?', req.actor.id);
    } else {
      db.run('UPDATE notifications SET is_read = 1');
    }
    return { ok: true };
  });

  // On-demand SLA Monitoring & Escalation Sweep (PDF Sections 8 & 10)
  app.post('/api/sla/sweep', async () => {
    return runSlaSweep(db, new Date());
  });
}
