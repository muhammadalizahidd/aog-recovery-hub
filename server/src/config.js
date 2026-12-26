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
  // Used when there is no DATABASE_URL.
  dataDir: path.resolve(ROOT, env.DATA_DIR || '.data'),
  // Lets anyone who can open the page choose an account without a password.
  quickSignIn: (env.QUICK_SIGN_IN ?? env.DEMO_MODE) !== 'false',
  firstPassword: env.FIRST_PASSWORD || env.DEMO_PASSWORD || 'redbud-aog-2027',
  // auto | live | off
  aiMode: env.AI_MODE || 'auto',
  aiModel: env.AI_MODEL || 'claude-opus-5-6',
};
