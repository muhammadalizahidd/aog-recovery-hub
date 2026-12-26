import { config } from './config.js';
import { openDb } from './db.js';
import { ensureSeeded } from './seed.js';
import { createApp } from './app.js';
import { aiStatus } from './ai.js';

let db;
try {
  db = await openDb({ dir: config.dataDir });
} catch (e) {
  if (config.databaseUrl) {
    console.error(`Could not open the database in DATABASE_URL: ${e.message || e.code}`);
    console.error('To keep the data in a local folder instead, leave DATABASE_URL empty in .env.');
  } else console.error(`Could not open the data folder ${config.dataDir}: ${e.message}`);
  process.exit(1);
}
await ensureSeeded(db);
const server = createApp(db).listen(config.port, (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. The app may already be running: http://localhost:${config.port}`);
    db.close().finally(() => process.exit(1));
    return;
  }
  if (err) throw err;
  console.log(`AOG Recovery: http://localhost:${config.port}`);
  console.log(db.kind === 'file' ? `Saving to ${config.dataDir}.` : 'Saving to the PostgreSQL server in DATABASE_URL.');
  console.log(aiStatus.live ? `AI is live (${aiStatus.model}).` : 'AI is off. Notes are read and updates drafted with fixed templates.');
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
