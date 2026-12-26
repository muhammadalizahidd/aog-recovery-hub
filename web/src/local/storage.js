// One saved value in the browser's IndexedDB, which has room for uploaded files.
const open = () => new Promise((ok, fail) => {
  const r = indexedDB.open('aog-recovery', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('saved');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});
async function use(mode, work) {
  const db = await open();
  try {
    return await new Promise((ok, fail) => {
      const t = db.transaction('saved', mode);
      const r = work(t.objectStore('saved'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => fail(t.error);
    });
  } finally {
    db.close();
  }
}
export const store = (value) => use('readwrite', (s) => s.put(value, 'data'));
/** Undefined when nothing is saved, or when the browser blocks storage. */
export const load = () => use('readonly', (s) => s.get('data')).catch(() => undefined);
