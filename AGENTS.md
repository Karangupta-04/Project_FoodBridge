# FoodBridge — Agent Instructions

You are working in the FoodBridge repository, a React/Vite surplus-food redistribution SPA.

## Mandatory first steps
1. Read `PROJECT_MEMORY.md`, `ARCHITECTURE.md`, `TODO.md`, `DEVELOPMENT_LOG.md` and `README.md`.
2. Inspect the relevant implementation before proposing or editing code.
3. Identify whether the app is in Demo Mode or Supabase Live Mode for the task.
4. For non-trivial changes, state the approach and files likely to change before editing.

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

## Documentation
After meaningful changes, update the relevant sections of `PROJECT_MEMORY.md`, `ARCHITECTURE.md`, `TODO.md` and `DEVELOPMENT_LOG.md`.
Keep `DEVELOPMENT_LOG.md` factual and chronological; do not invent dates or previous decisions.
Mark unknowns as unknown rather than guessing.

## Collaboration
- Assume another coding agent may use this same repository. Check `git status` and inspect recent changes before editing if Git is available.
- Do not overwrite uncommitted user work.
- Avoid simultaneous edits to the same files by different agents.
- Summarize changed files, behavior, validation and remaining risks at completion.
