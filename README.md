# FoodBridge — Smart Surplus Food Redistribution Platform

> **"Rescue surplus food. Connect communities. Reduce waste."**

FoodBridge is a hyperlocal food redistribution web application connecting food providers (restaurants, student hostels, caterers, bakeries) with verified NGOs/shelters and community volunteer couriers.

## Core Capabilities

- **Dual-Mode Architecture (Transparent Demo Mode + Live Supabase):**
  - Runs out-of-the-box in **Interactive Demo Mode** (persisted in `localStorage`) with realistic sample organizations, surplus batches, requests, and deliveries—plus a 1-click **Switch Demo Role** menu for hackathon demos.
  - Switches automatically to **Supabase Live Mode** (Auth, PostgreSQL, Row Level Security, Storage) as soon as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are configured.
- **Role-Based Workflows:**
  - **Food Providers:** Publish surplus batches with a mandatory **Raw Food** or **Cooked Food** classification, optional uploaded food photos (no default stock image is attached), dietary tags, serving counts, urgency/expiry window, and interactive Leaflet map pins; review and accept/decline NGO requests.
  - **NGOs / Shelters:** Discover nearby surplus via list or **Leaflet + OpenStreetMap** map view, filter by Raw/Cooked type, category, dietary tags, and urgency, submit requests (Riding Savior delivery or self-pickup), and track delivery status.
  - **Riding Saviors:** Browse approved pickup missions, inspect Provider → NGO route polylines on OpenStreetMap, claim pickups, and advance status (`Claimed` → `Picked Up` → `Delivered`).
  - **Administrators:** Verify or reject registered organizations (`pending` → `verified`), monitor all platform listings, inspect category analytics, and review live activity logs.
- **Additional UX Features:**
  - **Dark / Light Theme Toggle** (`ThemeContext.jsx`, persisted in `localStorage`) and **English ↔ हिंदी Language Switcher** (`LanguageContext.jsx` + `src/i18n/translations.js` with `Noto Sans Devanagari` typography) in the top-left navbar.
  - **AI Project Memory:** See [`PROJECT_CONTEXT.md`](./PROJECT_CONTEXT.md) (authoritative handover document) and [`AGENTS.md`](./AGENTS.md).

## Tech Stack

- **Frontend:** React 18, Vite, Tailwind CSS, React Router, Lucide Icons
- **Maps:** Leaflet + OpenStreetMap
- **Backend & Security:** Supabase Authentication, PostgreSQL, Storage (`food-images`), Row Level Security (`supabase/schema.sql`)
- **Deployment:** Vercel (`vercel.json`)

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. By default (without `.env`), FoodBridge runs in **Demo Mode**.

To connect a live Supabase backend, follow [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md).

New food batches require an explicit **Raw Food** or **Cooked Food** selection. Existing database records remain unclassified until a provider reviews and classifies them. Apply [`supabase/migrations/20261212_food_preparation_type.sql`](./supabase/migrations/20261212_food_preparation_type.sql) to an existing Supabase project.

## Project Structure

```text
foodbridge/
├── index.html
├── package.json
├── tailwind.config.js
├── vercel.json
├── .env.example
├── SUPABASE_SETUP.md
├── supabase/
│   ├── schema.sql          # Tables, enums, triggers, RLS policies & Storage bucket
│   └── seed.sql            # Admin & test account promotion SQL snippets
└── src/
    ├── App.jsx
    ├── index.css
    ├── lib/supabase.js     # Safe Supabase client initialization
    ├── context/AuthContext.jsx
    ├── data/demoSeed.js    # Realistic hyperlocal sample data
    ├── services/dataService.js
    ├── utils/formatters.js
    ├── components/
    │   ├── common/         # FoodImage, StatusBadge, StatCard, VerificationBanner, ProtectedRoute
    │   ├── layout/         # Navbar (with Demo Role Switcher), Footer
    │   ├── map/            # FoodMap & LocationPickerMap (Leaflet + OSM)
    │   └── ngo/            # RequestFoodModal
    └── pages/
        ├── LandingPage.jsx
        ├── ExplorePage.jsx
        ├── AuthPage.jsx
        ├── ProfilePage.jsx
        ├── ProviderDashboard.jsx
        ├── NgoDashboard.jsx
        ├── VolunteerDashboard.jsx
        └── AdminDashboard.jsx
```

## Deploying to Vercel

1. Push this folder to a GitHub repository.
2. Import the repository in Vercel (Framework Preset: **Vite**).
3. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Vercel Project Settings → Environment Variables (or omit them to deploy in Demo Mode).
4. Deploy — `vercel.json` handles SPA client-side routing automatically.
