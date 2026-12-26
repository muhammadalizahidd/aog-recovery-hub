# Implementation plan

Companion to [PRD.md](PRD.md). It covers how the app is built. The nine-step system and its rules for corrections are in [SYSTEM_PLAN.md](SYSTEM_PLAN.md).

## 1. Stack

| Part | Choice | Notes |
|---|---|---|
| Web | React, TypeScript, Vite | Plain CSS, no component library |
| API | Node.js, Express | Plain JavaScript modules, no build step |
| Default store | PGlite (a PostgreSQL engine running inside Node), saved in `.data` | Nothing to install |
| Optional database | PostgreSQL through the `pg` driver | Used when `DATABASE_URL` is set: Supabase or any PostgreSQL server |
| AI | Claude, called from the server | Falls back to saved samples |
| Files | Stored in PostgreSQL, 5 MB limit | One backup or migration moves everything |

## 2. Keeping the database portable

1. The app uses Supabase only as a PostgreSQL host. It does not use Supabase Auth, Storage, Realtime or client keys.
2. The browser never talks to the database. All access goes through the Node API.
3. Tables live in their own `aog` schema, outside the `public` schema that Supabase exposes over its web API. Row-level security is also on, with no policies, so Supabase's public keys cannot read them.
4. The schema is plain SQL in `server/migrations`, applied automatically at startup.
5. Every query names its schema, so it works through Supabase's connection poolers.

Moving to a VPS: dump the `aog` schema, restore it on the new server, change `DATABASE_URL`. The commands are in the README.

## 3. Structure

```text
shared/   Rules, role permissions and the nine steps and correction rules (used by API and web)
server/   API, sample suppliers, AI layer, migrations, seed data, tests
web/      React app
docs/     PRD, plan, architecture and status, user guide
```

## 4. Main design decisions

**The server owns the rules.** Role checks, approval checks and closing checks run in the API. The web app uses the same rule file only to explain a result.

**One permission table.** `shared/permissions.js` says which role may perform each operation. The server enforces it and the web app displays it, so the two cannot disagree.

**Real time.** The app uses the real date and time. Sample suppliers answer in the same action that asks them, and people record delivery events.

**Status is derived from parts.** An incident's step is calculated from the state of its parts, so an order falling through returns it to Sourcing without special handling.

**AI output is separate.** AI results are stored in their own table. They become incident data only when a person confirms them. Cited sources are checked against the incident before display.

**The audit log only grows.** A database trigger rejects edits and deletions. Restoring the sample data is the one exception: it clears everything together.

## 5. Interface concept

The visual language comes from airport ground markings. Each aircraft sits on a taxi line that shows its time on the ground: solid for time spent, dashed for time expected. Text is set in one typeface, Mona Sans. A public front page introduces the product before sign-in, with aircraft pictures rendered from our own model (`web/art`).

| Colour | Used for |
|---|---|
| Primary, evergreen | Top bar and page headers (in its darkest shade), main buttons, links and finished steps |
| Secondary, gold | Aircraft lines, "your turn", progress and score bars, the active tab |
| Tertiary, soft sage | Page tint, name tags and quiet panels |
| Red | Critical urgency, overdue or missing items, and errors only |

Navigation is one top bar. The menu on its right is where a user switches account. The app never switches by itself. The menu shows how many aircraft wait for each role. Roles have no colours: work is shown with the name and role of the person responsible.

Each incident has a step bar, one step at a time, the incident file beside it, and one main button in the same place on every step. When the step belongs to somebody else, the app names that person.

## 6. Build order of the first version

| Step | Work | Check |
|---|---|---|
| 1 | Schema, database adapter, seed data, login and roles | Migrations run in memory and on a real PostgreSQL server |
| 2 | Incident workflow and simulator | The Dallas story runs from opening to closure through the API |
| 3 | Ranking, approval checks, ETA changes, escalation | Scores are 78.0 and 80.1; Supplier A is blocked |
| 4 | AI layer and saved samples | Works with no AI key; sources are checked |
| 5 | Main screens and the How it works page | Full story completed in a real browser |
| 6 | PDF report, uploads, editable weights | Automated tests |
| 7 | Accessibility, responsive layout | Browser checks at desktop and phone widths |
| 8 | README, architecture and status, user guide | A new person can run it |
