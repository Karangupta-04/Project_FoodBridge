# FoodBridge — Supabase Backend Setup Guide

FoodBridge automatically detects whether Supabase credentials are present. If you have not configured Supabase yet, the app runs in **Demo Mode** using browser `localStorage` so you can test every feature immediately.

Follow these steps to connect a real Supabase backend:

## 1. Create a Supabase Project

1. Go to [supabase.com](https://supabase.com) and create a new project.
2. Wait for the PostgreSQL database to finish provisioning.

## 2. Run the Schema & RLS Script

1. Open your Supabase Dashboard → **SQL Editor**.
2. Copy the entire contents of [`supabase/schema.sql`](./supabase/schema.sql) and run it.
3. This creates:
   - Tables: `profiles`, `food_listings`, `food_requests`, `delivery_tasks`, `user_capabilities`, `verification_settings`, `delivery_verification_events`, `notifications`, `activity_logs`
   - Trigger `on_auth_user_created` to automatically create a `profiles` row whenever a user signs up
   - Strict **Row Level Security (RLS)** policies on all tables
   - Public `food-images` **Supabase Storage** bucket and private `delivery-verification` bucket with signed-URL access policies
   - Incremental migrations in `supabase/migrations/` (run `20261212_two_stage_camera_verification.sql` if upgrading an existing project)

## 2B. Deploy the Image Comparison Edge Function (Two-Stage Camera Verification)

Deploy `supabase/functions/compare-delivery-images/index.ts` so NGO confirmation photos are compared against Riding Saviour handover photos on the backend:

```bash
supabase functions deploy compare-delivery-images
```

Optional Edge Function secret to override the database `verification_settings.similarity_threshold` (default `70`):

```bash
supabase secrets set SIMILARITY_THRESHOLD=70
```

## 3. Configure Environment Variables

1. In Supabase Dashboard → **Project Settings → API**, copy your **Project URL** and **anon public key**.
2. Create a `.env` file in the root of the project:

```bash
cp .env.example .env
```

3. Fill in `.env`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_PUBLIC_ANON_KEY
```

4. Restart the Vite dev server (`npm run dev`). The navbar badge will switch from **Demo Mode** to **Supabase Live**.

## 4. Create & Promote Your Admin Account

For security, the signup trigger prevents self-registering as `admin`.

1. Sign up normally via the app's `/auth?mode=signup` screen (choose any role).
2. In Supabase **SQL Editor**, run:

```sql
update public.profiles
set role = 'admin', verification_status = 'verified'
where email = 'your-admin-email@example.com';
```

3. Refresh the app — you now have full access to `/dashboard/admin` to verify Food Providers and NGOs!

## 5. Optional: Email Confirmation for Hackathons

During fast hackathon demos, if you want instant signup without waiting for confirmation emails, go to **Authentication → Providers → Email** in Supabase and disable **Confirm email**.
