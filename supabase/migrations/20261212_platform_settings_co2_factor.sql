-- =============================================================================
-- FoodBridge Migration: Centralized Platform Settings & CO2 Factor Source of Truth
-- Non-destructive additive migration safe for existing data and deployments
-- =============================================================================

-- 1. Platform configuration table for shared operational/methodology constants
create table if not exists public.platform_settings (
  key text primary key,
  numeric_value numeric(10, 4) not null check (numeric_value >= 0),
  description text,
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_platform_settings_updated_at on public.platform_settings;
create trigger trg_platform_settings_updated_at
  before update on public.platform_settings
  for each row execute function public.set_updated_at();

-- 2. Seed default CO2 emission factor (1.15 kg CO2e/serving) without overwriting
--    any already-configured value in existing deployments.
insert into public.platform_settings (key, numeric_value, description)
values (
  'co2_factor_per_meal',
  1.15,
  'Configurable platform estimation assumption (kg CO2e per rescued meal/serving); not independently validated.'
)
on conflict (key) do nothing;

-- 3. Least-privilege table grants & RLS (publicly readable methodology config, admin-only writes)
grant select on public.platform_settings to anon, authenticated;
grant insert, update, delete on public.platform_settings to authenticated;
grant all on public.platform_settings to service_role;

alter table public.platform_settings enable row level security;

drop policy if exists "Public can read platform settings" on public.platform_settings;
create policy "Public can read platform settings"
  on public.platform_settings for select
  using (true);

drop policy if exists "Only admins can modify platform settings" on public.platform_settings;
create policy "Only admins can modify platform settings"
  on public.platform_settings for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 4. Update get_platform_stats() RPC to read co2_factor_per_meal from platform_settings
--    and return co2FactorPerMeal so UI disclosures always match the DB calculation.
create or replace function public.get_platform_stats()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with completed_meals as (
    select coalesce(sum(servings_estimate), 0)::bigint as total_meals
    from public.food_listings
    where status = 'completed'
  ),
  co2_factor as (
    select coalesce(
      (select numeric_value from public.platform_settings where key = 'co2_factor_per_meal'),
      1.15
    )::numeric as factor_per_meal
  ),
  active_batches as (
    select count(*)::bigint as active_count
    from public.food_listings
    where status in ('available', 'requested')
  ),
  verified_orgs as (
    select
      count(*) filter (where role = 'ngo' and verification_status = 'verified')::bigint as verified_ngos,
      count(*) filter (
        where verification_status = 'verified'
          and (
            role = 'provider'
            or exists (
              select 1 from public.user_capabilities uc
              where uc.user_id = profiles.id and uc.capability = 'provider'
            )
          )
      )::bigint as verified_providers
    from public.profiles
  ),
  delivered_tasks as (
    select count(*)::bigint as completed_deliveries
    from public.delivery_tasks
    where status = 'delivered'
  )
  select jsonb_build_object(
    'totalMealsRescued', (select total_meals from completed_meals),
    'activeListingsCount', (select active_count from active_batches),
    'verifiedNgos', (select verified_ngos from verified_orgs),
    'verifiedProviders', (select verified_providers from verified_orgs),
    'completedDeliveries', (select completed_deliveries from delivered_tasks),
    'co2PreventedKg', round((select total_meals from completed_meals) * (select factor_per_meal from co2_factor))::bigint,
    'co2FactorPerMeal', (select factor_per_meal from co2_factor)::double precision
  );
$$;

grant execute on function public.get_platform_stats() to anon, authenticated;

-- 5. Refresh PostgREST schema cache so the new table and RPC fields are immediately exposed
notify pgrst, 'reload schema';
