import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// A stand-in for the AI service, so the live path is tested without a key or a bill.
let reply;
const seen = [];
const fake = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  seen.push(JSON.parse(body));
  if (!reply) return res.writeHead(400, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"invalid_request_error","message":"no"}}');
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
    id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    stop_reason: reply.stop ?? 'end_turn', content: [{ type: 'text', text: JSON.stringify(reply.json) }],
  }));
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
process.env.AI_MODE = 'live';
process.env.ANTHROPIC_API_KEY = 'test';
process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${fake.address().port}`;
const { openDb } = await import('../src/db.js');
const { ensureSeeded } = await import('../src/seed.js');
const ai = await import('../src/ai.js');

let db;
before(async () => {
  db = await openDb({ url: '' });
  await ensureSeeded(db);
});
after(async () => {
  fake.close();
  fake.closeAllConnections();
  await db.close();
});

test('live output is used, and invented sources are removed', async () => {
  const [m] = await db.query('select id from aog.messages where incident_id = 10 order by id');
  const note = `m${m.id}`;
  reply = { json: { lines: [{ text: 'True.', refs: [note, note, 'm99999', 'e1'] }, { text: 'Made up.', refs: ['x'] }] } };
  const s = await ai.summarize(db, 10);
  assert.equal(s.mode, 'live');
  assert.deepEqual(s.output.lines, [{ text: 'True.', refs: [note] }, { text: 'Made up.', refs: [] }]);
  const r = seen.at(-1);
  assert.equal(r.model, 'claude-opus-5-6');
  assert.equal(r.output_config.format.type, 'json_schema');
  assert.equal(r.tools, undefined);
});

test('a note quote that is not in the note is not verified', async () => {
  const empty = Object.fromEntries(['registration', 'aircraft_type', 'station', 'fault', 'next_flight', 'next_flight_time', 'grounded_time', 'passengers', 'contact', 'part_number', 'part_description', 'quantity'].map((k) => [k, null]));
  reply = { json: { ...empty, summary: [{ text: 'A', quote: 'pump is broken' }, { text: 'B', quote: 'engine fell off' }] } };
  assert.deepEqual((await ai.readNote('The pump  is\nbroken.')).summary.map((l) => l.verified), [true, false]);
});

test('errors and refusals fall back to labelled offline output', async () => {
  reply = null;
  assert.equal((await ai.summarize(db, 10)).mode, 'template');
  reply = { stop: 'refusal', json: { lines: [] } };
  const s = await ai.summarize(db, 10);
  assert.equal(s.mode, 'template');
  assert.ok(s.output.lines.length);
});
