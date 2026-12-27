# AOG Recovery Coordination Hub

A recovery desk for aircraft on ground: one aircraft, nine steps, from the first report to flying again. All data is synthetic. It does not establish parts eligibility, conformity or airworthiness.

## Run it

Needs Node.js 22 or later.

```sh
npm install
npm run build
npm start
```

Open http://localhost:4000. There is no database to install, and it works offline. Data is saved in the `.data` folder and is still there after a restart. Only one copy of the app can use that folder at a time.

New here? Sign in as the **AOG desk lead**, who can do every step, and read the [user guide](docs/USER_GUIDE.md).

**Mobile view:** http://localhost:4000/mobile shows the whole app working inside a phone. On a real phone, the app itself opens in its phone layout.

For development, `npm run dev` serves the web app on http://localhost:5173 with live reload.

## Connect Supabase (optional)

Do this when several people on different computers must share the same incidents.

1. Create a Supabase project in the region closest to where the app runs. Distance adds delay to every action.
2. In the project, open **Connect** and copy the **Session pooler** connection string.
3. Copy `.env.example` to `.env` and paste the string as `DATABASE_URL`, with your database password in it. If the password has special characters, URL-encode them.
4. Run `npm start`. The tables and sample data are created on the first start.

The app uses its own `aog` schema and leaves everything else in the project alone. It does not use Supabase keys, Auth or Storage.

The connection is encrypted by default. To also check the server's certificate, download it from Supabase, then set `DATABASE_SSL=verify` and `DATABASE_CA_FILE`.

## Move to a VPS or another server

Stop the app, then copy the `aog` schema. Use `pg_dump` from the same or a newer PostgreSQL version than the source.

```sh
pg_dump "$OLD_DATABASE_URL" --schema=aog --no-owner --no-privileges --format=custom --file=aog.dump
pg_restore --dbname="$NEW_DATABASE_URL" --no-owner --no-privileges aog.dump
```

Set `DATABASE_URL` to the new server and start the app. If the new server has no TLS and is on a private network, set `DATABASE_SSL=off`. Uploaded files are in the database, so they move too.

## AI

Without a key, the app shows saved samples and templates, labelled as such. To use Claude, set `ANTHROPIC_API_KEY` in `.env`. Requests are billed to that account. The default model, Claude Opus 5.6, requires 30-day data retention.

## Accounts

| Email | Role |
|---|---|
| lead@redbud.example | AOG desk lead: holds the next three roles |
| coordinator@redbud.example | AOG coordinator |
| reviewer@redbud.example | Maintenance reviewer |
| manager@redbud.example | Duty manager |
| viewer@redbud.example | Management viewer |

The password is `FIRST_PASSWORD` (default `redbud-aog-2027`). The sign-in page also lets anyone choose an account without a password. **Before putting this on a public address, set `QUICK_SIGN_IN=false` and choose your own password.** The first password is stored when the database is created, so set it before the first start. Later, add people and change passwords under **Setup** in the app.

## Commands

| Command | Does |
|---|---|
| `npm test` | Runs the API and AI tests on a temporary database |
| `npm run db:migrate` | Creates or updates the tables |
| `npm run db:reset` | Deletes all data and restores the samples. Stop the app first |

The `db:` commands work on `DATABASE_URL`, or on the `.data` folder when it is empty. Set `TEST_DATABASE_URL` to run the main tests on a real server. Use a throwaway database: the tests erase its `aog` data.

## Documents

[PRD](docs/PRD.md), [implementation plan](docs/IMPLEMENTATION_PLAN.md), [architecture and status](docs/ARCHITECTURE.md), [user guide](docs/USER_GUIDE.md), [plan for the nine-step system](docs/SYSTEM_PLAN.md)
"# aog-recovery-hub"

## Deploy to Netlify

Connect the repository on Netlify and push. `netlify.toml` holds all the settings, so leave the base directory, build command and publish directory empty on the site itself. No environment variables are needed.

Netlify serves files only, so in that build the server code and its database run inside the visitor's browser tab. Each visitor has their own copy of the data, saved in that browser. AI shows saved samples, because a key must never be put in a web page. To share data between people, use PostgreSQL or live AI, run `npm start` on a Node host instead.

To build the same site locally: `npm run build:static` (output in `web/dist-static`).
