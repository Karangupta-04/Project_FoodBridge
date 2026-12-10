# FoodBridge — Agent Instructions

You are working in the FoodBridge repository, a React/Vite surplus-food redistribution SPA.

## Mandatory steps before every development task
1. Read `AGENTS.md` (this file).
2. Read `PROJECT_CONTEXT.md` (the single authoritative project-memory and handover document).
3. Inspect the relevant source code (`src/` and `supabase/schema.sql` as needed) rather than assuming docs are current.
4. Check `git status` (if Git is initialized) and avoid overwriting uncommitted work.
5. Understand the existing architecture and identify whether the app is in Demo Mode or Supabase Live Mode before editing.
6. For non-trivial changes, state the approach and files likely to change before editing.

## Project constraints
- Keep the existing stack: React 18, Vite, JavaScript/JSX, React Router, Tailwind, Lucide, Leaflet and Supabase JS.
- Do not migrate frameworks or introduce a separate backend without explicit approval.
- Keep `src/services/dataService.js` as the data-access abstraction unless a documented architectural change is approved.
- Preserve both Demo Mode and Supabase Live Mode behavior. New data features should have parity in both modes where applicable.
- Respect existing role names and database enum values.
- Preserve current routes and role protections unless the task explicitly changes them.
- Follow existing component patterns, Tailwind styling and responsive UI conventions.

## Safety and security
- Never print, commit, hardcode or expose credentials, tokens, service-role keys or `.env` contents.
- `VITE_` variables are exposed to browser bundles; only browser-safe public credentials belong there.
- Do not weaken RLS or bypass authorization to make a UI feature work.
- Treat client route guards as UX, not authorization.
- Review `supabase/schema.sql` before changing database behavior.
- Ask before destructive SQL, schema migrations, data deletion, auth/security changes or broad refactors.
- Demo profiles and sample records are fictional seed data, not real verified organizations.
- Validate food quantity, expiry, storage/handling and handover details; avoid making unsupported food-safety claims.

## Implementation standards
- Make the smallest coherent change that solves the task.
- Do not rewrite working modules or perform unrelated formatting.
- Reuse existing components/utilities before adding dependencies.
- Avoid duplicate business logic and duplicate data fetching.
- Handle loading, empty, error and success states.
- Validate user input at the UI and, where appropriate, database boundary.
- Keep status transitions consistent with the SQL enums and service methods.
- Consider concurrency and authorization for requests, inventory and volunteer claims.
- Do not assume a README claim proves a feature works; verify it.

## Validation
- Available scripts: `npm run dev`, `npm run build`, `npm run preview`.
- There are currently no test or lint scripts in `package.json`.
- Run `npm run build` after code changes when dependencies are available.
- Run targeted manual checks for changed workflows where possible.
- Report commands actually run and their exact outcomes. Never claim tests passed if they were not run.

## Mandatory documentation & handover protocol (after every meaningful task)
`PROJECT_CONTEXT.md` is the **single authoritative project-memory file** for FoodBridge (superseding legacy `PROJECT_MEMORY.md`, `ARCHITECTURE.md`, `TODO.md`, and `DEVELOPMENT_LOG.md`, which are preserved for historical reference only—do not create competing memory files).

A task is **not considered fully completed** until its corresponding `PROJECT_CONTEXT.md` update is completed:
1. Update `PROJECT_CONTEXT.md` sections as applicable:
   - Update **Feature Implementation Status** (Section F).
   - Record relevant code changes, file paths, and components.
   - Document any database, schema, or architecture changes (Section D / C).
   - Record bugs fixed and newly discovered issues (Section I).
   - Update **Pending Tasks and Roadmap** (Section J).
   - Update **Latest Project State** (Section L).
   - Append a factual, chronological entry to **Development History** (Section H) without inventing dates or history.
2. Verify that `PROJECT_CONTEXT.md` accurately reflects the actual code.
3. If a task is unsuccessful or partially completed, document what happened and what remains unfinished in `PROJECT_CONTEXT.md`.
4. If another AI assistant modified the repository, reconcile `PROJECT_CONTEXT.md` against the actual code before continuing.
5. Mark unknowns as unknown rather than guessing.

## Collaboration
- Assume another coding agent may use this same repository. Check `git status` and inspect recent changes before editing if Git is available.
- Do not overwrite uncommitted user work.
- Avoid simultaneous edits to the same files by different agents.
- Summarize changed files, behavior, validation and remaining risks at completion.
