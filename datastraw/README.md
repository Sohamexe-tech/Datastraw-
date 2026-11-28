# Datastraw Smart Roster — scheduling core (v0.1)

**Status:** working browser app (Next.js) + deterministic engine + PostgreSQL/RLS schema + seed + 9 passing tests. The app runs the engine client-side on the sample dataset and persists edits in the browser (localStorage). Supabase persistence/auth is **not wired yet** (schema and seed are ready).

## App features
Dashboard KPIs; Roster (company/pod/brand/process/employee views, click-to-edit cells with instant revalidation, conflict outlines); Coverage matrix (have/need per process per day); Conflicts centre (severity, resolution hints) with two change scenarios (single-resource owner unavailable; 1 of 3 staff unavailable on a min-2 day), backup suggestions, manager approval and audit log; Setup (edit calendars, min/weekday coverage, assignments, add employees/brands/processes, leaves, comp-offs, holidays); Publish is blocked while critical conflicts exist and locks the roster from regeneration.

## Layout
- `src/lib/engine.ts` – `generateRoster`, `validate` (central validator), `coveragePct`, `suggestBackups`, `markUnavailable`, `applyResolution`
- `src/data/sample.ts` – 33 employees, 4 pods (4 leads), 20 brands (16 single-resource = 80%, 4 with 2–3 staff), 12 backup-pool staff, mixed calendars, holidays, leaves, comp-off
- `supabase/migrations/0001_schema.sql` – normalised schema, UUID PKs, FKs, unique constraints, indexes, RLS (read: authenticated; write: admin/manager)
- `npm run seed:sql` → `supabase/seed.sql`; `npm test` → vitest (9 tests)
- `app/api/roster/generate` – REST endpoint over the engine

## Setup
`npm install`, copy `.env.example` to `.env.local`, run the migration then `seed.sql` in Supabase SQL editor, `npm test`, `npm run dev` (open http://localhost:3000). Deploy: push to GitHub, import in Vercel. Service-role key is server-only.

## Assessment answers (current state)
1. **Modelling:** employees↔processes many-to-many (`employee_process_assignments`, role PRIMARY/BACKUP); brand→processes 1:N; processes carry their own calendar and minimum coverage (incl. per-weekday); pods group employees, with a lead FK. Brand / process / employee calendars are separate.
2. **Generation:** per day, open processes (by calendar+holidays) are staffed scarcest-first through three passes: primaries respecting weekly off → add backups → allow weekly-off override. Hard blocks (leave, comp-off, unavailability) are never overridden. Result goes through `validate`.
3. **Single vs multi:** single-resource brands rely on the primary plus backup pool; multi-resource brands share load by fewest days worked.
4. **Unavailability:** `markUnavailable` records it, lists affected entries, recomputes gaps, ranks backups (free before weekly-off). It returns a *proposal*; `applyResolution` runs only on manager approval, revalidates and emits an audit record.
5. **Conflicts:** unresolved coverage gaps are returned as CRITICAL conflicts with a resolution hint; the roster is partial, never silently invalid.
6. **Automation vs human:** generation, validation, suggestions automated; publishing, resolution approval and overrides stay with managers.
7. **Scaling:** engine is O(days × processes × assignments); index assignments by process and run generation in a worker/queue at 2× scale.
8. **One more week:** UI + Supabase loaders/persistence, auth screens, fairness weekend balancing, CSV export, DB-level tests.

## Assumptions
One brand per employee per day (that prevents overlaps); an employee covers all of their assigned open processes within that brand together; fixed weekly-off weekday per employee; a single `GENERAL` shift.

## Limitations (not done)
Login/auth, Supabase persistence (data lives in browser localStorage), DB relationship tests, deployment (run `vercel`), demo video, CSV/Excel/n8n. Newly added brand names are not persisted across reloads. Pod/lead CRUD screens are not built; pods exist in schema and seed.
