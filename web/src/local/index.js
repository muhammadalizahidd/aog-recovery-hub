// Runs the server code in this browser. See README.md in this folder.
import './globals.js';
import { Buffer } from 'buffer/';
import copy from 'virtual:database';
import { createApp } from '../../../server/src/app.js';
import { openDb } from '../../../server/src/db.js';
import { ensureSeeded } from '../../../server/src/seed.js';
import { dispatch } from './express.js';
import { load, store } from './storage.js';

// Every tab runs its own copy of the database. A saved copy in the browser connects them: a tab that changes
// something saves it, and tells the others to read it again.
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('aog') : null;
let cookie = '';
let stale = false;
if (channel) channel.onmessage = () => { stale = true; };
/** One write at a time across all tabs, so that none is lost. */
const alone = (work) => (navigator.locks ? navigator.locks.request('aog', work) : work());

const tables = async (q) => (await q(`select relname as name from pg_class where relnamespace = 'aog'::regnamespace and relkind = 'r' and relname <> 'schema_migrations' order by oid`)).map((t) => t.name);

async function save(db) {
  const data = {};
  for (const t of await tables(db.query)) data[t] = (await db.query(`select coalesce(json_agg(t), '[]')::text as rows from aog.${t} t`))[0].rows;
  await store({ cookie, data });
  channel?.postMessage('changed');
}

async function restore(db, saved) {
  await db.tx(async (q) => {
    const names = await tables(q);
    await q(`truncate ${names.map((t) => `aog.${t}`).join(', ')} cascade`);
    for (const t of names) {
      if (saved.data[t]) await q(`insert into aog.${t} select * from json_populate_recordset(null::aog.${t}, $1::json)`, [saved.data[t]]);
      const [{ seq }] = await q(`select case when exists (select 1 from pg_attribute where attrelid = 'aog.${t}'::regclass and attname = 'id' and attidentity <> '') then pg_get_serial_sequence('aog.${t}', 'id') end as seq`);
      if (seq) await q(`select setval('${seq}', coalesce(max(id), 1), max(id) is not null) from aog.${t}`);
    }
  });
  cookie = saved.cookie;
}

/** The database copy from the build. Without it, everything still works, but the first start is slower. */
async function image() {
  try {
    const res = await fetch(copy);
    if (!res.ok) throw new Error(`Status ${res.status}`);
    return new Blob([await res.arrayBuffer()], { type: 'application/x-gzip' });
  } catch (e) {
    console.warn('The ready-made database could not be loaded, so a new one is set up.', e);
  }
}

async function boot() {
  const db = await openDb({ url: '', image: copy ? image() : undefined }).catch((e) => {
    if (!copy) throw e;
    console.warn('The ready-made database could not be opened, so a new one is set up.', e);
    return openDb({ url: '' });
  });
  db.kind = 'browser';
  await alone(async () => {
    const saved = await load();
    if (saved) {
      try {
        await restore(db, saved);
      } catch (e) {
        console.warn('The saved data could not be read, so the sample data is used.', e);
      }
    }
    await ensureSeeded(db);
    if (!saved) await save(db);
  });
  return { db, app: createApp(db) };
}

let ready;

/** Same shape as fetch, for paths under /api. */
export async function localFetch(url, { method = 'GET', headers = {}, body } = {}) {
  ready ??= boot();
  const { app, db } = await ready.catch((e) => {
    ready = undefined;
    throw e;
  });
  const raw = body === undefined ? undefined : Buffer.from(typeof body === 'string' ? body : await body.arrayBuffer());
  const type = headers['Content-Type'];
  const run = async () => {
    if (stale) {
      stale = false;
      const saved = await load();
      if (saved) await restore(db, saved);
    }
    const res = await dispatch(app, { method, url, raw, headers: { ...(type && { 'content-type': type }), cookie }, onCookie: (c) => { cookie = c; } });
    if (method !== 'GET') await save(db).catch((e) => console.warn('Could not save.', e));
    return res;
  };
  return method === 'GET' && !stale ? run() : alone(run);
}

// PDF links normally open a server address. Here the file is made in the page.
document.addEventListener('click', async (e) => {
  const link = e.target instanceof Element && e.target.closest('a[href^="/api/"]');
  if (!link) return;
  e.preventDefault();
  // Opened before the wait, or the browser would block it as a pop-up.
  const tab = window.open('', '_blank');
  const res = await localFetch(link.getAttribute('href'));
  const address = URL.createObjectURL(await res.blob());
  if (tab) tab.location.href = address;
  else window.location.href = address;
});
