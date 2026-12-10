# FoodBridge — Development Log / Handover Snapshot

## Scope and evidence
This log is reconstructed from the uploaded repository ZIP. The ZIP does not include Antigravity conversation history, so earlier prompts, decisions and dated milestones cannot be reliably reconstructed. No dates are inferred.

## Repository snapshot
- Project: FoodBridge — Smart Surplus Food Redistribution Platform.
- Frontend: React 18 + Vite + Tailwind CSS + React Router.
- Maps: Leaflet.
- Backend option: Supabase Auth, PostgreSQL, RLS and Storage.
- Demo fallback: localStorage with seeded sample records.
- Hosting configuration: Vercel SPA rewrite.
- Application code is organized into pages, common/layout/map/NGO components, context, data, services, utils and Supabase SQL.

## Capabilities represented in current code
- Public landing and explore pages.
- Authentication and profile management.
- Role-specific dashboards for provider, NGO, volunteer and admin.
- Provider food listings and request response operations.
- NGO listing discovery and food requests.
- Volunteer delivery task claim/progression.
- Admin user verification and platform monitoring.
- Map/location components.
- Demo data for all major roles and workflows.
- Supabase schema, triggers, RLS and Storage setup.

## Architecture decisions visible in repository
1. Single React/Vite SPA; no separate custom API server.
2. `dataService.js` abstracts Demo Mode and Supabase Live Mode.
3. Demo Mode is automatically selected when usable Supabase environment variables are absent.
4. Demo records are stored in browser localStorage.
5. Supabase is the live auth/database/storage provider.
6. Role dashboards are protected in the client and database policies provide live-mode authorization.
7. Vercel rewrite supports client-side routes.

## Current implementation snapshot
The above files and capabilities exist in the ZIP. This does not establish that every path has been run successfully or that live Supabase policies are correct in deployment.

## Verification not performed during this handover
- Dependency installation.
- Vite production build.
- Browser walkthrough.
- Live Supabase setup or RLS tests.
- Vercel deployment test.
- Automated tests (none are defined in package scripts).

## Historical context unavailable
- Exact Antigravity prompts and conversation decisions.
- Dates of feature implementation.
- Which features were generated in one pass vs manually modified.
- Any prior bug reports or fixes not recorded in repository files.

## Map & location system upgrade (current session)
- Replaced separate raw Leaflet implementations with a single reusable React Leaflet component (`src/components/map/FoodBridgeMap.jsx`) and custom pin/GPS/route icons (`src/components/map/mapIcons.js`), retaining `FoodMap.jsx` and `LocationPickerMap.jsx` as thin wrappers.
- Configured CARTO Voyager light basemap tiles via `VITE_CARTO_API_KEY` (`?key=...`) with an OpenStreetMap Standard toggle and automatic keyless fallback to OpenStreetMap Standard when `VITE_CARTO_API_KEY` is absent or tile errors occur, plus `ResizeObserver` / `IntersectionObserver` `invalidateSize` handling for tabs and modals.
- Added `src/services/geocodingService.js` for real location autocomplete, reverse geocoding, and nearby landmarks using Photon + OpenStreetMap Nominatim (or optional `VITE_GEOAPIFY_API_KEY`), with `.env.example` documentation.
- Added coordinate validation helpers in `src/utils/formatters.js` and `dataService.updateListing` (with Demo Mode and Supabase Live Mode parity) in `src/services/dataService.js`.
- Upgraded map and location workflows across `AuthPage.jsx`, `ProfilePage.jsx`, `ProviderDashboard.jsx` (listing create + edit), `ExplorePage.jsx` (GPS/search distance sorting, radius filter, details modal), `NgoDashboard.jsx` (Discover map + Request/Delivery route tracking), `VolunteerDashboard.jsx`, `LandingPage.jsx`, and `RequestFoodModal.jsx`.

## Registration workflow update (optional registration ID for Provider & Volunteer)
- Updated `src/pages/AuthPage.jsx` so `registration_number` (`FSSAI / License ID (Optional)` for `provider`, `Driver / Volunteer ID (Optional)` for `volunteer`) is no longer `required` during signup, while preserving `required` validation for `ngo` (`NGO Registration ID`) and all other registration fields.
- Updated `src/services/dataService.js` (`signUp`) to normalize blank/whitespace `registration_number` values to `null` for both Supabase Live Mode metadata and Demo Mode localStorage profiles (removing the `'PENDING-ID'` fallback).
- Verified `supabase/schema.sql` already defines `public.profiles.registration_number` as nullable `text` with no `NOT NULL` or `CHECK` constraints, and `public.handle_new_user()` inserts `new.raw_user_meta_data ->> 'registration_number'` without requiring a value.
