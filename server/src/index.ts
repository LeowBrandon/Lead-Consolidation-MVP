import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { runSlaSweep } from './engine/sla.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');
const dbPath = process.env.DB_PATH || path.join(repoRoot, 'server', 'data', 'lead_consolidation.db');
const publicDirPath = path.join(repoRoot, 'public');
const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? '127.0.0.1';

const { app, db } = await buildApp({
  dbPath,
  seedDemo: true,
  publicDirPath,
});

// Automated background SLA & Escalation monitor (runs every 60 seconds)
const sweepTimer = setInterval(() => {
  try {
    runSlaSweep(db);
  } catch (err) {
    console.error('[SLA Monitor] Sweep error:', err);
  }
}, 60_000);
sweepTimer.unref();

const shutdown = async () => {
  clearInterval(sweepTimer);
  await app.close();
  db.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await app.listen({ port, host });
console.log(`Lead Consolidation MVP running at http://localhost:${port}`);
