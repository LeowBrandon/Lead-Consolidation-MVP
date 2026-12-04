import { Database } from './db/connection.ts';
import { seedCoreReferenceData, seedDemoDataset } from './db/seed.ts';
import { HttpApp } from './http/router.ts';
import { resolveActor } from './middleware/rbac.ts';
import { registerAdminRoutes } from './routes/admin.ts';
import { registerAuditRoutes } from './routes/audit.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerDashboardRoutes } from './routes/dashboard.ts';
import { registerDuplicateRoutes } from './routes/duplicates.ts';
import { registerExceptionRoutes } from './routes/exceptions.ts';
import { registerIntakeRoutes } from './routes/intake.ts';
import { registerLeadRoutes } from './routes/leads.ts';
import { registerNotificationRoutes } from './routes/notifications.ts';

export interface BuildAppOptions {
  dbPath?: string;
  seedDemo?: boolean;
  publicDirPath?: string;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<{ app: HttpApp; db: Database }> {
  const dbPath = options.dbPath ?? ':memory:';
  const db = new Database(dbPath);

  if (options.seedDemo) {
    seedDemoDataset(db);
  } else {
    seedCoreReferenceData(db);
  }

  const app = new HttpApp();

  // Attach resolved RBAC actor on every API request
  app.addHook('onRequest', (req) => {
    req.actor = resolveActor(db, req);
  });

  // Health & telemetry endpoint
  app.get('/api/health', () => ({
    status: 'ok',
    service: 'lead-consolidation-mvp',
    runtime: `Node.js ${process.version} (native SQLite + native TypeScript, 0 external deps)`,
    timestamp: new Date().toISOString(),
  }));

  registerAuthRoutes(app, db);
  registerIntakeRoutes(app, db);
  registerLeadRoutes(app, db);
  registerDuplicateRoutes(app, db);
  registerExceptionRoutes(app, db);
  registerDashboardRoutes(app, db);
  registerNotificationRoutes(app, db);
  registerAuditRoutes(app, db);
  registerAdminRoutes(app, db);

  if (options.publicDirPath) {
    app.setStaticDir(options.publicDirPath);
  }

  return { app, db };
}
