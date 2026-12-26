# Architecture and status

```text
Browser: React app
    |  JSON over HTTP, session cookie
Node.js API (Express)
    |-- Workflow services: roles, approval and closing checks
    |-- Sample suppliers: varied replies, given at once
    |-- AI layer: read, summarize, draft ----> Claude, or saved samples
    |
Data store, "aog" schema: records, files, audit log
    Default: files in the .data folder.
    With DATABASE_URL: Supabase or any PostgreSQL server.
```

- Every change runs in one transaction that locks one shared row. Changes apply one at a time, and a failed change leaves nothing behind.
- AI has no tools and cannot change records. Its results sit in a separate table until a person confirms them.
- Each incident has a version number. A change based on an old version is refused, so nobody overwrites newer work.
- `shared/impact.js` says what else changes when a fact is corrected. The app shows it before saving, and the server does it.
- The local store is PGlite, a PostgreSQL engine that runs inside the Node process. Both options therefore use the same SQL.
- `shared/permissions.js` lists which role may perform each operation. The server enforces it, and the app shows the same table under **Help**.
- `shared/flow.js` lists the nine steps, the role responsible for each, and which are finished or need another look.
- The ranking is ordinary code in `shared/rules.js`.
- `server/src/desk.js` keeps the suppliers, accounts and station reports. A supplier with earlier quotes is taken off the list, not deleted, so old records keep its name.
- Later starts never add the samples again, so what a user removed stays removed.
- The audit log rejects edits and deletions in the database itself.

## Status

| Working | Simulated | Not built |
|---|---|---|
| Incident intake, triage, parts, quotes, ranking, approval, delivery, updates, release record, closing | Supplier replies and prices | Real email or text messages |
| Corrections to any step, problem reports, reopening | Sample certificates | Supplier, marketplace, courier or maintenance system connections |
| Dashboard, supplier list, accounts and passwords |  |  |
| Role checks on the server, audit log, saved data | Sending quote requests and customer updates | Purchase orders and payments |
| Document upload and viewing, PDF incident report | | Customer login, mobile app |
| Adjustable ranking weights, history search, AI layer with source checks and offline fallback | | Document search (RAG), not needed at this data size |

The live AI connection is tested against a stand-in service. It has not yet been run against the real one, because no key was available during the build.

This is a working system on synthetic data. It has not been used in real operations. Before that it needs real supplier and email connections, and a review of the rules by someone with AOG experience.
