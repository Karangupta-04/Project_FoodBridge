# FoodBridge — Project Memory & Handover

## 1. Project identity
- **Name:** FoodBridge
- **Purpose:** Hyperlocal surplus-food redistribution platform connecting food providers (restaurants, hostels, caterers, bakeries), NGOs/shelters and volunteer couriers.
- **Tagline in README:** “Rescue surplus food. Connect communities. Reduce waste.”
- **Primary workflow:** Provider publishes surplus listing → NGO discovers and requests it → provider approves/rejects → delivery task is created for volunteer delivery (or self-pickup flow) → volunteer claims and advances delivery → completion/activity is reflected in dashboards.
- **Current repository evidence:** React/Vite single-page application with a dual backend mode (browser-local demo data or Supabase live backend).
- **Important:** The project README describes intended capabilities. The code has not been functionally tested as part of this handover. Do not assume every documented flow is bug-free.

## 2. Tech stack (verified from package.json and source)
- React 18.3.1, React DOM 18.3.1
- Vite; `@vitejs/plugin-react`
- React Router DOM 6.28.0
- Tailwind CSS 3.4.17, PostCSS, Autoprefixer
- Supabase JS 2.49.1
- Leaflet 1.9.4 and lucide-react 0.475.0
- JavaScript/JSX, ES modules (`"type": "module"`)
- Deployment config: Vercel SPA rewrite (`vercel.json`)
- No separate server/API service is present in this repository. In live mode the browser talks directly to Supabase.

## 3. Runtime modes
### Demo mode
- Active when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are not configured with usable values.
- Data is stored in browser `localStorage`.
- Storage keys in `src/services/dataService.js`: `foodbridge_demo_v1` (database snapshot) and `foodbridge_demo_user_id` (demo session).
- Initial sample data is in `src/data/demoSeed.js`.
- Demo personas include provider, NGO, volunteer and admin roles. Demo sample locations/data are centered around Bengaluru.
- Demo mode is useful for a local/hackathon walkthrough but is not a production backend and browser data is not shared between users/devices.

### Supabase live mode
- `src/lib/supabase.js` initializes Supabase only when both Vite environment variables are present and do not contain the example placeholders.
- Auth uses Supabase Auth; application data is stored in PostgreSQL; images use the `food-images` Storage bucket.
- Schema, triggers, RLS and storage policies are defined in `supabase/schema.sql`.
- Setup instructions are in `SUPABASE_SETUP.md`.
- Required environment variable names: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.
- `.env.example` contains placeholders only. Never commit actual `.env` values or secrets.

## 4. Roles and route map
Routes in `src/App.jsx`:
- `/` — LandingPage
- `/explore` — ExplorePage
- `/auth` — AuthPage
- `/profile` — authenticated ProfilePage
- `/dashboard/provider` — provider-capability dashboard (original Providers + Volunteers who activated Provider capability)
- `/dashboard/ngo` — NGO-only dashboard
- `/dashboard/volunteer` — volunteer-capability dashboard (original Volunteers + Providers who activated Volunteer capability)
- `/dashboard/admin` — admin-only dashboard
- Unknown routes redirect to `/`.

`AuthProvider` in `src/context/AuthContext.jsx` exposes profile/loading/live-mode state and sign-in, demo persona sign-in, sign-up, sign-out, profile refresh, capability activation (`activateCapability`) and demo reset operations. `ProtectedRoute` enforces authentication and allowed capabilities (`hasCapability`) at the client route layer. Treat client-side route guards as UX, not a substitute for database authorization; RLS is essential.

## 5. Main source structure
- `src/App.jsx`: app shell, routing, AuthProvider, navbar/footer.
- `src/main.jsx`: React root and global CSS.
- `src/index.css`: global styles / Tailwind entry.
- `src/context/AuthContext.jsx`: auth/profile context.
- `src/lib/supabase.js`: Supabase client setup and mode detection.
- `src/services/dataService.js`: central data-access layer. Branches between Supabase queries and local demo storage.
- `src/data/demoSeed.js`: sample profiles/listings/requests/deliveries/activity logs.
- `src/services/geocodingService.js`: location autocomplete search, reverse geocoding, and nearby landmark lookup via Geoapify (optional `VITE_GEOAPIFY_API_KEY`) or Photon (Komoot) + OpenStreetMap Nominatim.
- `src/utils/formatters.js`: formatting, distance/ETA calculations, coordinate validation helpers, and image compression helpers (includes `compressImageToDataUrl` used by data service).
- `src/components/common/`: FoodImage, ProtectedRoute, StatCard, StatusBadge, VerificationBanner, DualRoleWorkspaceBar.
- `src/components/layout/`: Navbar, Footer.
- `src/components/map/`: FoodBridgeMap (unified React Leaflet map supporting `browse`, `picker`, and `route` modes), mapIcons, plus thin FoodMap and LocationPickerMap wrappers.
- `src/components/ngo/`: RequestFoodModal.
- `src/pages/`: LandingPage, ExplorePage, AuthPage, ProfilePage, ProviderDashboard, NgoDashboard, VolunteerDashboard, AdminDashboard.
- `supabase/schema.sql` and `supabase/migrations/20261211_dual_role_capabilities.sql`: PostgreSQL schema, enums, triggers, `user_capabilities` dual-role mapping table, `has_capability()` RLS helper, self-delivery constraint, RLS and Storage bucket/policies.
- `supabase/seed.sql`: comments/instructions for promoting admin and verifying demo/test accounts; it does not insert auth users.
- `SUPABASE_SETUP.md`: backend setup guide.
- `vercel.json`: all routes rewrite to `/index.html`.

## 6. Data model (from supabase/schema.sql)
Enums:
- `user_role`: provider, ngo, volunteer, admin
- `verification_status`: pending, verified, rejected
- `listing_status`: available, requested, reserved, in_transit, completed, expired, cancelled
- `request_status`: pending, approved, rejected, in_transit, completed, cancelled
- `delivery_status`: awaiting_volunteer, claimed, picked_up, delivered, cancelled

Tables:
1. `profiles`
   - `id` UUID PK referencing `auth.users(id)` with cascade delete
   - email, full_name, organization_name, registration_number, role, verification_status, phone, address, latitude, longitude, capacity_note, created_at, updated_at
2. `food_listings`
   - UUID id; provider_id → profiles; title, description, category, dietary_tags, quantity_value, quantity_unit, servings_estimate, prepared_at, expires_at, pickup_address, latitude, longitude, pickup_instructions, image_url, status, timestamps
   - category check: Cooked Meals, Bakery & Bread, Produce & Groceries, Packaged / Dry
3. `food_requests`
   - UUID id; listing_id → food_listings; ngo_id → profiles; requested_servings, delivery_preference (`volunteer` or `self_pickup`), status, ngo_notes, provider_response_note, timestamps
4. `delivery_tasks`
   - UUID id; listing_id → food_listings; request_id unique → food_requests; provider_id, ngo_id, optional volunteer_id; status, claimed_at, picked_up_at, delivered_at, delivery_notes, timestamps
5. `activity_logs`
   - UUID id; optional actor_id → profiles; action, entity_type, optional entity_id, summary, created_at
6. `user_capabilities`
   - UUID id; user_id → profiles; capability (`provider` | `volunteer`), activated_at, unique `(user_id, capability)`. Preserves `profiles.role` as the immutable primary role while enabling dual-role Provider <-> Volunteer workflows on the same account.

The schema also defines `set_updated_at()` triggers for updated tables and an `on_auth_user_created` trigger/function to create a profile after auth signup. Inspect exact SQL before changing schema or policies.

## 7. Data service operations (observed in src/services/dataService.js)
- Demo utilities: `resetDemoData`, `getDemoPersonas`
- Authentication/profile: `getCurrentProfile`, `signIn`, `signInAsDemoPersona`, `signUp`, `signOut`, `updateProfile`, `activateCapability`
- Food listing: `uploadFoodImage`, `listListings`, `createListing`, `updateListing`, `updateListingStatus`, `deleteListing`
- Requests: `listRequests`, `createRequest`, `respondToRequest`, `confirmSelfPickupComplete`
- Delivery: `listDeliveries`, `claimDelivery`, `advanceDelivery`
- Admin/analytics: `listUsers`, `verifyUser`, `listActivityLogs`, `getPlatformStats`

Keep data access in this service unless there is a deliberate architectural decision to change it. Preserve parity between demo and Supabase modes when adding user-facing workflows.

## 8. Existing sample data
`src/data/demoSeed.js` supplies sample users, listings, requests, deliveries and activity logs. It includes four role types and sample Bengaluru-area addresses/coordinates. These are mock/demo records, not verified real organizations or live inventory. Demo IDs are prefixed with `demo-`.

## 9. Setup and commands
- Install: `npm install`
- Development: `npm run dev`
- Production build: `npm run build`
- Preview built app: `npm run preview`
- No test or lint scripts are defined in the current `package.json`.
- Local default: Vite dev server at `http://localhost:5173` (unless port changes).
- Supabase setup: follow `SUPABASE_SETUP.md`, run `supabase/schema.sql` in Supabase SQL Editor, configure `.env` using `.env.example`, then restart Vite.
- README says Vercel deployment uses Vite preset and `vercel.json` for SPA routing.

## 10. Security and engineering cautions
- Do not expose service-role keys or other privileged credentials in frontend code. The Vite `VITE_` variables are client-exposed; only use the Supabase anon/public key intended for browser use, with correct RLS.
- Never commit `.env`.
- Review every RLS policy in `supabase/schema.sql` before production. In particular, policies allowing broad reads/updates (e.g. public listing reads, activity log reads, and volunteer-related request/listing visibility or update predicates) deserve a deliberate least-privilege review. Do not silently loosen policies to make a UI flow work.
- Check role and verification checks in both UI and database policy.
- Validate food quantity, expiry, pickup details, image upload size/type and status transitions.
- Food safety is core to the product: do not imply that an item is safe solely because it is listed. Consider clear handling, preparation-time, expiry, storage and handover information.
- Avoid using demo personas or demo localStorage as proof of live authentication or multi-user functionality.
- Treat all sample identities, contact details and coordinates as fictional demo data.
- No secrets were intentionally copied into this handover.

## 11. Current known state and unknowns
Verified from repository:
- Project contains the described React/Vite frontend, data service, demo seed data, Supabase SQL and Vercel config.
- `package.json` has `dev`, `build`, and `preview` scripts only.
- No test/lint scripts are configured.
- `.env.example` uses placeholder Supabase values.
Not established by ZIP inspection:
- Whether the app currently builds successfully in the user's environment.
- Whether a live Supabase project has been created/configured or schema applied.
- Whether Supabase signup, RLS, Storage and every role workflow work end-to-end.
- Whether deployed Vercel environment variables are configured.
- Whether the UI has runtime/browser errors.
- Historical prompt/chat decisions not represented in repository files.
- Actual project progress beyond what can be inferred from current source code.
Do not invent answers to these unknowns. Ask the user or inspect the relevant live environment when needed.

## 12. Working agreement for future AI agents
1. Read `AGENTS.md`, this file, `ARCHITECTURE.md`, `TODO.md` and relevant source before editing.
2. First explain the proposed change and identify files likely to be affected for non-trivial tasks.
3. Do not rewrite working modules or change frameworks without explicit need and approval.
4. Keep existing visual design and responsive behavior unless asked to redesign.
5. Preserve demo/live mode parity.
6. Keep business logic and Supabase operations in `src/services/dataService.js` where appropriate.
7. Respect existing roles, status enums, foreign keys and RLS.
8. Do not add dependencies for functionality already supported by current stack.
9. Do not fabricate API keys, data, user history or test results.
10. Run available checks (`npm run build`; add tests only when appropriate) and report exact outcomes.
11. Update `TODO.md`, `DEVELOPMENT_LOG.md`, and architecture/memory docs after meaningful changes.
12. Ask before destructive operations, database migrations, broad refactors or changes to auth/security semantics.
