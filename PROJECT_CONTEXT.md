# FoodBridge — Authoritative Project Context & AI Handover

> **Single Source of Truth:** This file is the authoritative project-memory and engineering handover document for **FoodBridge**. It is designed to be read before any development task and updated after every meaningful change by any AI coding assistant (Antigravity, OpenAI Codex, Cursor, Claude, etc.) or human developer.

---

## A. Project Overview

- **Project Name:** FoodBridge — Smart Surplus Food Redistribution Platform
- **Tagline:** *"Rescue surplus food. Connect communities. Reduce waste."*
- **Problem Statement:** Restaurants, student hostels, bakeries, and event caterers frequently generate safe, edible surplus food with short shelf-life windows, while local NGOs, shelters, and community kitchens lack real-time visibility into nearby surplus and coordinated last-mile transport.
- **Solution:** A hyperlocal, role-based web application that lets verified Food Providers publish time-sensitive surplus batches with location pins and expiry windows, enables verified NGOs to discover and request batches by distance and urgency, dispatches Riding Saviors (community couriers) for pickup-to-dropoff delivery, and gives Administrators verification and operational oversight.
- **Target Audience:**
  - Surplus food generators (restaurants, hostel messes, caterers, bakeries, grocers)
  - Food-insecure support organizations (NGOs, shelters, community kitchens)
  - Community last-mile couriers (**Riding Saviors**)
  - Platform trust & safety administrators
- **User Roles (Internal ID → Display Name):**
  - `provider` → **Food Provider**
  - `ngo` → **NGO / Shelter**
  - `volunteer` → **Riding Savior**
  - `admin` → **Platform Admin**
- **Main Objectives:**
  1. Minimize surplus food spoilage via urgency-indexed discovery (`Critical <2h`, `Urgent <4h`, `Fresh`).
  2. Enforce organizational trust via Admin verification and PostgreSQL Row Level Security (RLS).
  3. Support seamless local/hackathon evaluation in **Demo Mode** (`localStorage`) alongside full **Supabase Live Mode**.
- **Current Development Stage:** Feature-complete MVP / hackathon-ready React SPA with dual Demo/Live data layer, unified React Leaflet mapping/geocoding, dark/light theme support, and hCaptcha-protected live auth. Live end-to-end Supabase deployment and automated test suite remain pending validation.

---

## B. Technology Stack

- **Frontend Framework & Routing:**
  - `react` (`^18.3.1`), `react-dom` (`^18.3.1`)
  - `react-router-dom` (`^6.28.0`)
  - `vite` + `@vitejs/plugin-react` (`^4.3.4`), ES modules (`"type": "module"`)
- **Styling & Icons:**
  - `tailwindcss` (`^3.4.17`), `postcss` (`^8.4.49`), `autoprefixer` (`^10.4.20`)
  - `lucide-react` (`^0.475.0`)
  - Dark mode via Tailwind `darkMode: 'class'` (`ThemeContext.jsx`)
- **Maps & Geocoding:**
  - `leaflet` (`^1.9.4`) + `react-leaflet` (`^4.2.1`)
  - Basemap tiles: CARTO Voyager (optional `VITE_CARTO_API_KEY`) with automatic keyless fallback to OpenStreetMap Standard tiles
  - Geocoding / reverse geocoding / nearby landmarks: `src/services/geocodingService.js` using Photon (Komoot) + OpenStreetMap Nominatim, or optional Geoapify (`VITE_GEOAPIFY_API_KEY`)
- **Backend & Security (BaaS — No separate custom Node/Express server):**
  - `@supabase/supabase-js` (`^2.49.1`)
  - Supabase Authentication (Email/Password + `on_auth_user_created` trigger)
  - `@hcaptcha/react-hcaptcha` (`^2.2.0`) for live Supabase Auth sign-in/sign-up
  - Supabase PostgreSQL database with Row Level Security (RLS)
  - Supabase Storage (`food-images` public bucket)
- **Deployment Configuration:**
  - Vercel static SPA hosting (`vercel.json` rewrites all routes `/(.*)` to `/index.html`)
- **NPM Scripts (`package.json`):**
  - `npm run dev` — start Vite dev server (`http://localhost:5173`)
  - `npm run build` — production bundle
  - `npm run preview` — preview production build
  - *Note:* No `test` or `lint` scripts exist in `package.json`.

---

## C. Project Architecture

### Folder Structure
```text
Project_FoodBridge/
├── .env.example                    # Placeholder env var template (never commit .env)
├── AGENTS.md                       # Mandatory rules & handover protocol for AI agents
├── ARCHITECTURE.md                 # Legacy architecture notes (superseded by PROJECT_CONTEXT.md)
├── DEVELOPMENT_LOG.md              # Legacy reconstructed log (preserved for reference)
├── HANDOVER_README.md              # Legacy handover entrypoint
├── PROJECT_CONTEXT.md              # Authoritative project memory & handover (this file)
├── PROJECT_MEMORY.md               # Legacy memory snapshot (migrated here)
├── README.md                       # Project introduction & quick-start guide
├── SUPABASE_SETUP.md               # Step-by-step Supabase setup instructions
├── TODO.md                         # Legacy roadmap (migrated & maintained here)
├── index.html                      # Entry HTML, Google Fonts, Leaflet CSS
├── package.json                    # Dependencies & Vite scripts
├── postcss.config.js               # PostCSS config
├── tailwind.config.js              # Theme palette (#176B4D, #43A875, #F8FAF7), darkMode: 'class'
├── vercel.json                     # Vercel SPA rewrite
├── vite.config.js                  # Vite dev server config
├── supabase/
│   ├── schema.sql                  # Enums, tables, triggers, RLS helper functions, RLS & Storage policies
│   ├── seed.sql                    # SQL snippets for admin promotion & test account verification
│   ├── functions/
│   │   └── compare-delivery-images/
│   │       └── index.ts            # Deno Edge Function for backend CV photo similarity comparison
│   └── migrations/
│       ├── 20261211_dual_role_capabilities.sql # Additive dual-role user_capabilities migration + RLS + schema reload
│       ├── 20261211_fix_verification_and_food_listings_permissions.sql # Table GRANTs, rejection_reason, admin_verify_user RPC, safe partner RPCs & tightened RLS
│       ├── 20261212_two_stage_camera_verification.sql # Independent delivery_status & image_comparison_status, private delivery-verification bucket, audit & notifications
│       ├── 20261212_image_comparison_outcomes_and_retry.sql # 3-way comparison outcomes (Matched / Not Matched / Review Required), Comparison Failed & retry RPC
│       ├── 20261212_allow_self_delivery_dual_role.sql # Allow dual-role Provider/Riding Saviour accounts to claim and deliver own listings
│       ├── 20261212_platform_settings_co2_factor.sql # Additive platform_settings table (co2_factor_per_meal = 1.15), RLS & updated get_platform_stats() RPC
│       ├── 20261212_food_preparation_type.sql # Nullable legacy-safe Raw/Cooked classification + insert/update trigger
│       └── 20261213_food_rescue_journey_and_recognition.sql # Food Rescue Journey: leaderboard_visible, completed_at, ranking flags/adjustments, certificates, sponsorships, thank-you notes, mentorship tips & public-safe RPCs
│       └── 20261213_recognition_ngo_provider_and_notes.sql # Additive NGO recognition for Food Providers & Riding Saviors, NGO-only thank-you notes, and NGO self-pickup progress
└── src/
    ├── App.jsx                     # ThemeProvider, AuthProvider, BrowserRouter, route definitions (incl. /leaderboard, /certificates/:code)
    ├── main.jsx                    # React 18 root mount
    ├── index.css                   # Tailwind layers, component classes, dark-mode surface overrides
    ├── lib/
    │   └── supabase.js             # Safe Supabase client initialization & isSupabaseConfigured check
    ├── config/
    │   ├── impact.js               # CO2_FACTOR_PER_MEAL (1.15), MONTHLY_CO2_GOAL_KG (10000), shared CO₂ helpers
    │   └── journey.js              # Food Rescue Journey thresholds, tenure milestones, anti-gaming caps, community goals & pure helpers
    ├── context/
    │   ├── AuthContext.jsx         # Session, profile state, demo persona switching, signIn/signUp/signOut
    │   ├── LanguageContext.jsx     # Bilingual EN/HI state persisted in localStorage ('foodbridge_language') + t() helper
    │   └── ThemeContext.jsx        # Light/dark theme state persisted in localStorage ('foodbridge_theme')
    ├── data/
    │   └── demoSeed.js             # Fictional Bengaluru sample profiles, listings, requests, deliveries, verification events, logs
    ├── i18n/
    │   └── translations.js         # Centralized English (en) & Hindi (hi) translation dictionary by section
    ├── services/
    │   ├── dataService.js          # Unified Demo/Supabase data-access adapter
    │   ├── geocodingService.js     # Address autocomplete, reverse geocoding & nearby landmarks
    │   └── journeyService.js       # Food Rescue Journey ranking, badges, certificates, sponsorships, notes & moderation (Demo/Live parity)
    ├── utils/
    │   ├── formatters.js           # ROLE_META, FOOD_CATEGORIES, DIETARY_OPTIONS, urgency, Haversine distance, image compression, delivery status helpers
    │   └── imageSimilarity.js      # Image validation & Demo Mode CV similarity engine matching Edge Function algorithm
    ├── components/
    │   ├── impact/
    │   │   ├── MonthlyCo2Gauge.jsx # Signup-page semicircle gauge vs 10,000 kg monthly goal
    │   │   └── Co2AvoidedTrend.jsx # Compact 6-month estimated CO₂ avoided line graph
    │   ├── common/
    │   │   ├── CameraCaptureModal.jsx # Live camera permission, capture, retake, and JPEG blob submission modal
    │   │   ├── DeliveryVerificationCard.jsx # Separate delivery_status & image_comparison_status card + signed photo viewer
    │   │   ├── DualRoleWorkspaceBar.jsx # Provider <-> Riding Savior activation CTA & dual-role mode switcher
    │   │   ├── FoodImage.jsx       # Image renderer with fallback placeholder
    │   │   ├── ProtectedRoute.jsx  # Client-side auth & capability route guard (UX only; RLS enforces authz)
    │   │   ├── StatCard.jsx        # KPI StatCard & EmptyState components
    │   │   ├── StatusBadge.jsx     # Status pill badges for listings, requests, independent delivery/comparison statuses, verification
    │   │   └── VerificationBanner.jsx # Pending/rejected verification notice + demo admin switch shortcut
    │   ├── layout/
    │   │   ├── Navbar.jsx          # Top-left theme toggle, brand, mode badge, nav links, demo role switcher
    │   │   └── Footer.jsx          # Footer with mode/security indicator
    │   ├── map/
    │   │   ├── FoodBridgeMap.jsx   # Unified React Leaflet map ('browse' | 'picker' | 'route' modes)
    │   │   ├── mapIcons.js         # Custom Leaflet divIcon markers for listings, GPS, and route pins
    │   │   ├── FoodMap.jsx         # Thin wrapper around FoodBridgeMap
    │   │   └── LocationPickerMap.jsx # Thin wrapper around FoodBridgeMap
    │   └── ngo/
    │       └── RequestFoodModal.jsx # NGO modal for requesting servings & choosing delivery method
    └── pages/
        ├── LandingPage.jsx         # Hero, live map preview, compact CO₂ gauge/trend under hero CTAs, impact KPIs, 1-click demo access, workflow steps
        ├── ExplorePage.jsx         # Public surplus discovery (split/list/map, radius/dietary/urgency filters)
        ├── AuthPage.jsx            # Sign in / Register org + LocationPicker + hCaptcha + Demo personas
        ├── ProfilePage.jsx         # Profile & organization location editor
        ├── ProviderDashboard.jsx   # Create/edit/expire/delete listings, review & accept/decline NGO requests
        ├── NgoDashboard.jsx        # Track requests/deliveries, confirm self-pickup, discover nearby surplus
        ├── VolunteerDashboard.jsx  # Riding Savior hub: claim missions, route map, pickup/delivery progression
        └── AdminDashboard.jsx      # Verify/reject orgs, category breakdown, activity logs, moderate listings
```

### Data Flow & Frontend-to-Backend Communication
- All UI pages/components interact with `src/services/dataService.js` rather than calling `supabase` or `localStorage` directly.
- `AuthContext.jsx` wraps `dataService` auth/profile operations and subscribes to `supabase.auth.onAuthStateChange` when `isSupabaseConfigured` is `true`.
- `ProtectedRoute.jsx` handles client-side route redirects (`/auth` if unauthenticated, or `ROLE_META[profile.role].dashboardPath` if neither primary role nor active `user_capabilities` matches `allowedRoles`).

---

## D. Database and Supabase

Defined in `supabase/schema.sql` (and `supabase/seed.sql` for manual SQL notes).

### SQL Enums
- `public.user_role`: `'provider' | 'ngo' | 'volunteer' | 'admin'`
- `public.verification_status`: `'pending' | 'verified' | 'rejected'`
- `public.listing_status`: `'available' | 'requested' | 'reserved' | 'in_transit' | 'completed' | 'expired' | 'cancelled'`
- `public.request_status`: `'pending' | 'approved' | 'rejected' | 'in_transit' | 'completed' | 'cancelled'`
- `public.delivery_status`: `'awaiting_volunteer' | 'claimed' | 'picked_up' | 'delivered' | 'verified' | 'cancelled'`

### Tables & Relationships
1. **`public.profiles`**
   - `id` (`uuid`, PK, FK → `auth.users(id) on delete cascade`)
   - `email` (`text not null`), `full_name` (`text not null`), `organization_name` (`text`), `registration_number` (`text`)
   - `role` (`public.user_role not null default 'ngo'`), `verification_status` (`public.verification_status not null default 'pending'`), `rejection_reason` (`text`)
   - `phone` (`text`), `address` (`text`), `latitude` (`double precision default 12.9716`), `longitude` (`double precision default 77.5946`), `capacity_note` (`text`)
   - `created_at`, `updated_at` (`timestamptz`)
2. **`public.food_listings`**
   - `id` (`uuid`, PK, `default gen_random_uuid()`)
   - `provider_id` (`uuid not null`, FK → `public.profiles(id) on delete cascade`)
   - `title`, `description`, `food_preparation_type` (`'raw' | 'cooked'`, nullable only for pre-migration legacy rows), `category` (CHECK: `'Cooked Meals'`, `'Bakery & Bread'`, `'Produce & Groceries'`, `'Packaged / Dry'`), `dietary_tags` (`text[]`)
   - `quantity_value` (`numeric(10,2) > 0`), `quantity_unit` (`text default 'meals'`), `servings_estimate` (`integer > 0`)
   - `prepared_at`, `expires_at` (`timestamptz`), `pickup_address` (`text not null`), `latitude` (`double precision not null`), `longitude` (`double precision not null`), `pickup_instructions`, `image_url`
   - `status` (`public.listing_status not null default 'available'`), `created_at`, `updated_at`
   - Indexes: `idx_food_listings_status`, `idx_food_listings_provider`, `idx_food_listings_expires`
3. **`public.food_requests`**
   - `id` (`uuid`, PK, `default gen_random_uuid()`)
   - `listing_id` (`uuid not null`, FK → `public.food_listings(id) on delete cascade`)
   - `ngo_id` (`uuid not null`, FK → `public.profiles(id) on delete cascade`)
   - `requested_servings` (`integer > 0`), `delivery_preference` (`'volunteer' | 'self_pickup'`), `status` (`public.request_status default 'pending'`)
   - `ngo_notes`, `provider_response_note`, `created_at`, `updated_at`
   - Indexes: `idx_food_requests_listing`, `idx_food_requests_ngo`
4. **`public.delivery_tasks`**
   - `id` (`uuid`, PK, `default gen_random_uuid()`), `delivery_code` (`text unique`, e.g. `FB-DEL-001`)
   - `listing_id` (`uuid not null`, FK → `public.food_listings(id)`), `request_id` (`uuid not null unique`, FK → `public.food_requests(id)`)
   - `provider_id`, `ngo_id` (`uuid not null`, FK → `public.profiles(id)`), `volunteer_id` (`uuid`, FK → `public.profiles(id) on delete set null`)
   - `status` (`public.delivery_status default 'awaiting_volunteer'`)
   - **Independent Status Columns:**
     - `delivery_status` (`text not null default 'Pending'`, CHECK `in ('Pending', 'Picked Up', 'Delivered', 'Verified', 'Cancelled')`)
     - `image_comparison_status` (`text not null default 'Pending'`, CHECK `in ('Pending', 'Processing', 'Matched', 'Not Matched', 'Review Required', 'Comparison Failed', 'Manually Approved', 'Rejected')`)
   - **Two-Stage Verification Columns:** `rider_photo_path`, `ngo_photo_path`, `rider_verified_at`, `ngo_verified_at`, `ngo_verified_by`, `similarity_score` (`numeric(5,2)`), `comparison_details` (`jsonb`), `comparison_completed_at`, `admin_reviewed_by`, `admin_reviewed_at`, `admin_review_notes`
   - `claimed_at`, `picked_up_at`, `delivered_at`, `delivery_notes`, `created_at`, `updated_at`
   - Indexes: `idx_delivery_tasks_status`, `idx_delivery_tasks_volunteer`, `idx_delivery_tasks_delivery_code`, `idx_delivery_tasks_delivery_status`, `idx_delivery_tasks_image_comparison_status`
5. **`public.verification_settings`**, **`public.delivery_verification_events`**, **`public.notifications`**
   - `verification_settings`: singleton row (`id = 1`) holding configurable `similarity_threshold` (`numeric(5,2) default 70.00`, editable by Admins).
   - `delivery_verification_events`: immutable verification audit trail (`delivery_id`, `actor_id`, `event_type`, `delivery_status_after`, `image_comparison_status_after`, `similarity_score`, `notes`, `metadata`, `created_at`).
   - `notifications`: user notifications (`recipient_id`, `delivery_id`, `type`, `title`, `message`, `is_read`, `created_at`).
6. **`public.activity_logs`**
   - `id` (`uuid`, PK, `default gen_random_uuid()`), `actor_id` (`uuid`, FK → `public.profiles(id) on delete set null`)
   - `action`, `entity_type`, `entity_id` (`uuid`), `summary` (`text not null`), `created_at`
7. **`public.user_capabilities`**
   - `id` (`uuid`, PK, `default gen_random_uuid()`), `user_id` (`uuid not null`, FK → `public.profiles(id) on delete cascade`), `capability` (`public.user_role` CHECK `in ('provider', 'volunteer')`), `activated_at` (`timestamptz`), `unique (user_id, capability)`.
   - Preserves `profiles.role` as the immutable primary registered role while enabling dual-role Provider <-> Volunteer functionality on the same account.
7. **`public.platform_settings`**
   - `key` (`text`, PK), `numeric_value` (`numeric(10, 4) not null check (numeric_value >= 0)`), `description` (`text`), `updated_at` (`timestamptz`).
   - Seeded idempotently with `key = 'co2_factor_per_meal'`, `numeric_value = 1.15` (unvalidated platform estimation assumption) as the single database source of truth for Live Mode CO₂ calculations.
8. **Food Rescue Journey & Recognition Tables (`20261213_food_rescue_journey_and_recognition.sql`)**
   - `profiles.leaderboard_visible` (`boolean not null default true`) & `food_listings.completed_at` (`timestamptz`, backfilled only from genuine verified delivery/self-pickup events, protected by `enforce_food_listing_completed_at()`).
   - `public.ranking_flags` (`open | approved_full_credit | kept_capped | excluded`, `unique (entity_type, entity_id, flag_type)`), `public.ranking_adjustments` (auditable Admin overrides), `public.appreciation_certificates` (`certificate_code`, `active | revoked`), `public.sponsorship_offers` (`offered | accepted | declined | fulfilled | moderated_removed`), `public.thank_you_notes` (`approved | hidden`), and `public.mentorship_tips` (`approved | hidden`).
   - `SECURITY DEFINER` RPCs (`set search_path = public`): `get_public_leaderboard`, `get_my_journey_summary`, `get_public_community_impact`, `issue_appreciation_certificate`, `verify_public_certificate`, `get_public_appreciation_wall`, `admin_review_ranking_flag`, `admin_revoke_certificate`, `sync_ranking_flags_for_verified_contributions`.

### Database Functions & Triggers
- `public.set_updated_at()` + triggers on `profiles`, `food_listings`, `food_requests`, `delivery_tasks`.
- `public.handle_new_user()` (`security definer`, trigger `on_auth_user_created` on `auth.users`): auto-creates `profiles` row on signup, seeds initial `'provider'`/`'volunteer'` row in `user_capabilities`, blocks self-escalation to `'admin'`, and auto-verifies `'volunteer'` while setting `'provider'`/`'ngo'` to `'pending'`.
- `public.handle_capability_activation()` (`security definer`, trigger `trg_user_capabilities_after_insert` on `user_capabilities`): moves primary `'volunteer'` accounts to `'pending'` when they activate `'provider'` capability so Admin approval is required before publishing surplus food.
- `public.enforce_food_listing_update()` (`security definer`, trigger `trg_food_listings_enforce_update` on `food_listings`): blocks `provider_id` transfer and restricts non-owner involved NGOs/volunteers to valid `status` transitions only.
- `public.handle_delivery_task_insert()` & `public.enforce_delivery_task_update()` (`security definer` triggers on `delivery_tasks`): assigns `FB-DEL-XXX` codes, prevents direct browser tampering with `image_comparison_status`, photo paths, scores, or `Verified` state, and requires `submit_rider_handover_proof` for `Delivered`.
- RLS helpers (`security definer`): `public.current_user_role()`, `public.current_user_verification_status()`, `public.current_user_rejection_reason()`, `public.is_verified_user()`, `public.is_admin()`, `public.has_capability(target_capability)`, `public.can_access_delivery_verification_object(object_name, operation)`.
- Trusted RPCs (`security definer`): `public.admin_verify_user`, `public.activate_user_capability`, `public.get_public_org_summaries`, `public.get_participant_profiles`, `public.get_platform_stats`, `public.submit_rider_handover_proof`, `public.submit_ngo_received_proof`, `public.complete_delivery_image_comparison` (`service_role` only), `public.admin_review_delivery_verification`, `public.update_similarity_threshold`, `public.mark_notification_read`.
- **Supabase Edge Function:** `supabase/functions/compare-delivery-images/index.ts` downloads both private verification images, computes CV color/spatial/structure similarity against `verification_settings.similarity_threshold`, and invokes `complete_delivery_image_comparison`.

### RLS Policies & Storage
- **Table Privileges (`GRANT`s):** Explicit `GRANT USAGE ON SCHEMA public`, `SELECT` on `food_listings` for `anon`, and scoped `SELECT`/`INSERT`/`UPDATE`/`DELETE` privileges for `authenticated` across all 6 tables + RPCs.
- **RLS enabled** on all 7 tables:
  - `profiles`: SELECT restricted to `id = auth.uid() OR public.is_admin()`; UPDATE restricts non-admins from changing `role`, `verification_status`, or `rejection_reason`.
  - `user_capabilities`: SELECT restricted to `user_id = auth.uid() OR public.is_admin()`; INSERT restricted to non-rejected `'provider'` / `'volunteer'` activating `'provider'` or `'volunteer'` for `auth.uid()`; explicit `grant select, insert on public.user_capabilities to authenticated`.
  - `food_listings`: SELECT allows `'available'`, `'requested'`, `'completed'`, owner (`provider_id = auth.uid()`), admin, involved NGO, or Riding Savior; INSERT restricted to verified `has_capability('provider')`; UPDATE restricted to verified `provider_id = auth.uid()`, admin, involved NGO (`pending`/`approved`/`completed`), or assigned volunteer (`claimed`/`picked_up`/`delivered`) with column-level protection via `enforce_food_listing_update()`; DELETE restricted to owner or admin.
  - `food_requests`: SELECT restricted to involved NGO, listing provider, `has_capability('volunteer')`, or admin; INSERT restricted to verified `ngo`; UPDATE restricted to NGO owner, listing provider, assigned volunteer, or admin.
  - `delivery_tasks`: SELECT restricted to participants, `has_capability('volunteer')`, or admin; INSERT restricted to provider or admin; UPDATE allows verified `has_capability('volunteer')` (or non-rejected primary `'volunteer'` awaiting Provider upgrade approval) with `provider_id <> auth.uid()` to claim unassigned `awaiting_volunteer` tasks or update own tasks; `chk_delivery_volunteer_not_provider` enforces `volunteer_id is null or volunteer_id <> provider_id`.
  - `activity_logs`: SELECT restricted to `public.is_admin()`; INSERT allowed for authenticated `actor_id = auth.uid() or public.is_admin()`.
- **Storage Buckets:**
  - `food-images` (`public = true`). Public SELECT; authenticated INSERT; owner DELETE (`owner = auth.uid()`).
  - `delivery-verification` (`public = false`, 5 MB limit, `image/jpeg | image/png | image/webp`). Private bucket organized as `<delivery_id>/rider/handover.jpg` and `<delivery_id>/ngo/received.jpg`; scoped via `can_access_delivery_verification_object()` so only the assigned Riding Saviour, receiving NGO, and Admins can read via short-lived signed URLs (`createSignedUrl`), and only the assigned party can upload at the valid stage.
- **Realtime:** `supabase_realtime` publication enabled for `public.delivery_tasks` and `public.notifications`.
  - `platform_settings`: SELECT allowed publicly (`using (true)`) for methodology transparency; INSERT/UPDATE/DELETE restricted to `public.is_admin()`.
- **Storage Bucket:** `food-images` (`public = true`). Public SELECT; authenticated INSERT; owner DELETE (`owner = auth.uid()`).

### Required & Optional Environment Variable Names
- `VITE_SUPABASE_URL` (required for Live Mode)
- `VITE_SUPABASE_ANON_KEY` (required for Live Mode; browser-safe anon key only)
- `VITE_HCAPTCHA_SITE_KEY` (required in Live Mode for `AuthPage.jsx` hCaptcha widget)
- `VITE_CARTO_API_KEY` (optional; falls back to OpenStreetMap Standard if omitted)
- `VITE_GEOAPIFY_API_KEY` (optional; falls back to Photon + Nominatim if omitted)
- `VITE_MAP_TILE_URL` / `VITE_MAP_ATTRIBUTION` (optional custom raster tile overrides)

---

## E. User Roles and Permissions

| Internal `user_role` | Display Name | Dashboard Route | Verification on Signup | Core Permissions & Workflow |
|---|---|---|---|---|
| `provider` | **Food Provider** | `/dashboard/provider` | `pending` (requires Admin) | Create, edit, expire, delete own surplus listings; upload food photos; accept/decline incoming NGO requests (auto-reserves batch & creates `delivery_tasks` for `volunteer` preference). |
| `ngo` | **NGO / Shelter** | `/dashboard/ngo` | `pending` (requires Admin) | Browse/filter nearby listings on map/list; submit `food_requests` (`volunteer` or `self_pickup`); track delivery status; confirm `self_pickup` completion. |
| `volunteer` | **Riding Savior** | `/dashboard/volunteer` | `verified` (auto-verified in `handle_new_user`) | View `awaiting_volunteer` delivery tasks; inspect pickup-to-dropoff route map; claim unassigned tasks; advance status `claimed` → `picked_up` → `delivered`. |
| `admin` | **Platform Admin** | `/dashboard/admin` | `verified` (promoted via SQL) | Verify/reject pending organizations; view all listings and expire stale/unsafe ones; inspect category analytics and `activity_logs`. |

---

## F. Feature Implementation Status

| Feature | Status | Important Files | Details |
|---|---|---|---|
| Landing & Impact Overview | Complete (Code) | `src/pages/LandingPage.jsx`, `src/components/impact/MonthlyCo2Gauge.jsx`, `src/components/impact/Co2AvoidedTrend.jsx` | Hero, live map preview, compact monthly CO₂ gauge + CO₂ Avoided trend under hero CTAs, platform KPIs, 1-click Demo Mode role access, 4-step workflow. |
| Surplus Discovery & Filtering | Implemented (Code; migration pending on Live DB) | `src/pages/ExplorePage.jsx`, `src/pages/NgoDashboard.jsx`, `src/components/map/FoodBridgeMap.jsx` | Split/list/map views, category/food-preparation/veg/urgency/radius filters, GPS & area search distance sorting. Raw and cooked views are mutually exclusive; unclassified legacy rows have their own view. |
| Auth, Signup & hCaptcha | Complete (Code) | `src/pages/AuthPage.jsx`, `src/context/AuthContext.jsx`, `src/services/dataService.js` | Email/password auth, role onboarding, map pin picker, hCaptcha in Live Mode, 1-click Demo personas. |
| Dark / Light Theme Toggle | Complete (Code) | `src/context/ThemeContext.jsx`, `src/components/layout/Navbar.jsx`, `src/index.css` | Top-left navbar toggle button persisting `'light'`/`'dark'` in `localStorage` (`foodbridge_theme`). |
| Bilingual EN ↔ हिंदी Switching | Complete (Code) | `src/i18n/translations.js`, `src/context/LanguageContext.jsx`, `src/components/layout/Navbar.jsx`, `index.html`, `tailwind.config.js` | Top-left `EN | हिंदी` toggle with `localStorage` persistence (`foodbridge_language`), Noto Sans Devanagari typography, and centralized `t(key, vars)` across all pages/components. |
| Provider Surplus Management | Complete (Code + SQL) | `src/pages/ProviderDashboard.jsx`, `src/services/dataService.js`, `src/components/common/FoodImage.jsx`, `src/components/common/VerificationBanner.jsx` | Create, edit (`updateListing`), expire, delete listings; optional photo upload with preview/remove (`image_url: null` when omitted); verification status badge, rejection reason display, and unverified publish lock. |
| NGO Request & Tracking Flow | Complete (Code + SQL) | `src/pages/NgoDashboard.jsx`, `src/components/ngo/RequestFoodModal.jsx`, `src/components/common/CameraCaptureModal.jsx` | Submit portion/delivery requests, track route map, confirm self-pickup receipt, view Riding Saviour handover photo via signed URL, and capture received-food photo (**Confirm Food Received**) to trigger backend comparison. |
| Riding Savior Logistics | Complete (Code + SQL) | `src/pages/VolunteerDashboard.jsx`, `src/services/dataService.js`, `src/components/common/CameraCaptureModal.jsx` | Claim open missions, view Pickup → Dropoff route, external Google Maps nav links, mark picked up, and capture mandatory handover photo (**Submit Handover Proof**). |
| Two-Stage Camera Verification | Complete (Code + SQL + Edge Function) | `supabase/migrations/20261212_two_stage_camera_verification.sql`, `supabase/functions/compare-delivery-images/index.ts`, `src/utils/imageSimilarity.js`, `src/components/common/DeliveryVerificationCard.jsx`, `src/pages/AdminDashboard.jsx` | Independent `delivery_status` and `image_comparison_status` columns and UI badges, private `delivery-verification` storage bucket, backend CV comparison with configurable threshold, Admin side-by-side manual inspection & approval/rejection, audit trail, notifications, and Realtime sync across all 4 portals. |
| NGO Self-Pickup Camera Verification | Complete (Code + SQL + Edge Function) | `supabase/migrations/20261212_ngo_self_pickup_camera_verification.sql`, `supabase/functions/verify-self-pickup-image/index.ts`, `src/components/common/CameraCaptureModal.jsx`, `src/services/dataService.js`, `src/pages/NgoDashboard.jsx`, `src/pages/ProviderDashboard.jsx`, `src/pages/AdminDashboard.jsx` | Mandatory single-side live camera verification (`Verify Food Collection`) for NGO Self-Pickup requests (`allowGalleryFallback={false}`), private `delivery-verification` storage (`self-pickup/<request_id>/ngo/collection.jpg`), trusted backend verification RPCs & Edge Function, Provider tracking view (no provider photo required), and Admin inspection/manual review. |
| Community Help & Community Care Distribution | Complete (Code + SQL; migration pending on Live DB) | `supabase/migrations/20261213_community_help_and_care.sql`, `supabase/schema.sql`, `src/components/community/CommunityHelpSection.jsx`, `src/components/community/InstantCommunityHelpModal.jsx`, `src/components/community/CommunityCareMatcher.jsx`, `src/pages/ProviderDashboard.jsx`, `src/pages/NgoDashboard.jsx`, `src/pages/VolunteerDashboard.jsx`, `src/pages/AdminDashboard.jsx`, `src/services/dataService.js` | Centralized Community Help reporting across all 4 dashboards (`Instant Community Help` exclusively on Riding Saviour Dashboard with live-camera-only capture, live GPS + reverse geocoding), Provider `Community Care` vs `Open to All` batch distribution with Haversine radius matching & quantity validation, direct Provider → Riding Saviour → Reported People delivery with live photo verification, offer locking, private `community-reports` storage bucket, `community_food_allocations` table, RLS policies, Realtime sync, and Admin monitoring. |
| 10 KM NGO Visibility, Atomic Batch Locking & Rider Priority | Complete (Code + SQL; migration pending on Live DB) | `supabase/migrations/20261214_location_visibility_priority_locking.sql`, `supabase/schema.sql`, `src/services/dataService.js`, `src/pages/NgoDashboard.jsx`, `src/pages/ProviderDashboard.jsx`, `src/pages/VolunteerDashboard.jsx`, `src/components/ngo/RequestFoodModal.jsx` | Inclusive 10.0 km Haversine NGO visibility enforced via `can_ngo_view_listing()` RLS + `request_food_batch()` atomic row-locking RPC + `uq_food_requests_one_active_per_listing` partial unique index, `cancel_food_request()` controlled reopening, `notify_riders_on_new_listing()` trigger with duplicate-safe `uq_notifications_rider_listing` index, `get_rider_priority_listings()` ascending distance priority, and `get_provider_nearby_ngo_counts()` on Provider cards. |
| Admin Verification & Oversight | Complete (Code + SQL) | `src/pages/AdminDashboard.jsx`, `src/services/dataService.js`, `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql`, `supabase/migrations/20261212_two_stage_camera_verification.sql` | Filter by status & role, inspect full profile details modal, approve or reject with mandatory reason via `admin_verify_user` RPC, inspect delivery verification photos, configure similarity threshold, approve/reject manual reviews, category serving bars, live activity feed, expire listings. |
| Provider Surplus Management | Implemented (Code + Migration; apply to Live DB) | `src/pages/ProviderDashboard.jsx`, `src/services/dataService.js`, `src/components/common/FoodImage.jsx`, `src/components/common/VerificationBanner.jsx`, `supabase/migrations/20261212_food_preparation_type.sql` | Create/edit listings with required Raw/Cooked Food classification, plus expire/delete and optional photo upload. Existing rows are left unclassified until a provider explicitly selects a type. |
| NGO Request & Tracking Flow | Complete (Code) | `src/pages/NgoDashboard.jsx`, `src/components/ngo/RequestFoodModal.jsx` | Submit portion/delivery requests, track route map, confirm self-pickup receipt. |
| Riding Savior Logistics | Complete (Code) | `src/pages/VolunteerDashboard.jsx`, `src/services/dataService.js` | Claim open missions, view Pickup → Dropoff route, external Google Maps nav links, mark picked up & delivered. |
| Admin Verification & Oversight | Complete (Code + SQL) | `src/pages/AdminDashboard.jsx`, `src/config/impact.js`, `src/services/dataService.js`, `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql` | Filter by status & role, inspect full profile details modal, approve or reject with mandatory reason via `admin_verify_user` RPC, category serving bars, live activity feed, expire listings, and bilingual CO₂ Calculation Methodology disclosure (`admin.co2Methodology*` keys). |
| Geocoding & Unified Maps | Complete (Code) | `src/components/map/FoodBridgeMap.jsx`, `src/services/geocodingService.js` | CARTO/OSM tiles, Photon/Nominatim/Geoapify search & reverse geocoding, `ResizeObserver` invalidateSize. |
| Dual-Role Capabilities (`Provider` ↔ `Riding Savior`) | Complete (Code + SQL) | `supabase/migrations/20261211_dual_role_capabilities.sql`, `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql`, `src/components/common/DualRoleWorkspaceBar.jsx`, `src/services/dataService.js`, `src/utils/formatters.js` | Persistent `user_capabilities` table preserving `profiles.role`, one-click activation, Admin verification requirement when a Riding Savior activates Provider capability, unified EN/HI mode switcher, and self-delivery prevention. |
| The Food Rescue Journey (Ranking, Badges & Recognition) | Complete (Code + Migrations + Schema synchronized; apply to Live DB) | `src/config/journey.js`, `src/services/journeyService.js`, `src/components/journey/*`, `src/components/recognition/*`, `src/components/admin/AdminRecognitionModeration.jsx`, `src/pages/LeaderboardPage.jsx`, `src/pages/CertificateVerifyPage.jsx`, `supabase/migrations/20261213_food_rescue_journey_and_recognition.sql`, `supabase/migrations/20261213_recognition_ngo_provider_and_notes.sql`, `supabase/schema.sql` | 5 custom SVG journey badges (Seedling → Community Pillar), role-specific titles (incl. NGOs), `MyBadgesSection` on `ProfilePage`, tenure+contribution progression, strict verified-only `/leaderboard`, 500/2000 independent soft caps, NGO Appreciation Certificates (`/certificates/:code`) for both Riding Saviors & Food Providers, Non-monetary Sponsorship Offers, NGO-only Thank-You Notes (`pending` moderation + Appreciation Wall), Mentorship Tips, and Admin moderation. |
| Live Supabase End-to-End | Partially Verified | `supabase/schema.sql`, `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql`, `src/lib/supabase.js` | Anon REST probe confirmed `42501 permission denied for table food_listings` (and missing table `GRANT`s on all 6 tables) on the live project before running the migration; execute `20261211_fix_verification_and_food_listings_permissions.sql` in Supabase SQL Editor and re-test live authenticated flows. |
| Automated Tests / Linting | Pending | `package.json` | No unit/integration test runner or linter is configured. |

---

## G. Demo Mode and Supabase Live Mode

- **Mode Selection:** `src/lib/supabase.js` exports `isSupabaseConfigured`, which is `true` only when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are both non-empty and do not contain the `.env.example` placeholder strings (`your-project-id`, `your-public-anon-key`).
- **Demo Mode (`isSupabaseConfigured === false`):**
  - Data persists in browser `localStorage` under `foodbridge_demo_v1`, seeded from `src/data/demoSeed.js`.
  - Active demo user ID is stored under `foodbridge_demo_user_id`.
  - Uploaded food images are resized client-side via `compressImageToDataUrl()` in `src/utils/formatters.js` and stored as Data URLs.
  - Navbar & AuthPage expose 1-click Demo Persona switching and a "Reset Demo Sample Data" action.
  - **Limitations:** Single-browser only (no cross-device sync, no real password check on demo sign-in, no RLS enforcement, baseline +1,240 historical meals added to stats in `getPlatformStats()`).
- **Supabase Live Mode (`isSupabaseConfigured === true`):**
  - Uses Supabase Auth (`signInWithPassword`, `signUp` with `captchaToken`), PostgreSQL tables with RLS, and `food-images` Storage bucket.
  - **Limitations:** Requires `VITE_HCAPTCHA_SITE_KEY` configured alongside Supabase hCaptcha if Auth CAPTCHA is enabled; `profiles` RLS restriction affects joined profile reads (see Section I).

---

## H. Development History

*Note: Earlier repository history before AI handover was reconstructed from source files without fabricated dates; dated entries below reflect verified sessions.*

1. **Initial FoodBridge Application (Reconstructed from Repository)**
   - Built React 18 + Vite + Tailwind + Leaflet + Supabase SPA with Landing, Explore, Auth, Profile, Provider, NGO, Volunteer, and Admin dashboards, Demo Mode (`localStorage`), `supabase/schema.sql`, `SUPABASE_SETUP.md`, and `vercel.json`.
2. **Handover Docs & Map/Location Upgrade (Prior Session)**
   - Added `AGENTS.md`, `PROJECT_MEMORY.md`, `ARCHITECTURE.md`, `TODO.md`, `DEVELOPMENT_LOG.md`, `HANDOVER_README.md`.
   - Unified Leaflet maps into `src/components/map/FoodBridgeMap.jsx` + `mapIcons.js`, added `src/services/geocodingService.js` (Photon/Nominatim/Geoapify), CARTO/OSM basemap fallback, coordinate validation helpers, `dataService.updateListing`, and hCaptcha integration in `AuthPage.jsx` / `dataService.js`.
   - Tightened `profiles` SELECT and `activity_logs` SELECT RLS policies in `supabase/schema.sql`.
3. **2026-12-09 — Dark/Light Theme Toggle**
   - Added `src/context/ThemeContext.jsx`, enabled `darkMode: 'class'` in `tailwind.config.js`, added top-left Light/Dark toggle in `src/components/layout/Navbar.jsx`, and added dark surface styling in `src/index.css` and `src/App.jsx`.
4. **2026-12-10 — Global Rename: "Rescue Volunteer" → "Riding Savior" & Permanent Memory System**
   - Renamed all user-facing `"Rescue Volunteer"` / volunteer role labels to `"Riding Savior"` across `formatters.js`, `LandingPage.jsx`, `AuthPage.jsx`, `VolunteerDashboard.jsx`, `NgoDashboard.jsx`, `ProviderDashboard.jsx`, `RequestFoodModal.jsx`, `StatusBadge.jsx`, and `dataService.js` (error text), while preserving internal `'volunteer'` DB/route identifiers.
   - Created `PROJECT_CONTEXT.md` as the single authoritative project-memory document and updated `AGENTS.md` to enforce mandatory pre/post-task memory synchronization.
5. **2026-12-10 — Complete English ↔ Hindi Bilingual Localization**
   - Added centralized translation dictionary (`src/i18n/translations.js`) and `LanguageProvider` / `useLanguage()` (`src/context/LanguageContext.jsx`) with `localStorage` persistence (`foodbridge_language`), `document.documentElement.lang` syncing, and `t(key, vars)` interpolation with English fallback.
   - Added `Noto Sans Devanagari` font in `index.html` and `tailwind.config.js`.
   - Added `EN | हिंदी` segmented toggle in `src/components/layout/Navbar.jsx` next to the theme toggle, and translated all pages, dashboards, modals, badges, map controls, and `formatters.js` urgency/relative-time helpers while preserving all internal DB/route/enum values.
6. **2026-12-11 — Larger Workspace Titles & Optional Photo Upload (No Default Stock Image)**
   - Enlarged the main workspace eyebrow headings consistently across `ProviderDashboard.jsx`, `NgoDashboard.jsx`, `VolunteerDashboard.jsx`, and `AdminDashboard.jsx` (`text-base font-extrabold uppercase tracking-wide text-forest-600 dark:text-forest-400 sm:text-lg md:text-xl`).
   - Removed the hardcoded Unsplash fallback food image in `ProviderDashboard.jsx` (`image_url` now defaults to `null` when no photo is uploaded), added a **Remove Photo** button (`provider.removePhoto` in `en`/`hi`) with object URL cleanup and file input reset, and updated `README.md` and `PROJECT_CONTEXT.md`.
7. **2026-12-11 — Dual-Role Capability System & `main` Merge Reconciliation (`Kamal_testing`)**
   - Implemented capability-based Provider ↔ Riding Savior dual-role switching via `public.user_capabilities`, `public.has_capability()`, `chk_delivery_volunteer_not_provider`, `DualRoleWorkspaceBar.jsx`, `dataService.activateCapability`, ownership & self-delivery guards, preparation time (`prepared_at`), and availability controls.
   - Reconciled merge `60d49ec` (which brought EN/HI localization, Riding Savior labels, and no-default-photo from `main` into `Kamal_testing`) by restoring capability helpers in `src/utils/formatters.js`, fixing `ProtectedRoute.jsx`, `Navbar.jsx`, `LandingPage.jsx`, `ProviderDashboard.jsx`, and `VolunteerDashboard.jsx` (fixing missing `useLocation`, `isOwnListing` reference, duplicate progress strip, and `#delivery-history` JSX), and adding full EN/HI keys in `src/i18n/translations.js`.
8. **2026-12-11 — Fix Admin Verification Workflow, Rejection Reasons & `food_listings` Permissions**
   - Diagnosed live Supabase `42501 permission denied for table food_listings` (missing PostgreSQL table `GRANT`s on `public.food_listings` and sibling tables, plus `profiles` RLS blocking joined `provider:profiles!provider_id(*)` reads) and fixed `AdminDashboard.jsx` missing imports (`getProfileCapabilities`, `CAPABILITY_META`).
   - Added `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql` and synchronized `supabase/schema.sql` with: `GRANT`s for `anon`/`authenticated`/`service_role`, `profiles.rejection_reason`, `admin_verify_user` & `activate_user_capability` `SECURITY DEFINER` RPCs, `handle_capability_activation` trigger (requiring Admin verification when a Riding Savior activates Provider capability), `enforce_food_listing_update` trigger, and safe `get_public_org_summaries` / `get_participant_profiles` / `get_platform_stats` RPCs.
   - Updated `src/services/dataService.js`, `src/context/AuthContext.jsx`, `src/pages/AdminDashboard.jsx` (role filter, profile review modal, mandatory rejection reason modal, error handling), `src/pages/ProviderDashboard.jsx` (header verification badge & unverified publish lock), `src/pages/ProfilePage.jsx`, `src/components/common/VerificationBanner.jsx` (rejection reason display), `src/App.jsx` (`/admin` route redirect to `/dashboard/admin`), `src/components/layout/Footer.jsx` (Admin Console link), `src/components/common/ProtectedRoute.jsx` (clear Admin Access Required guidance for non-admins), `src/pages/AuthPage.jsx` (Live Mode Admin Console sign-in guidance), and `src/i18n/translations.js` (EN/HI).
9. **2026-12-12 — Two-Stage Camera Verification with Separate Delivery & Image Comparison Statuses**
   - Implemented independent `delivery_status` (`Pending | Picked Up | Delivered | Verified | Cancelled`) and `image_comparison_status` (`Pending | Processing | Matched | Review Required | Manually Approved | Rejected`) columns on `public.delivery_tasks` and across all frontend portals, ensuring neither overwrites the other.
   - Added `supabase/migrations/20261212_two_stage_camera_verification.sql` (synchronized into `supabase/schema.sql`) with: `delivery_code` (`FB-DEL-XXX`), private `delivery-verification` Storage bucket (`5 MB`, JPEG/PNG/WebP), `can_access_delivery_verification_object` storage RLS helper, `enforce_delivery_task_update()` trigger blocking unauthorized status/score tampering, `verification_settings`, `delivery_verification_events`, `notifications`, Realtime publication on `delivery_tasks`/`notifications`, and `SECURITY DEFINER` RPCs (`submit_rider_handover_proof`, `submit_ngo_received_proof`, `complete_delivery_image_comparison`, `admin_review_delivery_verification`, `update_similarity_threshold`, `mark_notification_read`).
   - Built Supabase Edge Function `supabase/functions/compare-delivery-images/index.ts` (pure-JS JPEG/PNG CV comparison for food color/appearance, spatial container layout, and edge structure) and matching Demo Mode simulator `src/utils/imageSimilarity.js`.
   - Added `CameraCaptureModal.jsx` (live `getUserMedia` camera permission, capture, retake, validation, stream cleanup, fallback file camera input), `DeliveryVerificationCard.jsx` (separate badges, signed-URL photo viewer, similarity score & non-conclusive disclaimer), and updated `StatusBadge.jsx`, `dataService.js`, `formatters.js`, `demoSeed.js`, `VolunteerDashboard.jsx` (**Submit Handover Proof**), `NgoDashboard.jsx` (**Food Delivery / Received Orders** + **Confirm Food Received** + notifications), `ProviderDashboard.jsx` (delivery & verification tracking), `AdminDashboard.jsx` (threshold configuration + side-by-side manual inspection modal), `translations.js` (EN/HI parity), and `SUPABASE_SETUP.md`.
   - Verified with `npm.cmd run build` and Vite SSR Demo Mode scenario verification covering Stage 1 handover proof, Stage 2 Matched & Review Required flows, Admin manual approve/reject, threshold updates, and 574-key EN/HI parity.
9. **2026-12-12 — CO₂ Calculation Methodology Disclosure & Centralized Emission Factor Configuration**
   - Added `supabase/migrations/20261212_platform_settings_co2_factor.sql` and synchronized `supabase/schema.sql` with `public.platform_settings` (`key = 'co2_factor_per_meal'`, seeded idempotently to `1.15`), public SELECT / admin-only write RLS policies, and an updated `public.get_platform_stats()` RPC that reads the factor from `public.platform_settings` and returns `co2FactorPerMeal`.
   - Updated `src/services/dataService.js` (`getCo2FactorPerMeal()` + `getPlatformStats()`) so Live Mode (both RPC and JS fallback) reads from `public.platform_settings`, while Demo Mode and DB-failure fallbacks safely use `CO2_FACTOR_PER_MEAL` (`1.15`) from `src/config/impact.js`.
   - Added a bilingual (EN/HI) **CO₂ Calculation Methodology** disclosure to `src/pages/AdminDashboard.jsx` (bound dynamically to `stats?.co2FactorPerMeal ?? CO2_FACTOR_PER_MEAL`) and added corresponding translation keys under `admin` in `src/i18n/translations.js`.
   - Preserved existing KPI calculations (`Math.round(totalMealsRescued * factor)`), Demo Mode `1,240`-meal baseline, and Live Mode database-only completed servings behavior.
10. **2026-12-12 — Multi-Role Navigation, NGO `Verify Food Received` Flow & 3-Way Image Comparison**
    - Updated `Navbar.jsx` (desktop + mobile) and `DualRoleWorkspaceBar.jsx` so any `provider` or `volunteer` account always sees both `Provider` and `Riding Saviour` dashboard tabs and can switch between them in one click (seamlessly activating the secondary capability if not yet enabled, without logging out or overwriting `profiles.role`).
    - Updated `VolunteerDashboard.jsx` (`Verify Delivery` button) and `NgoDashboard.jsx` (dedicated `Verify Food Received` button opening `CameraCaptureModal` with `Confirm Food Received` submit action, plus `Retry Comparison` action on `Comparison Failed` / `Processing`).
    - Added `supabase/migrations/20261212_image_comparison_outcomes_and_retry.sql` and synchronized `supabase/schema.sql`, `supabase/functions/compare-delivery-images/index.ts`, and `src/services/dataService.js` to produce 3-way comparison results (`Matched`, `Review Required`, `Not Matched`) plus `Comparison Failed` handling via `mark_delivery_comparison_failed` RPC and retry support in `submit_ngo_received_proof`.
    - Added `supabase/migrations/20261212_allow_self_delivery_dual_role.sql` and updated `VolunteerDashboard.jsx`, `dataService.js`, and `schema.sql` so dual-role Provider/Riding Saviour accounts can claim and deliver their own food listings when requested by an NGO.
    - Updated `StatusBadge.jsx`, `DeliveryVerificationCard.jsx`, `AdminDashboard.jsx`, and `src/i18n/translations.js` (EN/HI) for the new statuses and failure/retry messages.
9. **2026-12-12 — Mandatory Raw/Cooked Food Classification**
   - Added a required, no-default Raw/Cooked radio selection to the provider listing form and service validation; existing listings opened for edit require an explicit selection before saving.
   - Added mutually exclusive Raw Food, Cooked Food, and Unclassified legacy filters to Explore and the NGO discovery view, with matching EN/HI labels and classification badges.
   - Added nullable `food_preparation_type` plus a constraint, index, and trigger to `supabase/schema.sql`; added the additive migration `supabase/migrations/20261212_food_preparation_type.sql`. Existing records remain `NULL` rather than being guessed into a category; new inserts must provide an allowed value and typed records cannot be reset to NULL.
   - Annotated only known demo seed examples and retained the ambiguous packaged dry sample as unclassified.
    - `npm.cmd run build` completed successfully (with the existing large-chunk advisory). Changes were pushed to branch `KaranTesting-` in commit `0b02ae3`; the local Demo Mode dev server is available at `http://127.0.0.1:5173/`.
11. **2026-12-12 — Admin CO₂ Methodology Translation Fix & Signup Public Impact Widgets**
   - Root cause of raw Admin Dashboard keys (`admin.co2MethodologyTitle`, etc.): those strings lived under `verificationCard` while `AdminDashboard.jsx` looked up `admin.*`. Moved EN/HI keys into `admin`, aligned copy with meals × active factor, and kept the exact environmental-impact disclaimer.
   - Centralized `estimateCo2PreventedKg()` and monthly aggregation in `src/config/impact.js` (`MONTHLY_CO2_GOAL_KG = 10000`). `dataService.getPlatformStats()` now uses the shared rounder; added public-safe `getPublicCo2Impact()` from completed listing `servings_estimate` + `updated_at`/`created_at` (fields already allowed by existing listings SELECT RLS).
   - Added compact `MonthlyCo2Gauge` and `Co2AvoidedTrend` (`heading: CO₂ Avoided`) using current-month completed rescues (not the all-time KPI / Demo 1,240-meal baseline). Gauge fill caps at 100% while the displayed kg and percent remain actual.
12. **2026-12-12 — Relocate CO₂ Gauge and Graph from Auth to Landing Hero**
   - Removed the monthly gauge, CO₂ Avoided graph, and extra meals card from `AuthPage.jsx`. Registration still shows Live Supabase copy, Admin Console, trust bullets, form, and hCaptcha.
   - Mounted the same reusable widgets in `LandingPage.jsx` immediately below the hero CTAs in the left column, side-by-side from `sm` up; the live surplus map stays in the right column. Data still comes from `dataService.getPublicCo2Impact()`.
13. **2026-12-12 — Landing CO₂ Widget Size and One-Shot Animations**
   - Enlarged the hero gauge (~25%) and trend chart, with more spacing in the hero grid.
   - Added a 1.3s eased gauge-fill and kg count-up, plus a left-to-right SVG stroke-draw on the trend line, triggered once via IntersectionObserver. `prefers-reduced-motion: reduce` skips animation. Calculations and data sources were not changed.
11. **2026-12-12 — NGO Self-Pickup Single-Side Camera Verification**
    - Added additive columns on `public.food_requests` (`ngo_pickup_image_url`, `image_verification_status`, `pickup_status`, `verified_at`, `verification_result`, `admin_reviewed_by`, `admin_reviewed_at`, `admin_review_notes`), `enforce_food_request_update()` trigger, trusted `SECURITY DEFINER` RPCs (`submit_self_pickup_verification_proof`, `complete_self_pickup_verification`, `mark_self_pickup_verification_failed`, `admin_review_self_pickup_verification`), extended `can_access_delivery_verification_object` for `self-pickup/<request_id>/ngo/collection.<ext>`, and enabled Realtime on `public.food_requests` in `supabase/migrations/20261212_ngo_self_pickup_camera_verification.sql` and `supabase/schema.sql`.
    - Added Edge Function `supabase/functions/verify-self-pickup-image/index.ts` to validate live-camera NGO collection photos against the listing reference image (when present) or image quality/metadata (when no listing reference image exists) and update `food_requests` / `food_listings` via `complete_self_pickup_verification`.
    - Updated `CameraCaptureModal.jsx` (`allowGalleryFallback={false}` disables gallery/file-picker fallback), `StatusBadge.jsx`, `dataService.js` (`submitSelfPickupVerification`, `uploadSelfPickupVerificationPhoto`, `adminReviewSelfPickup`, `respondToRequest` setting `pending_pickup`, Realtime `food_requests` subscription), `NgoDashboard.jsx` (`Verify Food Collection` live camera flow), `ProviderDashboard.jsx` (`Self-Pickup Tracking` section with no provider photo required), `AdminDashboard.jsx` (`NGO Self-Pickup Camera Verifications` table & inspection/manual review modal), and `src/i18n/translations.js` (628 EN/HI keys).
    - Validated with `npm.cmd run build` (1711 modules, 0 errors) and `verify_self_pickup.mjs` covering all 10 self-pickup scenarios, duplicate/bypass guards, Riding Saviour workflow preservation, and 628-key EN/HI parity.
12. **2026-12-13 — The Food Rescue Journey: Ranking, Custom Badges & Community Recognition**
    - Added `src/config/journey.js` (centralized thresholds, tenure requirements, role-specific titles, milestones, anti-gaming soft caps `500`/listing & `2000`/day, community goals, seasonal campaigns) and `src/services/journeyService.js` (Demo/Live parity, strict verified-only filtering `delivery_status = 'Verified' AND image_comparison_status IN ('Matched', 'Manually Approved')` and self-pickup `pickup_status = 'completed' AND image_verification_status IN ('verified', 'manually_approved')`).
    - Created custom local SVG badge artwork (`JourneyBadgeArtwork.jsx`, `JourneyBadgeCard.jsx`), `JourneyProgressPanel.jsx`, `CommunityImpactSection.jsx`, `ImpactTimeline.jsx`, `LeaderboardPage.jsx` (`/leaderboard`), `CertificateModal.jsx`, `CertificateVerifyPage.jsx` (`/certificates/:code`), `SponsorshipOffersPanel.jsx`, `ThankYouNotesPanel.jsx`, and `AdminRecognitionModeration.jsx`.
    - Integrated isolated widgets into `ProfilePage.jsx` (with `leaderboard_visible` opt-out toggle), `ProviderDashboard.jsx`, `VolunteerDashboard.jsx`, `NgoDashboard.jsx`, `AdminDashboard.jsx`, `Navbar.jsx`, `Footer.jsx`, `App.jsx`, `dataService.js`, `demoSeed.js`, and `translations.js` (830 EN/HI keys with 0 missing keys).
    - Prepared additive SQL migration `supabase/migrations/20261213_food_rescue_journey_and_recognition.sql` (not executed) and synchronized `supabase/schema.sql`.
    - Validated with `npm run build` (1727 modules, 0 errors) and EN/HI key parity check (830/830 keys).
13. **2026-12-13 — Food Rescue Journey Security Audit & Final SQL Review Corrections**
    - Hardened `enforce_food_listing_completed_at()` and `enforce_food_listing_update()` (`pg_trigger_depth() > 1` + `app.trusted_journey_op` reset in `sync_listing_completed_at_on_delivery_verified()` / `sync_listing_completed_at_on_self_pickup_verified()`), and synchronized the verified-event `completed_at` backfill into `supabase/schema.sql`.
    - Fixed all-time provider calculations in `get_public_leaderboard()`, `get_my_journey_summary()`, and Demo Mode (`journeyService.js`) so verified listings with `completed_at IS NULL` retain the 500-serving per-listing cap without being grouped into a single 2,000-serving UTC day cap, while remaining excluded from monthly rankings.
    - Aligned `get_my_journey_summary()` private rank/score calculations with `get_public_leaderboard()` (including `ranking_adjustments`, `excluded` delivery flags, `verification_status = 'verified'`, and `total desc, tenure_days desc, display_name asc` tie-breaking) while keeping opted-out users (`leaderboard_visible = false`) hidden from public leaderboards.
    - Added verified Riding Savior recipient eligibility checks (`verification_status = 'verified'` and `role = 'volunteer'` or `volunteer` capability) to `issue_appreciation_certificate()`, `sponsorship_offers` INSERT policy, and Demo Mode `journeyService.js`.
    - Updated `src/services/journeyService.js` and `src/components/admin/AdminRecognitionModeration.jsx` for full Demo/Live parity (`respond_sponsorship_offer` RPC, `thank_you_notes` `'pending'` default and Admin approve/reject/hide/restore, no `delivered_at` fallback).
    - Excluded other opted-out users (`leaderboard_visible = false`) from `get_my_journey_summary()` (`p_ranked`/`v_ranked`) and Demo Mode private rank while keeping the caller (`p.id = caller_id`) included, so visible users' private and public ranks agree.
    - Updated `sync_ranking_flags_for_verified_contributions()` and Demo Mode flag sync to refresh `raw_value`, `capped_value`, and `reason` on existing `over_daily_cap` flags both when totals remain `> 2,000` and when they fall `<= 2,000` (without erasing Admin `status`, `admin_notes`, `reviewed_by`, or `reviewed_at`), and gated daily-cap flag application in `get_public_leaderboard()`, `get_my_journey_summary()`, and Demo Mode `computeDemoScores()` on `day_servings > 2,000` so stale `excluded`/`kept_capped` flags never suppress days now within the cap; also added `drop trigger if exists trg_food_listings_completed_at` before the migration's `completed_at` backfill for safe reruns.
    - Validated with `npm run build` (1727 modules, 0 errors), Demo Mode journey audit test suite (`ALL_JOURNEY_AUDIT_TESTS_PASSED`), Demo Mode core workflow check (`CORE_WORKFLOWS_OK`), EN/HI translation key parity check (832/832 keys, `TRANSLATION_PARITY_OK`), and 21-point migration/schema parity check (`MIGRATION_SCHEMA_PARITY_OK`).
14. **2026-12-13 — Consolidated Recognition, NGO Badges, Certificates & Thank-You Notes Update**
    - Fixed `journeyService.getMyJourneySummary()` (Live & Demo Mode) to return `ngoProgress` (including verified NGO self-pickups alongside verified deliveries) and Demo Mode `earnedDates`, and fixed `JourneyProgressPanel.jsx` NGO first-contribution range and `JourneyBadgeCard.jsx` date formatting.
    - Extended NGO Appreciation Certificates to support both **Riding Saviors** and **Food Providers** (`listEligibleProvidersForNgo`, `CertificateModal.jsx` recipient category selector, `NgoDashboard.jsx`, `ProviderDashboard.jsx` received certificates section, `CertificateVerifyPage.jsx` recipient role badge, and backward-compatible `listMyCertificates` / `issueCertificate`).
    - Restricted Thank-You Notes to **verified NGOs only** (removed Provider sending UI and blocked Provider submissions in `ThankYouNotesPanel.jsx`, `journeyService.sendThankYouNote()`, and SQL RLS), and added NGO recipient category selection for both Riding Saviors and Food Providers.
    - Investigated Live Mode leaderboard error (`"Unable to load leaderboard right now..."`): confirmed `.env` enables Live Mode where `get_public_leaderboard` RPC is missing until `20261213_food_rescue_journey_and_recognition.sql` is applied to Live Supabase.
    - Added missing EN/HI translation keys (`855/855` key parity), prepared additive SQL migration `supabase/migrations/20261213_recognition_ngo_provider_and_notes.sql` (not executed), and synchronized `supabase/schema.sql`.
    - Validated with `npm run build` (1728 modules, 0 errors) and Demo Mode SSR verification (`TRANSLATION_PARITY_OK`, `BADGE_CALCULATIONS_OK`, `LEADERBOARD_OK`, `CERTIFICATES_OK`, `THANK_YOU_NOTES_OK`).
15. **2026-12-13 — Fix Certificate RPC Signature, Provider Eligibility Isolation & Recipient Mapping**
    - Updated `journeyService.issueCertificate()` to always pass the 6-parameter `issue_appreciation_certificate` signature (`p_volunteer_id, p_delivery_id, p_title, p_message, p_recipient_role, p_request_id`) with automatic 4-parameter fallback only for legacy Riding Savior certificates when `PGRST202` is returned.
    - Isolated `delivery_tasks` and `food_requests` self-pickup queries in `journeyService.listEligibleProvidersForNgo()` and resolved `food_listings` by `listing_id` directly so a `food_requests` schema/embed error never discards verified `delivery_tasks` Food Providers.
    - Updated `CertificateModal.jsx` (and EN/HI `translations.js`, 857 keys) to clearly display Recipient Name, Recipient Role, and Verified Rescue Reference in both the selector and confirmation summary card.
    - Hardened `issue_appreciation_certificate` in `20261213_recognition_ngo_provider_and_notes.sql` and `supabase/schema.sql` with `food_listings.provider_id` fallback and explicit duplicate-certificate checks.
    - Validated with `npm run build` (1728 modules, 0 errors) and 10-case Demo Mode SSR test suite (`TRANSLATION_PARITY_OK (857 keys)`, `ALL_10_RECOGNITION_TESTS_PASSED`).

---

## I. Bugs and Known Issues

1. **Resolved in Code & SQL Migration (Pending SQL Execution in Live DB):**
   - `supabase/schema.sql` previously restricted `profiles` SELECT to `id = auth.uid() OR public.is_admin()` while `dataService` embedded `profiles` joins (`provider:profiles!provider_id(*)`), AND omitted table `GRANT`s for `food_listings`, `profiles`, `food_requests`, `delivery_tasks`, and `activity_logs`—causing `42501 permission denied for table food_listings` in live Supabase.
   - Fixed in `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql` and `src/services/dataService.js` via explicit `GRANT`s and `SECURITY DEFINER` RPCs (`get_public_org_summaries`, `get_participant_profiles`, `get_platform_stats`). Requires executing the migration in Supabase SQL Editor.
2. **Confirmed Live Auth hCaptcha Dependency (`src/pages/AuthPage.jsx`):**
   - In Live Mode (`isLiveBackend === true`), `AuthPage.jsx` requires `captchaToken` and renders `<HCaptcha sitekey={import.meta.env.VITE_HCAPTCHA_SITE_KEY} />`. If `VITE_HCAPTCHA_SITE_KEY` is missing in `.env`, Live Mode sign-in/sign-up will be blocked.
3. **Confirmed Missing Automated Tests & Linting (`package.json`):**
   - No unit tests, E2E tests, or ESLint scripts exist yet.
4. **Unverified Runtime Against Live Supabase:**
   - End-to-end Supabase signup, RLS behavior, `food-images` uploads, and Vercel production deployment have not been executed or verified in this workspace.
5. **Known Concurrency Limitation:**
   - Listing requests and approvals do not yet enforce atomic remaining-servings decrement for partial multi-NGO requests.
6. **Legacy Listing Classification:**
   - Rows predating `food_preparation_type` remain unclassified. They appear in the All and dedicated Unclassified views, and are excluded from both Raw and Cooked filters until a provider explicitly classifies them. Apply `supabase/migrations/20261212_food_preparation_type.sql` to a live database before publishing new listings.
7. **Food Rescue Journey Live Migrations Pending:**
   - `supabase/migrations/20261213_food_rescue_journey_and_recognition.sql` and `supabase/migrations/20261213_recognition_ngo_provider_and_notes.sql` are prepared and synchronized in `supabase/schema.sql` but have not been executed against a live database. Live Mode Journey/Recognition RPCs (including `get_public_leaderboard`, which causes the Live Mode leaderboard error until applied) require applying both migrations in order in Supabase SQL Editor. Legacy `'completed'` listings without a verified delivery/self-pickup timestamp keep `completed_at IS NULL` and are excluded from monthly rankings.

---

## J. Pending Tasks and Roadmap

### Immediate Priorities (P0)
- Run `npm install`, `npm run build`, and manually walk through all 4 roles in Demo Mode (`Provider`, `NGO / Shelter`, `Riding Savior`, `Platform Admin`) + Dark/Light theme.
- Visually confirm Admin CO₂ methodology text (EN/HI) and the Register-tab monthly gauge / CO₂ Avoided graph.
- Resolve the `profiles` RLS vs. joined organization display issue for Live Mode (e.g., expose only safe public org fields via a `SECURITY DEFINER` view or scoped policy without exposing private emails/phones).

### Pending Implementation (P1)
- Provision a Supabase project, apply `supabase/schema.sql` (including `20261213_food_rescue_journey_and_recognition.sql`), configure `.env` (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_HCAPTCHA_SITE_KEY`), and test every role workflow end-to-end.
- Apply `supabase/migrations/20261212_food_preparation_type.sql` and `supabase/migrations/20261213_food_rescue_journey_and_recognition.sql` to existing live databases; review legacy unclassified listings with providers before assigning types.
- Verify `food-images` Storage upload/retrieval and Admin promotion via `supabase/seed.sql`.
- Perform interactive browser walkthrough of `/leaderboard`, `/certificates/:code`, and all 4 role dashboards across Desktop/Mobile and Light/Dark themes.

### Improvements & Future Features (P2–P4)
- Partial-serving multi-NGO allocation & atomic concurrency checks in PostgreSQL.
- Real-time notifications (Supabase Realtime) for incoming requests, approvals, and Riding Savior claims.
- Automated Vitest unit tests for `formatters.js` and `dataService.js`, plus ESLint configuration.
- Food-safety reporting/flagging flow and organization verification document uploads.

---

## K. Critical Technical Decisions

1. **Preserve Internal `'volunteer'` Identifiers:** Database enum `user_role` (`'volunteer'`), column `volunteer_id`, `delivery_preference = 'volunteer'`, status `awaiting_volunteer`, and route `/dashboard/volunteer` MUST remain `'volunteer'` internally; only user-facing display labels use **"Riding Savior"**.
2. **Single Data Abstraction (`src/services/dataService.js`):** All pages and components must go through `dataService` and maintain parity between Demo Mode and Supabase Live Mode.
3. **Client Guards Are UX Only:** `ProtectedRoute.jsx` is strictly for navigation UX; actual authorization in Live Mode is enforced by PostgreSQL RLS in `supabase/schema.sql`.
4. **No Secret Exposure:** Only `VITE_*` browser-safe public keys may be used in `.env`. Never commit `.env` or expose Supabase `service_role` keys.
5. **Authoritative Memory Rule:** `PROJECT_CONTEXT.md` is the single authoritative project-memory file. Legacy docs (`PROJECT_MEMORY.md`, `ARCHITECTURE.md`, `TODO.md`, `DEVELOPMENT_LOG.md`) are retained for historical reference but must not compete with `PROJECT_CONTEXT.md`.
6. **Centralized Localization (`src/i18n/translations.js` + `src/context/LanguageContext.jsx`):**
   - Never hardcode new UI strings in components; add keys under matching sections in both `translations.en` and `translations.hi` in `src/i18n/translations.js`, and render via `const { t } = useLanguage(); t('section.key', { var })`.
   - `LanguageContext.jsx` exposes `{ language, setLanguage, toggleLanguage, t }`, persists `'en' | 'hi'` in `localStorage` (`foodbridge_language`), sets `document.documentElement.lang`, and falls back to `translations.en` if a key is missing.
   - Never translate internal DB enums, column names, route paths, or `localStorage` schema keys; translate only presentation labels at the UI layer.
7. **CO₂ Prevented Calculation Methodology, Configuration Architecture & Limitations:**
   - **Formula & Units:** `CO₂ Prevented (kg CO₂e) = Total Meals Rescued × Factor`, where `Total Meals Rescued` is the sum of `servings_estimate` across `food_listings` with `status = 'completed'`, rounded to the nearest whole kilogram (`Math.round(...)` in JS and `round(...)::bigint` in SQL).
   - **Emission Factor Assumption:** The default factor `1.15` kg CO₂e per rescued serving is the current configurable platform estimation assumption and **has not been independently validated**.
   - **Single Source of Truth Architecture:**
     - **Live Supabase Mode:** `public.platform_settings` (`key = 'co2_factor_per_meal'`) is the single database source of truth. `public.get_platform_stats()` reads `numeric_value` from `platform_settings` and returns both `co2PreventedKg` and `co2FactorPerMeal`. If the RPC fails temporarily, `dataService.getPlatformStats()` falls back to JS calculation using `dataService.getCo2FactorPerMeal()` (which also queries `public.platform_settings`). `AdminDashboard.jsx` renders `stats?.co2FactorPerMeal ?? CO2_FACTOR_PER_MEAL` so the disclosure always reflects the active factor used.
     - **Demo Mode & DB-Failure Fallback:** Because Demo Mode runs completely offline without Supabase, `CO2_FACTOR_PER_MEAL = 1.15` in `src/config/impact.js` serves as the offline Demo Mode default and emergency DB-failure fallback, matching the initial migration seed (`1.15`).
   - **Demo Mode vs. Live Mode Baseline:** Demo Mode (`isSupabaseConfigured === false`) adds a `1,240`-meal historical baseline to completed demo listings; Live Supabase Mode sums only completed `food_listings.servings_estimate` rows from PostgreSQL without any baseline.
   - **Methodology Limitations:** Using estimated serving counts (`servings_estimate`) with a single flat factor is an approximation; actual avoided emissions depend on actual food weight, food category (e.g., meat/dairy vs. grains/produce), transport distance, cold-chain/storage energy, and the counterfactual disposal method (landfill, composting, incineration).
   - **Monthly Goal & Public Signup Widgets:** The 10,000 kg monthly goal is `MONTHLY_CO2_GOAL_KG` in `src/config/impact.js` (no extra migration). Public visitors receive only completed-listing aggregates (`servings_estimate`, `status`, `updated_at`, `created_at`). Monthly totals use the listing completion timestamp (`updated_at`, fallback `created_at`) in the browser's local calendar month. Demo Mode's +1,240 all-time meal baseline is excluded from monthly gauge/trend so those widgets are not all-time KPIs. Historical monthly CO₂ uses the current active factor because past factor changes are not stored.

---

## L. Latest Project State

- **Last Verified Working State:** Multi-role navigation switching, NGO `Verify Food Received` + `Confirm Food Received` camera verification, Riding Saviour `Verify Delivery` button, and 3-way image comparison (`Matched` / `Not Matched` / `Review Required` + `Comparison Failed` retry) implemented across frontend, Edge Function, and SQL migration.
- **Most Recent Completed Task:** Added `supabase/migrations/20261212_image_comparison_outcomes_and_retry.sql`, updated `supabase/schema.sql`, `compare-delivery-images/index.ts`, `dataService.js`, `Navbar.jsx`, `DualRoleWorkspaceBar.jsx`, `NgoDashboard.jsx`, `VolunteerDashboard.jsx`, `AdminDashboard.jsx`, `DeliveryVerificationCard.jsx`, `StatusBadge.jsx`, and `translations.js`.
- **Current Known Issues:** Live Supabase database requires executing `20261211_fix_verification_and_food_listings_permissions.sql`, `20261212_two_stage_camera_verification.sql`, and `20261212_image_comparison_outcomes_and_retry.sql` in Supabase SQL Editor and deploying `supabase/functions/compare-delivery-images`; `VITE_HCAPTCHA_SITE_KEY` is required in Live Mode; automated Jest/Vitest runner and ESLint are not configured.
- **Current Git State:** Branch `KamalTesting` with local updates for dual-role navigation, NGO camera verification, and 3-way image comparison.
- **Last Validation Performed:** `npm.cmd run build` and Vite SSR Demo Mode end-to-end scenario tests (`verify_two_stage.mjs`) verifying Stage 1 handover proof, Stage 2 matched & review-required comparisons, Admin manual approve/reject, threshold config, and 574-key EN/HI parity.
- **Exact Next Recommended Development Task:** Execute `supabase/migrations/20261212_two_stage_camera_verification.sql` (and `20261211_fix_verification_and_food_listings_permissions.sql` if not yet applied) in Supabase SQL Editor, deploy `supabase functions deploy compare-delivery-images`, and test the two-stage camera verification flow end-to-end against Live Supabase.
- **Last Verified Working State:** Implemented `public.platform_settings` (`co2_factor_per_meal = 1.15`) as the Live Mode single source of truth for CO₂ factor configuration, wired `dataService.getPlatformStats()` (RPC + JS fallback) and `AdminDashboard.jsx` disclosure to the active factor, and preserved Demo Mode / DB-outage fallback (`CO2_FACTOR_PER_MEAL = 1.15`).
- **Most Recent Completed Task:** Added `supabase/migrations/20261212_platform_settings_co2_factor.sql`, synchronized `supabase/schema.sql`, updated `src/config/impact.js`, `src/services/dataService.js`, `src/pages/AdminDashboard.jsx`, and `PROJECT_CONTEXT.md`, and verified factor propagation across RPC, JS fallback, Demo Mode, and SSR EN/HI disclosure rendering.
- **Current Known Issues:** Live Supabase database requires executing `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql` and `supabase/migrations/20261212_platform_settings_co2_factor.sql` in Supabase SQL Editor; `VITE_HCAPTCHA_SITE_KEY` is required in Live Mode; automated Jest/Vitest runner and ESLint are not configured; `npm run build` (`vite 7.3.8` on Node `v26.14.0`) stalled in the sandboxed workspace and needs local verification.
- **Current Git State:** Branch `KapsTesting` (local modifications for CO₂ methodology disclosure and `platform_settings` single-source configuration).
- **Last Validation Performed:** Controlled runtime verification (`esbuild` + Node assertions) of default (`1.15`) and updated (`2.0` / `1.4`) factor propagation across Live RPC, Live JS fallback, DB-failure fallback, Demo Mode, and `AdminDashboard` EN/HI SSR rendering; `npm run build` did not complete in this environment.
- **Exact Next Recommended Development Task:** Execute `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql` and `supabase/migrations/20261212_platform_settings_co2_factor.sql` in Supabase SQL Editor, run `npm run build` locally, and verify the Admin Dashboard disclosure in light/dark themes and desktop/mobile viewports.
- **Last Verified Working State:** CO₂ gauge and graph live only on the landing hero (left column, below Join / Explore buttons). Auth registration no longer imports those widgets. Calculation helpers and `getPublicCo2Impact()` are unchanged.
- **Most Recent Completed Task:** Enlarged landing-hero CO₂ widgets (~25%) and added one-shot fill/count-up and line-draw animations with reduced-motion support.
- **Current Known Issues:** Live Supabase still requires executing existing migrations if not already applied; `VITE_HCAPTCHA_SITE_KEY` is required in Live Mode; automated tests/lint are not configured; Vite `npm run build` has failed in this environment on Node v26.14.0 (`Unknown system error -11`).
- **Current Git State:** Branch `KapsTesting`, tracking `origin/KapsTesting`, with local uncommitted CO₂ methodology and landing-hero widget relocation.
- **Last Validation Performed:** Source check that only `LandingPage.jsx` mounts the two widgets and `AuthPage.jsx` has no gauge/graph imports. No browser walkthrough in this session.
- **Exact Next Recommended Development Task:** Refresh `/` and `/auth?mode=signup` in the running Live/Demo app to confirm the hero widgets and clean registration panel.
- **Last Verified Working State:** 10 KM inclusive NGO surplus visibility (enforced via PostgreSQL RLS & Haversine), atomic NGO batch locking (`request_food_batch` RPC + `uq_food_requests_one_active_per_listing`), Riding Saviour distance-based priority notifications & sorted pickup list, collapsible dashboard sections (`CollapsibleSection`), and live-camera-only Community Help + Community Care workflow implemented across SQL migrations, `dataService`, Demo Mode, all 4 dashboards, and EN/HI translations.
- **Most Recent Completed Task:** Added `supabase/migrations/20261214_location_visibility_priority_locking.sql`, synchronized `supabase/schema.sql`, updated `dataService.js`, `NgoDashboard.jsx`, `RequestFoodModal.jsx`, `ExplorePage.jsx`, `ProviderDashboard.jsx`, `VolunteerDashboard.jsx`, `translations.js`, and `PROJECT_CONTEXT.md`.
- **Current Known Issues:** Live Supabase database requires executing `supabase/migrations/20261213_community_help_and_care.sql` and `supabase/migrations/20261214_location_visibility_priority_locking.sql` in Supabase SQL Editor; `VITE_HCAPTCHA_SITE_KEY` is required in Live Mode; automated Jest/Vitest runner and ESLint are not configured.
- **Current Git State:** Branch `KamalTesting` with local updates for Community Help/Care and 10 KM NGO visibility, atomic batch locking, and Rider priority notifications.
- **Exact Next Recommended Development Task:** Execute `supabase/migrations/20261213_community_help_and_care.sql` and `supabase/migrations/20261214_location_visibility_priority_locking.sql` in Supabase SQL Editor and test all 12 scenarios end-to-end against Live Supabase.
- **Last Verified Working State:** Consolidated Food Rescue Journey & Recognition updates (`ngoProgress`, `earnedDates`, NGO → Riding Savior & Food Provider certificates, NGO-only thank-you notes, 855-key EN/HI translations, additive SQL migration `20261213_recognition_ngo_provider_and_notes.sql`) implemented and verified in Demo Mode.
- **Most Recent Completed Task:** Fixed NGO badge progress & missing translation keys, extended certificates to Food Providers, removed Provider thank-you note sending, diagnosed Live Mode leaderboard RPC dependency, prepared `supabase/migrations/20261213_recognition_ngo_provider_and_notes.sql`, and synced `supabase/schema.sql`.
- **Current Known Issues:** Live Supabase database requires executing `20261213_food_rescue_journey_and_recognition.sql` followed by `20261213_recognition_ngo_provider_and_notes.sql` (plus any prior unapplied migrations) in Supabase SQL Editor before Live Mode `/leaderboard`, `/certificates/:code`, and Journey RPCs work; automated Jest/Vitest runner and ESLint are not configured.
- **Last Validation Performed:** `npm run build` (1728 modules transformed, 0 errors) and 10-case Demo Mode SSR verification (`TRANSLATION_PARITY_OK (857 keys)`, `ALL_10_RECOGNITION_TESTS_PASSED`).
- **Exact Next Recommended Development Task:** Review and apply `supabase/migrations/20261213_food_rescue_journey_and_recognition.sql` and `supabase/migrations/20261213_recognition_ngo_provider_and_notes.sql` in Supabase SQL Editor, then test Live Mode `/leaderboard`, `/profile#my-badges`, NGO certificates, and thank-you notes in the browser.
