import { config } from './config.js';
import { openDb } from './db.js';
import { ensureSeeded, restoreSample } from './seed.js';

const db = await openDb({ dir: config.dataDir });
await ensureSeeded(db);
if (process.argv[2] === 'reset') await restoreSample(db);
console.log(process.argv[2] === 'reset' ? 'Sample data restored' : 'Database is up to date');
await db.close();
