import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { z } from 'zod';
import { ROOT, config } from './config.js';
import { Fail } from './util.js';
import * as s from './services.js';
import * as ai from './ai.js';
import * as desk from './desk.js';
import { checkPassword } from './password.js';
import { restoreSample } from './seed.js';
import { incidentReport, sampleDocument } from './pdf.js';

const COOKIE = 'aog_session';
const SESSION_HOURS = 12;
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

const text = (max = 200) => z.string().trim().min(1).max(max);
const optional = (max = 200) => z.string().trim().max(max).nullish().transform((v) => v || null);
const date = z.iso.datetime({ offset: true }).transform((v) => new Date(v));
const id = z.coerce.number().int().positive().max(2_147_483_647);
const registration = z.string().trim().toUpperCase().regex(/^N0[0-9A-Z]{2,5}$/, 'Registrations here start with N0, so they cannot match a real aircraft');
const partNumber = z.string().trim().toUpperCase().regex(/^SYN-[0-9A-Z-]{2,30}$/, 'Part numbers here start with SYN-');
const reason = text(500);
const urgency = z.enum(['critical', 'high', 'standard']);
const doc = z.enum(['release', 'trace', 'conformance']);
const condition = z.enum(['New', 'Overhauled', 'Serviceable']);
const cancel_order = z.boolean().optional();
const password = z.string().min(10, 'Use at least 10 characters for the password').max(200);
const passengers = z.number().int().min(0).max(1000).nullish().transform((v) => v ?? null);

const Shapes = {
  incident: z.object({
    registration, aircraft_type: optional(60), station: text(80), fault: text(300).transform((v) => v.replace(/\.+$/, '')), next_flight: optional(40), next_flight_at: date.nullish(),
    passengers, contact: optional(200), grounded_at: date.nullish(), note: optional(8000),
    urgency: urgency.nullish(), report_id: id.nullish(),
    part_number: partNumber.nullish(), part_description: optional(200), quantity: z.number().int().min(1).max(999).nullish(),
  }).refine((v) => !v.part_number || v.part_description, { message: 'Describe the part', path: ['part_description'] }),
  changes: z.object({ registration, aircraft_type: optional(60), station: text(80), grounded_at: date, urgency, fault: text(300).transform((v) => v.replace(/\.+$/, '')), next_flight: optional(40), next_flight_at: date.nullable(), passengers, contact: optional(200) }).partial(),
  part: z.object({ part_number: partNumber, description: text(200), quantity: z.number().int().min(1).max(999), condition: condition.optional(), required_docs: z.array(doc).min(1, 'Choose at least one required document').optional() }),
  quote: z.object({
    part_number: partNumber, price: z.number().positive().max(20_000_000), lead_hours: z.number().positive().max(2000), condition, location: text(80),
    shipping_risk: z.enum(['low', 'medium', 'high']), shipping_note: optional(300), valid_hours: z.number().positive().max(2000).nullish(),
  }),
  supplier: z.object({ name: text(80), city: text(80), email: z.email('Enter a valid email address').max(120).toLowerCase().regex(/\.example$/, 'Sample suppliers use addresses that end in .example, so they cannot reach a real company') }),
  user: z.object({ name: text(80), email: z.email('Enter a valid email address').max(120).toLowerCase(), role: z.enum(['lead', 'coordinator', 'reviewer', 'manager', 'viewer']) }),
  report: z.object({ sender: text(120), station: text(80), subject: text(160), body: text(8000) }),
  weights: z.object({ time: z.number().int().min(0).max(100), documents: z.number().int().min(0).max(100), shipping: z.number().int().min(0).max(100), price: z.number().int().min(0).max(100) })
    .refine((w) => Object.values(w).reduce((a, b) => a + b, 0) === 100, 'Weights must add up to 100'),
};

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.production ? 1 : false);
  // Only this site may show itself in a frame: the mobile view does.
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; frame-ancestors 'self'",
    });
    next();
  });

  const api = express.Router();
  api.use(express.json({ limit: '100kb' }));
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // ------------------------------------------------------------ Sign-in
  const attempts = new Map();
  const startSession = async (req, res, user) => {
    const token = crypto.randomBytes(32).toString('base64url');
    await db.query('delete from aog.sessions where expires_at < now()');
    await db.query('insert into aog.sessions (token_hash, user_id, expires_at) values ($1, $2, $3)', [sha(token), user.id, new Date(Date.now() + SESSION_HOURS * 3_600_000)]);
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: req.secure, maxAge: SESSION_HOURS * 3_600_000 });
    res.json({ user: { name: user.name, role: user.role, email: user.email } });
  };
  const sessionToken = (req) => req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);

  api.get('/health', async (req, res) => {
    await db.query('select 1');
    res.json({ ok: true });
  });
  api.get('/auth/options', async (req, res) => {
    const accounts = config.quickSignIn ? await db.query('select email, name, role from aog.users order by id') : [];
    res.json({ quick: config.quickSignIn, accounts });
  });
  api.post('/auth/login', async (req, res) => {
    const { email, password } = z.object({ email: text(), password: text() }).parse(req.body);
    const key = `${req.ip}|${email.toLowerCase()}`;
    const a = attempts.get(key);
    if (a && a.count >= 8 && a.until > Date.now()) throw new Fail(429, 'Too many attempts. Try again in a few minutes');
    const [user] = await db.query('select * from aog.users where email = $1', [email.toLowerCase()]);
    if (!user || !(await checkPassword(password, user.password_hash))) {
      if (attempts.size > 5000) attempts.clear();
      attempts.set(key, { count: (a && a.until > Date.now() ? a.count : 0) + 1, until: Date.now() + 5 * 60_000 });
      throw new Fail(401, 'The email or password is not right');
    }
    attempts.delete(key);
    await startSession(req, res, user);
  });
  api.post('/auth/quick', async (req, res) => {
    if (!config.quickSignIn) throw new Fail(404, 'Not found');
    const { email, role } = z.object({ email: text().optional(), role: text().optional() }).parse(req.body);
    const [user] = await db.query('select * from aog.users where email = $1 or ($1::text is null and role = $2) order by id limit 1', [email ?? null, role ?? null]);
    if (!user) throw new Fail(404, 'No such account');
    await startSession(req, res, user);
  });
  api.post('/auth/logout', async (req, res) => {
    await db.query('delete from aog.sessions where token_hash = $1', [sha(sessionToken(req) ?? '')]);
    res.clearCookie(COOKIE).json({});
  });

  api.use(async (req, res, next) => {
    const token = sessionToken(req);
    const [user] = token
      ? await db.query('select u.id, u.name, u.role, u.email from aog.sessions s join aog.users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()', [sha(token)])
      : [];
    if (!user) throw new Fail(401, 'Please sign in');
    req.user = user;
    next();
  });

  // ------------------------------------------------------------- Helpers
  /** Run a service, then write any customer update it asked for. */
  const write = (service, args) => async (req, res) => {
    // `v` is the version of the incident that the user was looking at.
    const version = req.query.v == null ? undefined : z.coerce.number().int().parse(req.query.v);
    const { result, drafts } = await service(db, req.user, { ...args(req), version });
    const drafting = Promise.all(drafts.map((d) => ai.draftUpdate(db, d)));
    // A live draft can take several seconds, so the page picks it up when it is ready.
    if (ai.aiStatus.live) drafting.catch((e) => console.error('Draft failed:', e.message));
    else await drafting;
    res.json(result ?? {});
  };
  const pid = (req) => id.parse(req.params.id);
  const because = (req) => ({ id: pid(req), reason: z.object({ reason }).parse(req.body).reason });
  const justId = (req) => ({ id: pid(req) });
  const confirmed = (req) => z.object({ cancel_order }).parse(req.body);

  // --------------------------------------------------------------- Reads
  api.get('/state', async (req, res) => {
    const [state] = await db.query('select rev from aog.desk_state where id = 1');
    const people = await db.query('select role, name from aog.users order by id desc');
    const team = Object.fromEntries(people.map((p) => [p.role, p.name]));
    // A role without an account of its own is covered by a desk lead.
    for (const r of ['coordinator', 'reviewer', 'manager']) team[r] ??= team.lead ?? 'Nobody yet';
    const { weights, second_person } = await s.getSettings(db.query);
    res.json({ ...state, user: req.user, team, quick: config.quickSignIn, storage: db.kind, ai: ai.aiStatus, weights, second_person });
  });
  api.get('/incidents', async (req, res) => res.json(await s.listIncidents(db.query)));
  api.get('/incidents/:id', async (req, res) => res.json(await s.getIncident(db.query, pid(req))));
  api.get('/reports', async (req, res) => res.json(await desk.listReports(db.query, req.query.aside === '1')));
  api.get('/parts', async (req, res) => res.json(await s.listParts(db.query)));
  api.get('/suppliers', async (req, res) => res.json(await desk.listSuppliers(db.query)));
  api.get('/users', async (req, res) => res.json(await desk.listUsers(db.query)));
  api.get('/history', async (req, res) => res.json(await desk.deskHistory(db.query)));
  api.get('/summary', async (req, res) => res.json(await s.getSummary(db.query)));
  api.get('/incidents/:id/report.pdf', async (req, res) => {
    const d = await s.getIncident(db.query, pid(req));
    res.type('pdf').set('Content-Disposition', `inline; filename="${d.incident.ref}.pdf"`).send(await incidentReport(d));
  });
  api.get('/documents/:id', async (req, res) => {
    const [d] = await db.query(
      `select d.*, to_jsonb(i) as incident, to_jsonb(p) as part, to_jsonb(s) as supplier from aog.documents d
         join aog.incidents i on i.id = d.incident_id left join aog.quote_requests r on r.id = d.request_id
         left join aog.part_demands p on p.id = r.part_id left join aog.suppliers s on s.id = r.supplier_id where d.id = $1`, [pid(req)]);
    if (!d) throw new Fail(404, 'Document not found');
    // Sample documents are drawn on request. Uploaded files are stored as they came.
    const body = d.content ? Buffer.from(d.content) : await sampleDocument({ ...d, at: d.added_at });
    res.type(d.mime).set({ 'Content-Disposition': `inline; filename="${d.filename.replace(/[^\w.-]/g, '_')}"`, 'Content-Security-Policy': "sandbox; default-src 'none'" }).send(body);
  });

  // -------------------------------------------------------------- Writes
  api.post('/incidents', write(s.createIncident, (req) => Shapes.incident.parse(req.body)));
  api.patch('/incidents/:id', write(s.editIncident, (req) => ({ id: pid(req), changes: Shapes.changes.parse(req.body), ...confirmed(req) })));
  api.post('/incidents/:id/reopen', write(s.reopenIncident, because));
  api.post('/incidents/:id/undo-release', write(s.undoRelease, because));
  api.delete('/incidents/:id', write(s.deleteIncident, justId));
  api.post('/reports', write(desk.addReport, (req) => Shapes.report.parse(req.body)));
  api.patch('/reports/:id', write(desk.editReport, (req) => ({ id: pid(req), ...Shapes.report.parse(req.body) })));
  api.delete('/reports/:id', write(desk.deleteReport, justId));
  api.post('/reports/:id/dismiss', write(desk.dismissReport, justId));
  api.post('/reports/:id/restore', write(desk.restoreReport, justId));
  api.post('/suppliers', write(desk.addSupplier, (req) => Shapes.supplier.parse(req.body)));
  api.patch('/suppliers/:id', write(desk.editSupplier, (req) => ({ id: pid(req), ...Shapes.supplier.parse(req.body) })));
  api.delete('/suppliers/:id', write(desk.removeSupplier, justId));
  api.post('/suppliers/:id/restore', write(desk.restoreSupplier, justId));
  api.post('/users', write(desk.addUser, (req) => Shapes.user.extend({ password }).parse(req.body)));
  api.patch('/users/:id', write(desk.editUser, (req) => ({ id: pid(req), ...Shapes.user.extend({ password: password.optional() }).parse(req.body) })));
  api.delete('/users/:id', write(desk.removeUser, justId));
  api.post('/auth/password', async (req, res) => {
    const v = z.object({ current: text(), password }).parse(req.body);
    const [u] = await db.query('select password_hash from aog.users where id = $1', [req.user.id]);
    if (!(await checkPassword(v.current, u.password_hash))) throw new Fail(400, 'The current password is not right');
    await desk.changePassword(db, req.user, { password: v.password, keep: sha(sessionToken(req)) });
    res.json({});
  });
  api.post('/incidents/:id/cancel', write(s.cancelIncident, because));
  api.post('/incidents/:id/release', write(s.recordRelease, (req) => ({ id: pid(req), ...z.object({ reference: text(80), released_at: date.nullish() }).parse(req.body) })));
  api.post('/incidents/:id/close', write(s.closeIncident, justId));
  api.post('/incidents/:id/parts', write(s.addPart, (req) => ({ id: pid(req), ...Shapes.part.parse(req.body) })));
  api.post('/incidents/:id/actions', write(s.createAction, (req) => ({ id: pid(req), ...z.object({ title: text(), owner_role: z.enum(['coordinator', 'reviewer', 'manager']), due_minutes: z.number().int().min(5).max(10080) }).parse(req.body) })));
  api.delete('/parts/:id', write(s.removePart, justId));
  api.patch('/parts/:id', write(s.editPart, (req) => ({ id: pid(req), ...Shapes.part.parse(req.body), ...confirmed(req) })));
  api.post('/parts/:id/confirm', write(s.confirmPart, (req) => ({ id: pid(req), ...Shapes.part.parse(req.body), ...confirmed(req) })));
  api.post('/parts/:id/requests', write(s.sendRequests, (req) => ({ id: pid(req), ...z.object({ supplier_ids: z.array(id).min(1, 'Choose at least one supplier').max(50), deadline_minutes: z.number().int().min(15).max(2880).default(120) }).parse(req.body) })));
  api.post('/parts/:id/accept-quotes', write(s.acceptQuotes, justId));
  api.post('/parts/:id/review', write(s.reviewDocs, (req) => ({ id: pid(req), ...z.object({ quote_ids: z.array(id).min(1, 'Choose at least one quote to review').max(50) }).parse(req.body) })));
  api.post('/parts/:id/dispatch', write(s.dispatchPart, (req) => ({ id: pid(req), ...z.object({ carrier: optional(80), tracking: optional(80), eta: date.nullish() }).parse(req.body) })));
  api.post('/parts/:id/eta', write(s.changeEta, (req) => ({ id: pid(req), ...z.object({ eta: date, reason }).parse(req.body) })));
  api.post('/parts/:id/arrive', write(s.arrivePart, justId));
  api.post('/parts/:id/undo-delivery', write(s.undoDelivery, justId));
  api.post('/parts/:id/problem', write(s.reportProblem, (req) => ({ id: pid(req), ...z.object({ kind: z.enum(['wrong', 'damaged', 'documents']), detail: reason, docs: z.array(doc).optional() }).parse(req.body) })));
  api.post('/parts/:id/receive', write(s.receivePart, justId));
  api.post('/parts/:id/withdraw', write(s.withdrawOrder, because));
  api.post('/requests/:id/quote', write(s.correctQuote, (req) => ({ request_id: pid(req), ...Shapes.quote.parse(req.body) })));
  api.delete('/requests/:id', write(s.removeRequest, justId));
  api.post('/requests/:id/ask-documents', write(s.requestDocs, (req) => ({ request_id: pid(req) })));
  api.post('/requests/:id/documents', express.raw({ type: ['application/pdf', 'image/png', 'image/jpeg'], limit: '5mb' }), write(s.addDocument, (req) => {
    const q = z.object({ kind: z.enum(['release', 'trace', 'conformance', 'other']), filename: text(120) }).parse(req.query);
    const content = req.body;
    const mime = Buffer.isBuffer(content) && [['%PDF', 'application/pdf'], ['\x89PNG', 'image/png'], ['\xff\xd8\xff', 'image/jpeg']].find(([m]) => content.subarray(0, m.length).toString('latin1') === m)?.[1];
    if (!mime) throw new Fail(400, 'Upload a PDF, PNG or JPEG file');
    return { request_id: pid(req), ...q, mime, content };
  }));
  api.post('/documents/:id/reject', write(s.rejectDocument, because));
  api.post('/documents/:id/restore', write(s.restoreDocument, justId));
  api.delete('/documents/:id', write(s.deleteDocument, justId));
  api.post('/quotes/:id/approve', write(s.approveQuote, because));
  api.post('/quotes/:id/reject', write(s.rejectQuote, because));
  api.post('/quotes/:id/restore', write(s.restoreQuote, justId));
  api.post('/actions/:id/done', write(s.completeAction, justId));
  api.post('/actions/:id/reopen', write(s.reopenAction, justId));
  api.patch('/actions/:id', write(s.editAction, (req) => ({ id: pid(req), ...z.object({ title: text(), owner_role: z.enum(['coordinator', 'reviewer', 'manager']), due_at: date }).parse(req.body) })));
  api.delete('/actions/:id', write(s.deleteAction, justId));
  api.delete('/updates/:id', write(s.discardUpdate, justId));
  api.patch('/updates/:id', write(s.editUpdate, (req) => ({ id: pid(req), ...z.object({ subject: text(), lines: z.array(text(1000)).min(1).max(20) }).parse(req.body) })));
  api.post('/updates/:id/approve', write(s.approveUpdate, justId));
  api.put('/settings/weights', write(s.saveWeights, (req) => ({ weights: Shapes.weights.parse(req.body) })));
  api.put('/settings/second-person', write(s.saveSecondPerson, (req) => z.object({ on: z.boolean() }).parse(req.body)));
  api.post('/settings/restore', async (req, res) => {
    if (req.user.role !== 'lead') throw new Fail(403, 'Only the AOG desk lead can restore the sample data');
    await restoreSample(db);
    res.json({});
  });

  // ------------------------------------------------------------------ AI
  api.post('/ai/note', async (req, res) => {
    s.allow(req.user, 'createIncident');
    const { text: note, report_id } = z.object({ text: text(8000), report_id: id.nullish() }).parse(req.body);
    const [r] = report_id ? await db.query('select body, reading from aog.reports where id = $1', [report_id]) : [];
    // A stored reading only fits the text that it was made from.
    res.json(await ai.readNote(note, r?.body.trim() === note ? r.reading : null));
  });
  api.post('/incidents/:id/summary', async (req, res) => {
    s.allow(req.user, 'summarize');
    res.json(await ai.summarize(db, pid(req)));
  });
  api.post('/parts/:id/explain', async (req, res) => {
    s.allow(req.user, 'summarize');
    const [p] = await db.query('select incident_id from aog.part_demands where id = $1', [pid(req)]);
    if (!p) throw new Fail(404, 'Part not found');
    res.json(await ai.explainRanking(db, p.incident_id, pid(req)));
  });
  api.post('/incidents/:id/updates', async (req, res) => {
    s.allow(req.user, 'draftUpdate');
    const { incident } = await s.getIncident(db.query, pid(req));
    if (['closed', 'cancelled'].includes(incident.status)) throw new Fail(409, `This incident is ${incident.status}`);
    await ai.draftUpdate(db, { incidentId: incident.id, kind: incident.released_at ? 'final' : 'status' });
    res.json({});
  });

  api.use((req) => {
    throw new Fail(404, `No such endpoint: ${req.path}`);
  });
  app.use('/api', api);

  const dist = path.join(ROOT, 'web', 'dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false }));
    app.get('/{*path}', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof z.ZodError) {
      const [i] = err.issues;
      return res.status(400).json({ error: i.code === 'custom' || i.code === 'invalid_format' ? i.message : `${i.path.join(' ').replaceAll('_', ' ')}: ${i.message}`, field: i.path[0] });
    }
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message, ...(err.code && { code: err.code }) });
  });
  return app;
}
