# FoodBridge — Architecture

## High-level architecture

```text
Browser
  └─ React 18 SPA (Vite)
       ├─ React Router routes
       ├─ AuthContext (profile/session state)
       ├─ Pages and reusable components
       ├─ Map UI (Leaflet / OpenStreetMap)
       └─ dataService abstraction
            ├─ Demo adapter: localStorage + demoSeed.js
            └─ Live adapter: Supabase JS client
                 ├─ Supabase Auth
                 ├─ PostgreSQL tables + RLS + triggers
                 └─ Supabase Storage: food-images

Deployment: Vercel static hosting + SPA rewrite
```

There is no separate Node/Express backend in this repository. In live mode, the frontend calls Supabase directly using the browser-safe anon key; PostgreSQL RLS is therefore a critical security boundary.

## Application boot and routing
1. `src/main.jsx` mounts `<App />` inside React `StrictMode` and imports `index.css`.
2. `src/App.jsx` wraps the application in `AuthProvider` and `BrowserRouter`.
3. Shared Navbar and Footer surround the route outlet.
4. `ProtectedRoute` protects profile and role dashboards.
5. Role dashboard paths:
   - `/dashboard/provider`
   - `/dashboard/ngo`
   - `/dashboard/volunteer`
   - `/dashboard/admin`

## Authentication and profile state
- `src/context/AuthContext.jsx` stores `profile` and `loading`.
- Initial `refreshProfile()` calls `dataService.getCurrentProfile()`.
- In live mode, Supabase auth state changes trigger a profile refresh.
- Sign-in/sign-up/sign-out and demo persona switching delegate to `dataService`.
- `src/lib/supabase.js` decides whether live mode is configured based on `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.

## Data access boundary
`src/services/dataService.js` is the central adapter. Components/pages should call its methods rather than independently implementing demo storage and Supabase queries.

Demo path:
- Reads/writes one localStorage JSON document (`foodbridge_demo_v1`).
- Demo session stored under `foodbridge_demo_user_id`.
- Initial records are cloned from `src/data/demoSeed.js`.
- Helpers enrich listing/request/delivery records with related profiles and entities.

Live path:
- Supabase JS client queries the corresponding `public` tables.
- Auth uses Supabase Auth.
- Food images use Supabase Storage.
- RLS policies in `supabase/schema.sql` govern browser access.

## Core domain flows

### Provider
- Maintains provider profile.
- Creates food listing with quantity, servings, category, dietary tags, preparation/expiry times, pickup address/coordinates, instructions and optional image.
- Reviews incoming NGO requests and responds.
- Listing status is represented by `listing_status`.

### NGO
- Explores available listings using list/map UI and filters.
- Requests servings from a listing, selecting volunteer delivery or self-pickup preference.
- Tracks request and delivery state.

### Volunteer
- Views delivery tasks.
- Claims an unassigned task.
- Advances task through claimed, picked_up and delivered states.

### Admin
- Reviews users and verification status.
- Views listings, platform statistics and activity logs.

These are the intended/implemented product workflows reflected in README, route components and data service. End-to-end operation against a real Supabase project remains unverified.

## Database relationship overview

```text
auth.users
    │ 1:1
    ▼
profiles
    ├── 1:N user_capabilities (user_id; unique (user_id, capability))
    ├── 1:N food_listings (provider_id)
    ├── 1:N food_requests (ngo_id)
    ├── 1:N delivery_tasks (provider_id / ngo_id / volunteer_id; chk_delivery_volunteer_not_provider)
    └── 1:N activity_logs (actor_id)

food_listings
    └── 1:N food_requests
              └── 0:1 delivery_tasks (request_id is UNIQUE)
```

### Tables
- `profiles`: application identity, primary `role`, verification, organization and location.
- `user_capabilities`: secondary dual-role capabilities (`provider` / `volunteer`) mapped to `profiles.id` without mutating `profiles.role`.
- `food_listings`: surplus food offers.
- `food_requests`: NGO requests against listings.
- `delivery_tasks`: logistics record for an approved request (with `chk_delivery_volunteer_not_provider` preventing self-delivery).
- `activity_logs`: audit/impact activity stream.

See `supabase/schema.sql` for exact columns, constraints, indexes, triggers and RLS. This overview is not a replacement for the SQL source.

## Storage and maps
- Supabase Storage bucket: `food-images` (configured public in schema).
- Unified React Leaflet map component: `src/components/map/FoodBridgeMap.jsx` (with `src/components/map/mapIcons.js` and backwards-compatible `FoodMap.jsx` / `LocationPickerMap.jsx` wrappers).
- Default light map style uses CARTO Voyager tiles when `VITE_CARTO_API_KEY` (or `VITE_MAP_TILE_URL`) is configured, with an OpenStreetMap Standard street-detail toggle and automatic keyless fallback to OpenStreetMap Standard when `VITE_CARTO_API_KEY` is omitted or tiles error.
- Location search, autocomplete, reverse geocoding, and nearby landmarks live in `src/services/geocodingService.js`, using optional `VITE_GEOAPIFY_API_KEY` or Photon + OpenStreetMap Nominatim by default.

## Deployment
- Vite builds the frontend.
- `vercel.json` rewrites all paths to `/index.html` for client-side routing.
- Environment variables must be configured in Vercel for live Supabase mode; omitting them yields demo mode.

## Extension guidelines
- Put data operations in `dataService.js`, keeping demo and live implementations aligned.
- Put cross-page session/profile behavior in `AuthContext`.
- Keep route access checks in `ProtectedRoute` and enforce the actual authorization in RLS.
- Keep map rendering in map components.
- Use existing Tailwind tokens/styles and Lucide icons rather than introducing a parallel UI system.
- For schema changes, update SQL, data service, UI and docs together; plan migration/backward compatibility.
