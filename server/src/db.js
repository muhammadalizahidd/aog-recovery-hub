import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { ROOT, config } from './config.js';

/**
 * Two stores behind one interface:
 *   query(text, params) -> rows
 *   tx(fn)              -> runs fn(query) in a transaction
 * With a DATABASE_URL, `pg` connects to Supabase or any other PostgreSQL server.
 * Without one, PostgreSQL runs inside this process and keeps its files in `dir`.
 * With neither, the data lives in memory (tests, and the browser build). `image` is a ready-made copy to start from.
 */
export async function openDb({ url = config.databaseUrl, dir, image } = {}) {
  const db = url ? openServer(url) : await openLocal(dir, image);
  await migrate(db);
  return db;
}

function sslOptions(url) {
  const { hostname } = new URL(url);
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(hostname);
  const mode = config.databaseSsl || (local ? 'off' : 'require');
  if (mode === 'off') return false;
  if (mode === 'verify') {
    return {
      rejectUnauthorized: true,
      ca: config.databaseCaFile ? fs.readFileSync(config.databaseCaFile, 'utf8') : undefined,
    };
  }
  return { rejectUnauthorized: false };
}

function openServer(url) {
  const clean = new URL(url);
  clean.searchParams.delete('sslmode'); // DATABASE_SSL decides instead
  const pool = new pg.Pool({ connectionString: clean.toString(), ssl: sslOptions(url), max: 8 });
  pool.on('error', (e) => console.error('Idle database connection failed:', e.message));
  return {
    kind: 'server',
    query: async (text, params) => (await pool.query(text, params)).rows,
    exec: (text) => pool.query(text),
    async tx(fn) {
      const client = await pool.connect();
      let broken;
      try {
        await client.query('begin');
        const result = await fn(async (text, params) => (await client.query(text, params)).rows);
        await client.query('commit');
        return result;
      } catch (e) {
        await client.query('rollback').catch((err) => (broken = err));
        throw e;
      } finally {
        client.release(broken);
      }
    },
    close: () => pool.end(),
  };
}

/** Two programs must never write to the same folder: that would damage the data. */
function claim(dir) {
  const file = path.join(dir, 'in-use');
  fs.mkdirSync(dir, { recursive: true });
  const pid = Number(fs.existsSync(file) && fs.readFileSync(file, 'utf8'));
  if (pid && pid !== process.pid && alive(pid)) throw new Error(`The data folder is in use by another copy of the app (process ${pid}). Stop it first.`);
  fs.writeFileSync(file, String(process.pid));
  return () => fs.rmSync(file, { force: true });
}
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

async function openLocal(dir, image) {
  // PGlite runs the same SQL inside this process, so both stores share one set of queries.
  const release = dir ? claim(dir) : () => {};
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = await PGlite.create({ dataDir: dir ? path.join(dir, 'db') : undefined, loadDataDir: await image });
  return {
    kind: dir ? 'file' : 'memory',
    query: async (text, params) => (await lite.query(text, params)).rows,
    exec: (text) => lite.exec(text),
    tx: (fn) => lite.transaction((t) => fn(async (text, params) => (await t.query(text, params)).rows)),
    dump: () => lite.dumpDataDir('none'),
    async close() {
      await lite.close();
      release();
    },
  };
}

async function migrate(db) {
  await db.exec(`create schema if not exists aog;
    create table if not exists aog.schema_migrations (name text primary key, applied_at timestamptz not null default now());`);
  const dir = path.join(ROOT, 'server', 'migrations');
  const done = new Set((await db.query('select name from aog.schema_migrations')).map((r) => r.name));
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue;
    const sql = fs.readFileSync(path.join(dir, name), 'utf8');
    // One script, one transaction: a failed migration leaves nothing behind.
    await db.exec(`begin;\n${sql}\ninsert into aog.schema_migrations (name) values ('${name}');\ncommit;`).catch(async (e) => {
      await db.exec('rollback').catch(() => {});
      throw e;
    });
  }
}

/** Insert rows in one statement. Objects and arrays are stored as JSON. */
export async function insert(q, table, rows) {
  const list = Array.isArray(rows) ? rows : [rows];
  if (!list.length) return [];
  const cols = Object.keys(list[0]);
  const params = [];
  const tuples = list.map(
    (r) =>
      `(${cols
        .map((c) => {
          params.push(encode(r[c]));
          return `$${params.length}`;
        })
        .join(',')})`,
  );
  return q(`insert into aog.${table} (${cols.join(',')}) values ${tuples.join(',')} returning *`, params);
}

export async function update(q, table, id, values) {
  const cols = Object.keys(values);
  const [row] = await q(
    `update aog.${table} set ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} where id = $1 returning *`,
    [id, ...cols.map((c) => encode(values[c]))],
  );
  return row;
}

const encode = (v) => {
  if (v === undefined) return null;
  if (v && typeof v === 'object' && !(v instanceof Date) && !(v instanceof Uint8Array)) return JSON.stringify(v);
  return v;
};
