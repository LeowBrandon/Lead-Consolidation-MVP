import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Database } from './connection.ts';
import { seedDemoDataset } from './seed.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.resolve(__dirname, '../../data/lead_consolidation.db');

for (const suffix of ['', '-wal', '-shm']) {
  const target = `${dbPath}${suffix}`;
  if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }
}

const db = new Database(dbPath);
seedDemoDataset(db);
const count = db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM leads')?.cnt ?? 0;
console.log(`Database reset & seeded cleanly with ${count} enterprise leads at ${dbPath}`);
db.close();
