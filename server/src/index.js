import { config } from './config.js';
import { openDb } from './db.js';
import { ensureSeeded } from './seed.js';
import { createApp } from './app.js';
import { aiStatus } from './ai.js';

let db;
try {
  db = await openDb();
} catch (e) {
  if (!config.databaseUrl) throw e;
  console.error(`Could not open the database in DATABASE_URL: ${e.message || e.code}`);
  console.error('To run the demo without a database, leave DATABASE_URL empty in .env.');
  process.exit(1);
}
await ensureSeeded(db);
const server = createApp(db).listen(config.port, (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. The app may already be running: http://localhost:${config.port}`);
    process.exit(1);
  }
  if (err) throw err;
  console.log(`AOG Recovery demo: http://localhost:${config.port}`);
  console.log(db.kind === 'memory' ? 'No database needed. Changes last until you stop the app.' : 'Saving to the PostgreSQL server in DATABASE_URL.');
  console.log(aiStatus.live ? `AI is live (${aiStatus.model}).` : 'AI shows saved samples.');
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(async () => {
      await db.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
