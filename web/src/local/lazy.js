// The server and its database are large, so they are downloaded only when something asks for data.
let loading;

/** Same shape as fetch, for paths under /api. */
export async function localFetch(url, init) {
  loading ??= import('./index.js');
  const { localFetch: run } = await loading.catch((e) => {
    loading = undefined;
    throw e;
  });
  return run(url, init);
}
