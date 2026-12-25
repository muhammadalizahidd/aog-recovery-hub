// Runs the server code in this browser tab. See README.md in this folder.
import './globals.js';
import { Buffer } from 'buffer/';
import { createApp } from '../../../server/src/app.js';
import { openDb } from '../../../server/src/db.js';
import { ensureSeeded } from '../../../server/src/seed.js';
import { dispatch } from './express.js';

const SAVED = 'aog-demo';
let cookie = '';

const tables = async (db) => (await db.query(`select relname as name from pg_class where relnamespace = 'aog'::regnamespace and relkind = 'r' and relname <> 'schema_migrations' order by oid`)).map((t) => t.name);

/** Keep a copy for this tab, so that a page reload does not lose the demo. */
async function save(db) {
  const data = {};
  for (const t of await tables(db)) data[t] = (await db.query(`select coalesce(json_agg(t), '[]')::text as rows from aog.${t} t`))[0].rows;
  try {
    sessionStorage.setItem(SAVED, JSON.stringify({ cookie, data }));
  } catch {
    // Too large, or storage is blocked: the demo still works until the page is reloaded.
  }
}

async function restore(db, saved) {
  await db.tx(async (q) => {
    for (const t of await tables(db_(q))) {
      if (saved.data[t]) await q(`insert into aog.${t} select * from json_populate_recordset(null::aog.${t}, $1::json)`, [saved.data[t]]);
      const [{ seq }] = await q(`select case when exists (select 1 from pg_attribute where attrelid = 'aog.${t}'::regclass and attname = 'id' and attidentity <> '') then pg_get_serial_sequence('aog.${t}', 'id') end as seq`);
      if (seq) await q(`select setval('${seq}', coalesce(max(id), 1), max(id) is not null) from aog.${t}`);
    }
  });
  cookie = saved.cookie;
}
const db_ = (query) => ({ query });

async function boot() {
  let db = await openDb({ url: '' });
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(SAVED));
  } catch {
    // Nothing usable is saved: start fresh.
  }
  if (saved) {
    try {
      await restore(db, saved);
    } catch (e) {
      console.warn('The saved demo could not be read, so it starts again.', e);
      await db.close();
      db = await openDb({ url: '' });
    }
  }
  await ensureSeeded(db);
  db.kind = 'browser';
  return { db, app: createApp(db) };
}

let ready;
let saving = Promise.resolve();
let queued = false;

/** Same shape as fetch, for paths under /api. */
export async function localFetch(url, { method = 'GET', headers = {}, body } = {}) {
  ready ??= boot();
  const { app, db } = await ready.catch((e) => {
    ready = undefined;
    throw e;
  });
  const raw = body === undefined ? undefined : Buffer.from(typeof body === 'string' ? body : await body.arrayBuffer());
  const type = headers['Content-Type'];
  const res = await dispatch(app, { method, url, raw, headers: { ...(type && { 'content-type': type }), cookie }, onCookie: (c) => { cookie = c; } });
  if (method !== 'GET' && !queued) {
    queued = true;
    saving = saving.then(() => { queued = false; return save(db); }).catch((e) => console.warn('Could not save the demo.', e));
  }
  return res;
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
