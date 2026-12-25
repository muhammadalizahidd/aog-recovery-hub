// The part of Express that server/src/app.js uses. See README.md in this folder.

const pattern = (path, open) => new RegExp(`^${path.replace(/:(\w+)/g, '(?<$1>[^/]+)')}${open ? '(?=/|$)' : '/?$'}`);

function Router() {
  const layers = [];
  const add = (method, path, fns, open) => fns.forEach((fn) => layers.push({ method, fn, open, re: path === null ? null : pattern(path, open) }));
  const router = async (req, res, done) => {
    let n = 0;
    const next = async (error) => {
      const layer = layers[n++];
      if (!layer) return done(error);
      const { fn, method, re, open } = layer;
      const match = re ? re.exec(req.path) : true;
      if (!match || (method && method !== req.method) || Boolean(error) !== (fn.length === 4)) return next(error);
      const { path } = req;
      if (re && open) req.path = path.slice(match[0].length) || '/';
      else if (match.groups) req.params = Object.fromEntries(Object.entries(match.groups).map(([k, v]) => [k, decodeURIComponent(v)]));
      const go = (e) => { req.path = path; return next(e); };
      try {
        await (error ? fn(error, req, res, go) : fn(req, res, go));
      } catch (e) {
        await go(e);
      }
    };
    await next();
  };
  router.use = (first, ...rest) => (typeof first === 'string' ? add(null, first, rest, true) : add(null, null, [first, ...rest]));
  for (const m of ['get', 'post', 'put', 'patch', 'delete']) router[m] = (path, ...fns) => add(m.toUpperCase(), path, fns);
  return router;
}

export default function express() {
  const app = Router();
  app.disable = () => {};
  app.set = () => {};
  return app;
}
express.Router = Router;
express.static = () => (req, res, next) => next();
const read = (accepts, convert) => async (req, res, next) => {
  if (req.body === undefined && req.raw && accepts(req.headers['content-type'] ?? '')) req.body = convert(req.raw);
  return next();
};
express.json = () => read((type) => type.includes('json'), (raw) => JSON.parse(raw.toString()));
express.raw = ({ type }) => read((t) => type.includes(t), (raw) => raw);

const TYPES = { pdf: 'application/pdf' };

/** Pass one request through an app and resolve to a standard Response. */
export function dispatch(app, { method, url, headers, raw, onCookie }) {
  return new Promise((resolve) => {
    const { pathname, searchParams } = new URL(url, 'http://local');
    const req = { method, path: pathname, headers, raw, body: undefined, params: {}, query: Object.fromEntries(searchParams), ip: 'local', secure: true };
    const out = new Headers();
    let status = 200;
    const res = {
      headersSent: false,
      status: (s) => { status = s; return res; },
      set: (k, v) => { Object.entries(typeof k === 'string' ? { [k]: v } : k).forEach(([a, b]) => out.set(a, b)); return res; },
      type: (t) => res.set('Content-Type', TYPES[t] ?? t),
      cookie: (name, value) => { onCookie(`${name}=${value}`); return res; },
      clearCookie: () => { onCookie(''); return res; },
      send: (body) => { res.headersSent = true; resolve(new Response(body, { status, headers: out })); return res; },
      json: (body) => res.type('application/json').send(JSON.stringify(body)),
    };
    app(req, res, () => { if (!res.headersSent) res.status(404).json({ error: 'Not found' }); });
  });
}
