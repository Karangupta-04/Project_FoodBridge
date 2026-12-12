/**
 * Platform-wide environmental impact estimation fallback configuration.
 *
 * Architecture:
 * - In Supabase Live Mode, the authoritative source of truth is the
 *   `public.platform_settings` table (`key = 'co2_factor_per_meal'`), read by
 *   both `public.get_platform_stats()` (SQL RPC) and `dataService.getCo2FactorPerMeal()`.
 * - This constant (`1.15` kg CO2e per rescued meal/serving) serves strictly as the
 *   offline Demo Mode default and temporary database-failure fallback, matching
 *   the initial seed in `supabase/migrations/20261212_platform_settings_co2_factor.sql`.
 * - This factor is a platform estimation assumption and has NOT been independently
 *   validated.
 */
export const CO2_FACTOR_PER_MEAL = 1.15;
