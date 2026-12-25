# Architecture and status

```text
Browser: React app
    |  JSON over HTTP, session cookie
Node.js API (Express)
    |-- Workflow services: roles, approval and closing checks
    |-- Simulator: clock, supplier replies, courier messages
    |-- AI layer: read, summarize, draft ----> Claude, or saved samples
    |
Data store, "aog" schema: records, files, audit log
    Default: in the app's memory, cleared when the app stops.
    With DATABASE_URL: Supabase or any PostgreSQL server.
```

- Every change runs in one transaction that locks the simulated clock. Changes apply one at a time, and a failed change leaves nothing behind.
- AI has no tools and cannot change records. Its results sit in a separate table until a person confirms them.
- The in-memory store is PGlite, a PostgreSQL engine that runs inside the Node process. Both options therefore use the same SQL.
- `shared/permissions.js` lists which role may perform each operation. The server enforces it, and the app shows the same table under **How it works**.
- `shared/flow.js` lists the 13 steps and the role responsible for each.
- The ranking is ordinary code in `shared/rules.js`.
- The audit log rejects edits and deletions in the database itself.

## Status

| Working | Simulated | Not built |
|---|---|---|
| Incident intake, triage, parts, quotes, ranking, approval, ETA changes, updates, release record, closing | Supplier replies and prices | Real email or text messages |
| Role checks on the server, audit log | Courier dispatch, delay and arrival | Supplier, marketplace, courier or maintenance system connections |
| Document upload and viewing, PDF incident report | Sample certificates | Purchase orders and payments |
| Adjustable ranking weights, history search | Sending quote requests and customer updates | Customer login, mobile app, user management |
| AI layer with source checks and offline fallback | The clock | Document search (RAG), not needed at this data size |

The live AI connection is tested against a stand-in service. It has not yet been run against the real one, because no key was available during the build.

This is an implemented demo with synthetic data. It is not a pilot or production system.
