// Stand-ins for the Node modules that server/src imports. See README.md in this folder.
import { Buffer } from 'buffer/';

const migrations = import.meta.glob('../../../server/migrations/*.sql', { query: '?raw', import: 'default', eager: true });
const base = (p) => p.split('/').pop();
const files = Object.fromEntries(Object.entries(migrations).map(([p, sql]) => [base(p), sql]));

// fs, path and url: only the migrations are read.
export const readdirSync = () => Object.keys(files);
export const readFileSync = (p) => files[base(p)];
export const existsSync = () => false;
export const join = (...parts) => parts.join('/');
export const resolve = join;
export const dirname = (p) => p.replace(/\/[^/]*$/, '');
export const fileURLToPath = (u) => u;

export const promisify = (fn) => (...args) => new Promise((ok, fail) => fn(...args, (e, value) => (e ? fail(e) : ok(value))));

// crypto: not secure, and nothing here is secret.
export const randomBytes = (n) => {
  const b = Buffer.from(crypto.getRandomValues(new Uint8Array(n)));
  const plain = b.toString.bind(b);
  b.toString = (as, ...rest) => plain(as === 'base64url' ? 'hex' : as, ...rest);
  return b;
};
export const createHash = () => {
  let value = '';
  const hash = { update: (t) => { value += t; return hash; }, digest: () => value };
  return hash;
};
export const scrypt = (password, salt, length, done) => {
  const out = Buffer.alloc(length);
  const input = Buffer.concat([Buffer.from(password), salt]);
  let h = 2166136261;
  for (let n = 0; n < length * 8; n++) {
    h = Math.imul(h ^ input[n % input.length] ^ n, 16777619) >>> 0;
    out[n % length] ^= h >>> 24;
  }
  done(null, out);
};
export const timingSafeEqual = (a, b) => a.length === b.length && a.every((x, n) => x === b[n]);

// pg and the AI client: never started without DATABASE_URL and a key.
export class Pool { constructor() { throw new Error('No database server in this build'); } }
export const betaZodOutputFormat = () => null;

export default { readdirSync, readFileSync, existsSync, join, resolve, dirname, randomBytes, createHash, scrypt, timingSafeEqual, Pool };
