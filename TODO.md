# FoodBridge — Development Roadmap

This is a proposed prioritized roadmap based on repository inspection. Items marked “verify” are not confirmed defects; they are validation work because the ZIP does not prove runtime behavior.

## P0 — Establish a reliable baseline
- [ ] Install dependencies with `npm install`.
- [x] Run `npm run build`; record exact output and fix only reproducible build errors.
- [ ] Run the app in Demo Mode and walk through every role.
- [ ] Verify provider listing creation/edit/status flow.
- [ ] Verify NGO discovery, filters, map, request and request status flow.
- [ ] Verify volunteer task claim and status progression.
- [ ] Verify admin verification, listings, statistics and activity logs.
- [ ] Test empty states, loading states, validation and error feedback.
- [ ] Confirm the repository has no real credentials or private user data before sharing.

## P1 — Validate live Supabase integration
- [ ] Create/use a dedicated Supabase project and apply `supabase/schema.sql` in a test environment.
- [ ] Apply `supabase/migrations/20261211_dual_role_capabilities.sql` to live Supabase project and verify dual-role RLS policies (`user_capabilities`, `has_capability`, `chk_delivery_volunteer_not_provider`).
- [ ] Configure local `.env` using `.env.example`; never commit `.env`.
- [ ] Test signup/profile trigger and email-confirmation behavior.
- [ ] Test all role workflows with separate accounts.
- [ ] Test image upload and public image retrieval in `food-images`.
- [ ] Test RLS as anonymous, provider, NGO, volunteer and admin users; record expected vs actual permissions.
- [ ] Review broad table policies and tighten any access that is not required.
- [ ] Confirm request approval, self-pickup completion and delivery task creation are consistent and atomic where needed.
- [ ] Test expired listing behavior and status transitions.

## P2 — Product correctness and safety
- [ ] Define explicit allowed state transitions for listings, requests and delivery tasks.
- [ ] Prevent over-requesting beyond remaining servings, including concurrent requests.
- [ ] Define how multiple NGOs can request the same listing and how available quantity is reserved.
- [ ] Validate timestamps, expiry windows, positive quantities and pickup details on both client and database sides.
- [ ] Add clear food handling, storage, prepared-at and best-before/expiry guidance.
- [ ] Clarify verification requirements for providers, NGOs and volunteers.
- [ ] Add user-facing reporting/contact flow for unsafe or inaccurate listings.

## P3 — Reliability, maintainability and demo readiness
- [ ] Add automated tests for formatters and core data-service state transitions.
- [ ] Add lint/format scripts and establish conventions.
- [ ] Add structured error logging (without credentials or sensitive data).
- [ ] Check accessibility, keyboard navigation and mobile responsiveness.
- [ ] Add a documented demo reset procedure and known demo limitations.
- [ ] Review map behavior when geolocation is denied or coordinates are missing.
- [ ] Confirm Vercel environment variables and production deployment behavior.
- [ ] Add screenshots/demo script and a concise judge-facing product walkthrough if preparing for a hackathon.

## P4 — Future enhancements (only after core workflows are stable)
- [ ] Notifications for new requests, approvals, claims and delivery completion.
- [ ] Distance-based discovery and route/distance estimates.
- [ ] Better inventory reservation and real-time updates.
- [ ] Impact reporting (meals rescued, estimated waste avoided) with transparent calculation methodology.
- [ ] Organization verification document workflow.
- [ ] Analytics and operational dashboards.

## Open questions for the project owner
- [ ] Is the live Supabase project already configured, or is the current demo the primary build?
- [ ] Which feature is the next hackathon submission priority?
- [ ] Are notifications, distance calculations or route optimization required in the current MVP?
- [ ] What are the expected food-safety and verification rules for the target launch geography?
