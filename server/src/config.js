import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // No .env file: defaults and real environment variables apply.
}
const env = process.env;

export const config = {
  port: Number(env.PORT || 4000),
  databaseUrl: env.DATABASE_URL || '',
  // off | require | verify. Remote hosts default to an encrypted connection.
  databaseSsl: env.DATABASE_SSL || '',
  databaseCaFile: env.DATABASE_CA_FILE || '',
  production: env.NODE_ENV === 'production',
  // Demo mode allows one-click sign-in and the timeline controls.
  demoMode: env.DEMO_MODE !== 'false',
  demoPassword: env.DEMO_PASSWORD || 'aog-demo-2027',
  // auto | live | off
  aiMode: env.AI_MODE || 'auto',
  aiModel: env.AI_MODEL || 'claude-opus-5-6',
};
