# FoodBridge — Supabase Database Migration Audit & Teammate Handover

> **Scope:** Complete, dependency-aware Supabase database handover for **The Food Rescue Journey**: Ranking & Leaderboard, Achievement Badges, NGO Appreciation Certificates (for Riding Saviors and Food Providers), NGO-Only Thank-You Notes, Sponsorship Offers, Mentorship Tips, and Admin Recognition Moderation.
>
> **Important:** Local `supabase/schema.sql` is synchronized with the latest code, **but `schema.sql` is not proof that migrations have been applied to Live Supabase**. Because this environment has no direct access to the live Supabase migration history table (`supabase_migrations.schema_migrations`), the applied vs. pending status of every migration on Live Supabase is **UNKNOWN** and must be verified by the database maintainer before executing any script.

---

## Section 1 — Executive Summary

To make all FoodBridge recognition, ranking, badge, certificate, and thank-you note features work in **Supabase Live Mode**, the database must have:

1. **Foundation Permissions & Dual-Role Capabilities (`20261211_*`)**: Explicit `GRANT`s, `profiles.rejection_reason`, `user_capabilities`, `has_capability()`, `is_verified_user()`, `is_admin()`, `get_public_org_summaries()`, `get_participant_profiles()`, and `get_platform_stats()`.
2. **Verified Rescue & Camera Verification Columns (`20261212_*`)**:
   - `delivery_tasks` independent status columns (`delivery_status`, `image_comparison_status`), `delivery_code`, verification timestamps (`ngo_verified_at`, `comparison_completed_at`, `admin_reviewed_at`), `notifications`, `verification_settings`, `delivery_verification_events`, and `delivery-verification` Storage RLS.
   - `food_requests` NGO self-pickup verification columns (`pickup_status`, `image_verification_status`, `verified_at`, `admin_reviewed_at`) + storage RLS fix.
3. **Food Rescue Journey & Recognition Core (`20261213_food_rescue_journey_and_recognition.sql`)**:
   - `profiles.leaderboard_visible`, `food_listings.completed_at` (with tamper-proof triggers), `ranking_flags`, `ranking_adjustments`, `appreciation_certificates`, `sponsorship_offers`, `thank_you_notes`, `mentorship_tips`, `certificate_code_seq`, RLS policies, and `SECURITY DEFINER` RPCs (`get_public_leaderboard`, `get_my_journey_summary`, `get_public_community_impact`, `issue_appreciation_certificate`, `verify_public_certificate`, `get_public_appreciation_wall`, `get_public_mentorship_tips`, `respond_sponsorship_offer`, `sync_ranking_flags_for_verified_contributions`, `admin_review_ranking_flag`, `admin_revoke_certificate`).
4. **NGO-to-Provider Certificates, NGO-Only Thank-You Notes & NGO Self-Pickup Progress (`20261213_recognition_ngo_provider_and_notes.sql`)**:
   - Extends `appreciation_certificates` with `recipient_id`, `recipient_role` (`'volunteer' | 'provider'`), `request_id`, nullable `volunteer_id`/`delivery_id`, and activity-role partial unique indexes.
   - Replaces the 4-parameter `issue_appreciation_certificate` with the 6-parameter version supporting both Riding Saviors and Food Providers (via verified deliveries and verified self-pickups).
   - Tightens `thank_you_notes` `INSERT` RLS so **only verified NGOs** can send thank-you notes (removing Food Provider sending permission at the database boundary).
   - Updates `verify_public_certificate`, `get_public_appreciation_wall`, and `get_my_journey_summary` (so `ngoVerifiedDeliveries` includes verified NGO self-pickups).

### Frontend vs. Database Calculation Split (Badges)
- **Database-backed:** `get_my_journey_summary()` computes verified `providerServingsAllTime`, `providerServingsThisMonth`, `volunteerDeliveriesAllTime`, `volunteerDeliveriesThisMonth`, `ngoVerifiedDeliveries` (verified deliveries + verified self-pickups), `tenureDays`, `createdAt`, `leaderboardVisible`, `providerRank`, `providerTotal`, `volunteerRank`, `volunteerTotal`.
- **Frontend-computed (pure functions in `src/config/journey.js`):**
  - Five main journey levels (`seedling`, `sprout`, `harvester`, `guardian`, `community_pillar`) and role-specific titles/thresholds (`computeJourneyProgress()`).
  - Six milestone badges (`first_food_rescue`, `first_successful_delivery`, `consistent_contributor`, `community_supporter`, `long_term_contributor`, `trusted_food_partner`) via `evaluateMilestoneBadges()`.
  - No separate `user_badges` table is required.

---

## Section 2 — Exact Migration File List

All 11 migration files in `supabase/migrations/`:

1. `supabase/migrations/20261211_dual_role_capabilities.sql`
2. `supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql`
3. `supabase/migrations/20261212_two_stage_camera_verification.sql`
4. `supabase/migrations/20261212_image_comparison_outcomes_and_retry.sql`
5. `supabase/migrations/20261212_allow_self_delivery_dual_role.sql`
6. `supabase/migrations/20261212_platform_settings_co2_factor.sql`
7. `supabase/migrations/20261212_food_preparation_type.sql`
8. `supabase/migrations/20261212_ngo_self_pickup_camera_verification.sql`
9. `supabase/migrations/20261212_fix_self_pickup_storage_rls.sql`
10. `supabase/migrations/20261213_food_rescue_journey_and_recognition.sql`
11. `supabase/migrations/20261213_recognition_ngo_provider_and_notes.sql`

Supporting reference files:
- `supabase/schema.sql` (synchronized full schema snapshot)
- `supabase/seed.sql` (manual admin promotion / verification SQL notes)

---

## Section 3 — Recommended Execution Order

> **Do not run migrations in alphabetical order.** Several `20261212_*` files depend on `20261212_two_stage_camera_verification.sql`, and `20261212_fix_self_pickup_storage_rls.sql` must run *after* `20261212_ngo_self_pickup_camera_verification.sql` (alphabetically `fix_...` comes before `ngo_...`!).

| Step | Exact Filename | Classification | Depends On | Required For |
|---|---|---|---|---|
| 0 | Base `profiles`, `food_listings`, `food_requests`, `delivery_tasks`, `activity_logs` (from `schema.sql` initial setup) | Conditional (already applied on existing DB) | `pgcrypto` extension | Everything |
| 1 | `20261211_dual_role_capabilities.sql` | Conditional (safe/idempotent if already applied; superseded by Step 2) | Step 0 | Dual-role capabilities |
| 2 | `20261211_fix_verification_and_food_listings_permissions.sql` | **Required** (if not yet applied) | Step 0 | Ranking, Badges, Certificates, Thank-You Notes, Core RLS/GRANTs |
| 3 | `20261212_two_stage_camera_verification.sql` | **Required** (if not yet applied) | Step 2 | Ranking, Badges, Certificates, Thank-You Notes (`delivery_status`, `image_comparison_status`, `notifications`) |
| 4 | `20261212_image_comparison_outcomes_and_retry.sql` | Conditional (Required for 3-way comparison / `Not Matched` / `Comparison Failed`) | Step 3 | Core delivery verification |
| 5 | `20261212_allow_self_delivery_dual_role.sql` | Conditional (Required for dual-role self-delivery) | Step 3 | Dual-role deliveries |
| 6 | `20261212_platform_settings_co2_factor.sql` | Conditional (Required for `platform_settings` CO₂ factor; overrides `get_platform_stats()`) | Step 3 | Landing/Admin CO₂ stats |
| 7 | `20261212_food_preparation_type.sql` | Conditional (Required for Raw/Cooked listing filter) | Step 0 | Surplus listing creation/filtering |
| 8 | `20261212_ngo_self_pickup_camera_verification.sql` | **Required** (if not yet applied) | Step 3 | Ranking, NGO Badges, Provider Certificates & Thank-You Notes (self-pickup columns) |
| 9 | `20261212_fix_self_pickup_storage_rls.sql` | **Required** if Step 8 is applied | Step 8 | Self-pickup storage RLS & proof submission |
| 10 | `20261213_food_rescue_journey_and_recognition.sql` | **Required** (Pending) | Steps 2, 3, 8 | **Ranking, Badges, Certificates, Thank-You Notes, Sponsorships, Mentorship, Admin Moderation** |
| 11 | `20261213_recognition_ngo_provider_and_notes.sql` | **Required** (Pending) | Step 10 | **NGO → Provider Certificates, 6-param Certificate RPC, NGO-Only Thank-You Notes, NGO Self-Pickup Badges** |

---

## Section 4 — Migration-by-Migration Explanation

1. **`supabase/migrations/20261211_dual_role_capabilities.sql`**
   - **Purpose:** Introduces dual-role `provider` ↔ `volunteer` support.
   - **Objects:** Creates `public.user_capabilities`, `idx_user_capabilities_user`, `handle_new_user()`, `has_capability()`, `chk_delivery_volunteer_not_provider`, and capability-aware RLS policies on `user_capabilities`, `food_listings`, `food_requests`, `delivery_tasks`.
2. **`supabase/migrations/20261211_fix_verification_and_food_listings_permissions.sql`**
   - **Purpose:** Fixes `42501 permission denied` and `profiles` RLS blocking joined org reads.
   - **Objects:** Adds `profiles.rejection_reason`, ensures `user_capabilities`, creates `current_user_role()`, `current_user_verification_status()`, `current_user_rejection_reason()`, `is_verified_user()`, `is_admin()`, `has_capability()`, `handle_capability_activation()` + `trg_user_capabilities_after_insert`, `enforce_food_listing_update()` + `trg_food_listings_enforce_update`, `admin_verify_user()`, `activate_user_capability()`, `get_public_org_summaries()`, `get_participant_profiles()`, `get_platform_stats()`, and explicit table/function `GRANT`s.
3. **`supabase/migrations/20261212_two_stage_camera_verification.sql`**
   - **Purpose:** Two-stage camera verification for deliveries.
   - **Objects:** Adds `'verified'` to `delivery_status` enum, `delivery_code_seq`, `delivery_tasks` columns (`delivery_code`, `delivery_status`, `image_comparison_status`, `rider_photo_path`, `ngo_photo_path`, `rider_verified_at`, `ngo_verified_at`, `ngo_verified_by`, `similarity_score`, `comparison_details`, `comparison_completed_at`, `admin_reviewed_by`, `admin_reviewed_at`, `admin_review_notes`), tables `verification_settings`, `delivery_verification_events`, `notifications`, triggers `trg_delivery_tasks_before_insert`, `trg_delivery_tasks_enforce_update`, RPCs `submit_rider_handover_proof`, `submit_ngo_received_proof`, `complete_delivery_image_comparison`, `admin_review_delivery_verification`, `update_similarity_threshold`, `mark_notification_read`, `can_access_delivery_verification_object`, private storage bucket `delivery-verification` policies, Realtime publication.
4. **`supabase/migrations/20261212_image_comparison_outcomes_and_retry.sql`**
   - **Purpose:** Adds `'Not Matched'` and `'Comparison Failed'` states and retry support.
   - **Objects:** Updates `delivery_tasks.image_comparison_status` check constraint, `submit_ngo_received_proof`, `complete_delivery_image_comparison`, adds `mark_delivery_comparison_failed`.
5. **`supabase/migrations/20261212_allow_self_delivery_dual_role.sql`**
   - **Purpose:** Allows dual-role Provider/Riding Savior accounts to claim and deliver their own listings.
   - **Objects:** Drops `chk_delivery_volunteer_not_provider`, updates `delivery_tasks` RLS, `submit_rider_handover_proof`, `can_access_delivery_verification_object`.
6. **`supabase/migrations/20261212_platform_settings_co2_factor.sql`**
   - **Purpose:** Stores `co2_factor_per_meal = 1.15` in `public.platform_settings` and updates `get_platform_stats()`.
7. **`supabase/migrations/20261212_food_preparation_type.sql`**
   - **Purpose:** Adds nullable `food_listings.food_preparation_type` (`'raw' | 'cooked'`), trigger `trg_food_listings_require_preparation_type`, and `idx_food_listings_preparation_type_status`.
8. **`supabase/migrations/20261212_ngo_self_pickup_camera_verification.sql`**
   - **Purpose:** Single-side live camera verification for NGO self-pickups.
   - **Objects:** Adds `food_requests` columns (`ngo_pickup_image_url`, `image_verification_status`, `pickup_status`, `verified_at`, `verification_result`, `admin_reviewed_by`, `admin_reviewed_at`, `admin_review_notes`), indexes, `trg_food_requests_enforce_update`, RPCs (`submit_self_pickup_verification_proof`, `complete_self_pickup_verification`, `mark_self_pickup_verification_failed`, `admin_review_self_pickup_verification`), updates `can_access_delivery_verification_object`.
9. **`supabase/migrations/20261212_fix_self_pickup_storage_rls.sql`**
   - **Purpose:** Fixes storage RLS object path parsing and `submit_self_pickup_verification_proof` for self-pickup photos.
10. **`supabase/migrations/20261213_food_rescue_journey_and_recognition.sql`**
    - **Purpose:** Core Food Rescue Journey, Leaderboard, Ranking Caps/Flags, Certificates, Sponsorships, Thank-You Notes, Mentorship Tips.
    - **Objects:**
      - Columns: `profiles.leaderboard_visible`, `food_listings.completed_at`.
      - Backfill: Populates `food_listings.completed_at` from verified `delivery_tasks` and verified `food_requests` where `completed_at is null`.
      - Triggers: `trg_food_listings_completed_at` (`enforce_food_listing_completed_at`), `trg_sync_listing_completed_at_delivery`, `trg_sync_listing_completed_at_self_pickup`; updates `enforce_food_listing_update`.
      - Tables: `ranking_flags`, `ranking_adjustments`, `appreciation_certificates`, `sponsorship_offers`, `thank_you_notes`, `mentorship_tips`.
      - Sequence: `certificate_code_seq` (starts at `1001`).
      - RPCs: `respond_sponsorship_offer`, `sync_ranking_flags_for_verified_contributions`, `get_public_leaderboard`, `get_my_journey_summary`, `get_public_community_impact`, `issue_appreciation_certificate` (4-arg), `verify_public_certificate`, `get_public_appreciation_wall`, `get_public_mentorship_tips`, `admin_review_ranking_flag`, `admin_revoke_certificate`.
11. **`supabase/migrations/20261213_recognition_ngo_provider_and_notes.sql`**
    - **Purpose:** Extends NGO recognition to Food Providers, enforces NGO-only thank-you notes, and counts NGO self-pickups in journey summaries.
    - **Objects:**
      - Alters `appreciation_certificates`: adds `recipient_id`, `recipient_role` (`'volunteer' | 'provider'`), `request_id`; backfills `recipient_id = volunteer_id`; makes `volunteer_id` and `delivery_id` nullable; adds `chk_appreciation_certificates_recipient_role` and `chk_appreciation_certificates_activity_ref`; replaces `appreciation_certificates_ngo_id_delivery_id_key` with `idx_certificates_unique_delivery_role` and `idx_certificates_unique_request_role` + `idx_certificates_recipient`; updates `SELECT` RLS.
      - Drops 4-arg `issue_appreciation_certificate(uuid, uuid, text, text)` and creates 6-arg `issue_appreciation_certificate(uuid, uuid, text, text, text, uuid)` with defaults.
      - Updates `verify_public_certificate(text)` (adds `recipientRole` + provider privacy label).
      - Replaces `thank_you_notes` `INSERT` RLS policy with `"Verified NGO can send thank you note"` (blocks Providers/Volunteers at DB level).
      - Updates `get_public_appreciation_wall(integer)` (provider privacy label) and `get_my_journey_summary()` (includes verified self-pickups in `ngoVerifiedDeliveries`).

---

## Section 5 — Database Object Inventory

### Required Tables & Key Columns
- `public.profiles`: `id`, `role`, `verification_status`, `rejection_reason` (`20261211_fix_...`), `leaderboard_visible` (`20261213_food_rescue_...`), `created_at`
- `public.user_capabilities`: `id`, `user_id`, `capability`, `activated_at` (`20261211_dual_role_...` / `20261211_fix_...`)
- `public.food_listings`: `id`, `provider_id`, `servings_estimate`, `status`, `completed_at` (`20261213_food_rescue_...`)
- `public.food_requests`: `id`, `listing_id`, `ngo_id`, `delivery_preference`, `status`, `pickup_status`, `image_verification_status`, `verified_at`, `admin_reviewed_at` (`20261212_ngo_self_pickup_...`)
- `public.delivery_tasks`: `id`, `delivery_code`, `listing_id`, `request_id`, `provider_id`, `ngo_id`, `volunteer_id`, `delivery_status`, `image_comparison_status`, `ngo_verified_at`, `comparison_completed_at`, `admin_reviewed_at` (`20261212_two_stage_...`)
- `public.notifications`: `id`, `recipient_id`, `delivery_id`, `type`, `title`, `message`, `is_read`, `created_at` (`20261212_two_stage_...`)
- `public.ranking_flags`: `id`, `user_id`, `category`, `entity_type`, `entity_id`, `flag_type`, `flag_date`, `raw_value`, `capped_value`, `reason`, `status`, `admin_notes`, `reviewed_by`, `reviewed_at` (`20261213_food_rescue_...`)
- `public.ranking_adjustments`: `id`, `user_id`, `category`, `delta_value`, `reason`, `admin_id`, `created_at` (`20261213_food_rescue_...`)
- `public.appreciation_certificates`: `id`, `certificate_code`, `ngo_id`, `recipient_id`, `recipient_role`, `volunteer_id`, `delivery_id`, `request_id`, `title`, `message`, `issued_at`, `status`, `revoked_by`, `revoked_at`, `revoke_reason` (`20261213_food_rescue_...` + `20261213_recognition_ngo_provider_...`)
- `public.sponsorship_offers`: `id`, `provider_id`, `volunteer_id`, `offer_type`, `title`, `description`, `terms`, `status`, `moderation_note`, `created_at`, `updated_at` (`20261213_food_rescue_...`)
- `public.thank_you_notes`: `id`, `sender_id`, `sender_role`, `recipient_id`, `delivery_id`, `message`, `is_public`, `moderation_status`, `created_at` (`20261213_food_rescue_...`, RLS tightened in `20261213_recognition_ngo_provider_...`)
- `public.mentorship_tips`: `id`, `author_id`, `category`, `tip_text`, `moderation_status`, `created_at` (`20261213_food_rescue_...`)

### Required RPCs / Functions & Execute Grants
| Function | Execute Grant | Source Migration |
|---|---|---|
| `get_public_org_summaries(uuid[])` | `anon, authenticated` | `20261211_fix_...` |
| `get_public_leaderboard(text, text, integer)` | `anon, authenticated` | `20261213_food_rescue_...` |
| `get_my_journey_summary()` | `authenticated` | `20261213_recognition_ngo_provider_...` |
| `get_public_community_impact()` | `anon, authenticated` | `20261213_food_rescue_...` |
| `issue_appreciation_certificate(uuid, uuid, text, text, text, uuid)` | `authenticated` | `20261213_recognition_ngo_provider_...` |
| `verify_public_certificate(text)` | `anon, authenticated` | `20261213_recognition_ngo_provider_...` |
| `get_public_appreciation_wall(integer)` | `anon, authenticated` | `20261213_recognition_ngo_provider_...` |
| `get_public_mentorship_tips(integer)` | `anon, authenticated` | `20261213_food_rescue_...` |
| `respond_sponsorship_offer(uuid, text)` | `authenticated` | `20261213_food_rescue_...` |
| `sync_ranking_flags_for_verified_contributions()` | `authenticated` (Admin check inside) | `20261213_food_rescue_...` |
| `admin_review_ranking_flag(uuid, text, text)` | `authenticated` (Admin check inside) | `20261213_food_rescue_...` |
| `admin_revoke_certificate(uuid, text)` | `authenticated` (Admin check inside) | `20261213_food_rescue_...` |

### Required Indexes, Triggers, Sequences & Extensions
- **Extension:** `pgcrypto` (for `gen_random_uuid()`).
- **Sequence:** `public.certificate_code_seq` (`grant usage, select ... to authenticated`).
- **Indexes:** `idx_food_listings_completed_at`, `idx_ranking_flags_unique_entity`, `idx_ranking_flags_unique_daily`, `idx_ranking_flags_status`, `idx_ranking_flags_user`, `idx_ranking_adjustments_user`, `idx_certificates_volunteer`, `idx_certificates_recipient`, `idx_certificates_code`, `idx_certificates_unique_delivery_role`, `idx_certificates_unique_request_role`, `idx_sponsorship_volunteer`, `idx_sponsorship_provider`, `idx_thank_you_recipient`.
- **Triggers:** `trg_food_listings_completed_at`, `trg_sync_listing_completed_at_delivery`, `trg_sync_listing_completed_at_self_pickup`, `trg_sponsorship_offers_updated_at`.
- **Schema Cache Refresh:** `notify pgrst, 'reload schema';` at the end of migrations.

---

## Section 6 — Existing Versus New Database Changes

- **Already in Base/Pre-Dec 13 Migrations:** `profiles`, `food_listings`, `food_requests`, `delivery_tasks`, `activity_logs`, `user_capabilities`, `verification_settings`, `delivery_verification_events`, `notifications`, `platform_settings`, plus camera verification & self-pickup columns/RPCs.
- **Introduced by `20261213_food_rescue_journey_and_recognition.sql`:** `leaderboard_visible`, `completed_at`, all 6 Journey/Recognition tables (`ranking_flags`, `ranking_adjustments`, `appreciation_certificates`, `sponsorship_offers`, `thank_you_notes`, `mentorship_tips`), `certificate_code_seq`, and all Journey/Recognition RPCs.
- **Introduced by `20261213_recognition_ngo_provider_and_notes.sql`:** Multi-recipient certificate columns (`recipient_id`, `recipient_role`, `request_id`), 6-parameter `issue_appreciation_certificate`, NGO-only `thank_you_notes` RLS, updated `verify_public_certificate`, `get_public_appreciation_wall`, and `get_my_journey_summary`.

---

## Section 7 — Conflicts and Risks

1. **4-Param vs. 6-Param `issue_appreciation_certificate` Transition:**
   - `20261213_food_rescue_journey_and_recognition.sql` creates the 4-arg function; `20261213_recognition_ngo_provider_and_notes.sql` explicitly runs `drop function if exists public.issue_appreciation_certificate(uuid, uuid, text, text);` before creating the 6-arg version so PostgREST never hits an ambiguous overload.
   - **Action:** Always run `20261213_food_rescue_journey_and_recognition.sql` *before* `20261213_recognition_ngo_provider_and_notes.sql` (never in reverse).
2. **`thank_you_notes` Provider Policy in `20261213_food_rescue_journey_and_recognition.sql`:**
   - The earlier Dec 13 migration includes `(sender_role = 'provider' ...)` in the `INSERT` policy. `20261213_recognition_ngo_provider_and_notes.sql` drops it and replaces it with NGO-only `INSERT`. Running only the first Dec 13 migration would leave Provider note insertion open in RLS.
3. **Alphabetical Filename Trap (`20261212_fix_self_pickup_storage_rls.sql`):**
   - `20261212_fix_self_pickup_storage_rls.sql` sorts alphabetically *before* `20261212_ngo_self_pickup_camera_verification.sql`, but it **depends** on `20261212_ngo_self_pickup_camera_verification.sql`. Run `ngo_self_pickup...` first, then `fix_self_pickup...`.
4. **Backward Compatibility of Existing Certificates:**
   - `20261213_recognition_ngo_provider_and_notes.sql` backfills `recipient_id = volunteer_id` where `recipient_id is null` and defaults `recipient_role = 'volunteer'`. Existing Riding Savior certificates remain valid and verifiable.

---

## Section 8 — Teammate's Required Actions

1. **Inspect Live Supabase Migration History:**
   - In Supabase Dashboard → SQL Editor, run the read-only inventory query below to see which tables, columns, and functions already exist on Live Supabase.
2. **Apply Missing Migrations in Dependency Order (Section 3):**
   - Open each required `.sql` file in `Project_FoodBridge/supabase/migrations/`, review it, and execute it in the exact order from Section 3 (skipping any `20261211`/`20261212` migration already verified as applied).
   - **Must run in order:** `20261213_food_rescue_journey_and_recognition.sql` → `20261213_recognition_ngo_provider_and_notes.sql`.
3. **Confirm Schema Cache Reload:**
   - Verify `notify pgrst, 'reload schema';` ran at the end of the final script (or reload schema in Supabase API settings).

---

## Section 9 — Post-Migration Verification (Read-Only SQL + App Checks)

### Read-Only SQL Inspection Queries (Safe to run before & after)
```sql
-- 1. Check required tables exist
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'profiles', 'user_capabilities', 'food_listings', 'food_requests', 'delivery_tasks',
    'notifications', 'ranking_flags', 'ranking_adjustments', 'appreciation_certificates',
    'sponsorship_offers', 'thank_you_notes', 'mentorship_tips'
  )
order by table_name;

-- 2. Check new columns on profiles, food_listings, appreciation_certificates
select table_name, column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'profiles' and column_name = 'leaderboard_visible')
    or (table_name = 'food_listings' and column_name = 'completed_at')
    or (table_name = 'appreciation_certificates' and column_name in ('recipient_id', 'recipient_role', 'request_id', 'volunteer_id', 'delivery_id'))
  )
order by table_name, column_name;

-- 3. Check exact RPC signatures (verify 6-param issue_appreciation_certificate and no 4-param duplicate)
select p.proname, pg_get_function_identity_arguments(p.oid) as args
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'get_public_leaderboard',
    'get_my_journey_summary',
    'get_public_community_impact',
    'issue_appreciation_certificate',
    'verify_public_certificate',
    'get_public_appreciation_wall',
    'get_public_mentorship_tips',
    'respond_sponsorship_offer',
    'sync_ranking_flags_for_verified_contributions',
    'admin_review_ranking_flag',
    'admin_revoke_certificate'
  )
order by p.proname;

-- 4. Check RLS policies on thank_you_notes and appreciation_certificates
select tablename, policyname, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and tablename in ('thank_you_notes', 'appreciation_certificates', 'ranking_flags', 'sponsorship_offers')
order by tablename, policyname;

-- 5. Smoke-test read-only public RPCs
select * from public.get_public_leaderboard('provider', 'all_time', 10);
select * from public.get_public_leaderboard('volunteer', 'this_month', 10);
select public.get_public_community_impact();
select * from public.get_public_appreciation_wall(10);
```

### Live Application Test Checklist
- **Leaderboard (`/leaderboard`):** Top Food Providers & Top Riding Saviors load for `This Month (UTC)` and `All Time`; current user is highlighted; opted-out users (`leaderboard_visible = false`) are hidden publicly while retaining private rank.
- **Badges (`/profile#my-badges` & dashboards):** Providers, Riding Saviors, and NGOs see their current level, contribution + tenure progress, 5 journey badges, and 6 milestones.
- **NGO Certificates:** Verified NGO issues certificate to a Riding Savior and to a Food Provider (delivery & self-pickup); `/certificates/:code` verifies both; Provider cannot issue certificates.
- **Thank-You Notes:** Verified NGO sends note to Riding Savior and Food Provider; Provider cannot send notes; pending notes stay hidden from recipients until Admin approves in `/dashboard/admin`; approved public notes appear on NGO Appreciation Wall.

---

## Section 10 — Unknowns

1. **Live Supabase Migration History:** Whether any of the `20261211_*`, `20261212_*`, or `20261213_*` migrations have already been executed on the live Supabase project is **UNKNOWN** from the local workspace and must be checked by your teammate using the read-only queries in Section 9.
2. **Deployed Edge Functions & Storage Bucket State:** Whether `compare-delivery-images` and `verify-self-pickup-image` Edge Functions and the `delivery-verification` private bucket are deployed on Live Supabase is **UNKNOWN** from local files.
3. **Live Database Verification:** None of the SQL scripts or Live Mode RPCs were executed against Live Supabase in this session.
