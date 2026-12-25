import { config } from './config.js';
import { openDb } from './db.js';
import { ensureSeeded, resetDemo } from './seed.js';

if (!config.databaseUrl) {
  console.log('No DATABASE_URL is set, so there is no database to change. The demo starts fresh each time.');
  process.exit(0);
}
const db = await openDb();
await ensureSeeded(db);
if (process.argv[2] === 'reset') await resetDemo(db);
console.log(process.argv[2] === 'reset' ? 'Demo data reset' : 'Database is up to date');
await db.close();
