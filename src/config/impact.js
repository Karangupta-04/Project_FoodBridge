/**
 * Platform-wide environmental impact estimation configuration.
 *
 * Architecture:
 * - In Supabase Live Mode, the authoritative emission factor is
 *   `public.platform_settings` (`key = 'co2_factor_per_meal'`), read by
 *   both `public.get_platform_stats()` (SQL RPC) and `dataService.getCo2FactorPerMeal()`.
 * - `CO2_FACTOR_PER_MEAL` (`1.15` kg CO2e per rescued meal/serving) is the
 *   Demo Mode default and temporary database-failure fallback, matching
 *   the seed in `supabase/migrations/20261212_platform_settings_co2_factor.sql`.
 * - This factor is a platform estimation assumption and has NOT been independently
 *   validated.
 * - `MONTHLY_CO2_GOAL_KG` is an in-code platform target so it can be changed
 *   without a database migration or UI redesign.
 */

export const CO2_FACTOR_PER_MEAL = 1.15;

/** Platform-wide monthly CO₂ avoidance goal (kg CO₂e). Change here to retarget the gauge. */
export const MONTHLY_CO2_GOAL_KG = 10000;

export function estimateCo2PreventedKg(meals, factor = CO2_FACTOR_PER_MEAL) {
  const safeMeals = Number(meals) || 0;
  const safeFactor = Number(factor);
  const activeFactor = Number.isFinite(safeFactor) && safeFactor >= 0 ? safeFactor : CO2_FACTOR_PER_MEAL;
  return Math.round(safeMeals * activeFactor);
}

export function getListingCompletionTimestamp(listing) {
  return listing?.updated_at || listing?.created_at || null;
}

export function monthKeyFromDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function isTimestampInCalendarMonth(iso, now = new Date()) {
  if (!iso) return false;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

/**
 * Build public-safe monthly progress and historical monthly totals from completed listings.
 * Uses the listing `updated_at` (fallback `created_at`) as the completion timestamp.
 */
export function buildCo2ImpactFromCompletedListings(
  listings,
  factor = CO2_FACTOR_PER_MEAL,
  now = new Date(),
  monthlyGoalKg = MONTHLY_CO2_GOAL_KG
) {
  const completed = (listings || []).filter((listing) => listing.status === 'completed');
  const currentMonthMeals = completed
    .filter((listing) => isTimestampInCalendarMonth(getListingCompletionTimestamp(listing), now))
    .reduce((sum, listing) => sum + (Number(listing.servings_estimate) || 0), 0);

  const currentMonthCo2Kg = estimateCo2PreventedKg(currentMonthMeals, factor);
  const goal = Number(monthlyGoalKg) > 0 ? Number(monthlyGoalKg) : MONTHLY_CO2_GOAL_KG;
  const progressPct = (currentMonthCo2Kg / goal) * 100;

  const months = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    const cursor = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    months.push({
      key: monthKeyFromDate(cursor),
      year: cursor.getFullYear(),
      month: cursor.getMonth(),
    });
  }

  const mealsByMonth = Object.fromEntries(months.map((entry) => [entry.key, 0]));
  for (const listing of completed) {
    const timestamp = getListingCompletionTimestamp(listing);
    if (!timestamp) continue;
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) continue;
    const key = monthKeyFromDate(date);
    if (key in mealsByMonth) {
      mealsByMonth[key] += Number(listing.servings_estimate) || 0;
    }
  }

  const trend = months.map((entry) => ({
    key: entry.key,
    year: entry.year,
    month: entry.month,
    meals: mealsByMonth[entry.key],
    co2Kg: estimateCo2PreventedKg(mealsByMonth[entry.key], factor),
  }));

  return {
    co2FactorPerMeal: Number.isFinite(Number(factor)) ? Number(factor) : CO2_FACTOR_PER_MEAL,
    currentMonthMeals,
    currentMonthCo2Kg,
    monthlyGoalKg: goal,
    progressPct,
    gaugeFillPct: Math.min(100, Math.max(0, progressPct)),
    trend,
    hasHistoricalData: completed.length > 0,
  };
}
