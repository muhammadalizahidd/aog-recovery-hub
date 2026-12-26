// Runs during the build, in Node. Makes a small copy of an empty database with all migrations applied.
// Opening this copy takes a browser far less time than setting up PostgreSQL from nothing.
import { gzipSync } from 'node:zlib';
import { openDb } from '../../../server/src/db.js';

const BLOCK = 512;

/** The entries of a tar file. */
function* entries(tar) {
  for (let at = 0; at + BLOCK <= tar.length && tar[at];) {
    const text = (from, to) => tar.toString('latin1', from, to).replace(/\0.*$/s, '');
    const size = parseInt(text(at + 124, at + 136), 8) || 0;
    const end = at + BLOCK + Math.ceil(size / BLOCK) * BLOCK;
    yield { name: text(at, at + 100).replace(/^\.?\//, ''), bytes: tar.subarray(at, end) };
    at = end;
  }
}

export async function snapshot() {
  const db = await openDb({ url: '' });
  try {
    // After this, only the newest log file is needed.
    await db.query('select pg_switch_wal()');
    await db.exec('checkpoint');
    const [{ log, own }] = await db.query(`select pg_walfile_name(pg_current_wal_lsn()) as log, (select oid::int from pg_database where datname = current_database()) as own`);
    const kept = [];
    for (const { name, bytes } of entries(Buffer.from(await (await db.dump()).arrayBuffer()))) {
      const [, folder] = /^base\/(\d+)(?:\/|$)/.exec(name) ?? [];
      const [, wal] = /^pg_wal\/([0-9A-F]{24})$/.exec(name) ?? [];
      // The two template databases are never opened.
      if ((folder && Number(folder) !== own) || (wal && wal !== log)) continue;
      kept.push(bytes);
    }
    return gzipSync(Buffer.concat([...kept, Buffer.alloc(BLOCK * 2)]), { level: 9 });
  } finally {
    await db.close();
  }
}
