import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  MapPin,
  ShieldCheck,
  Truck,
  UtensilsCrossed,
  Building2,
  Leaf,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { dataService } from '../services/dataService';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { getUrgencyMeta, ROLE_META, isDualRoleUser } from '../utils/formatters';
import { FoodImage } from '../components/common/FoodImage';
import { FoodBridgeMap } from '../components/map/FoodBridgeMap';
import { MonthlyCo2Gauge } from '../components/impact/MonthlyCo2Gauge';
import { Co2AvoidedTrend } from '../components/impact/Co2AvoidedTrend';
import { MONTHLY_CO2_GOAL_KG } from '../config/impact';

export function LandingPage() {
  const { profile, isLiveBackend, signInAsDemoPersona } = useAuth();
  const { t } = useLanguage();
  const [stats, setStats] = useState(null);
  const [listings, setListings] = useState([]);
  const [co2Impact, setCo2Impact] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let mounted = true;
    const load = () => {
      Promise.all([
        dataService.getPlatformStats(),
        dataService.listListings({ includeAll: false }),
        dataService.getPublicCo2Impact(),
      ])
        .then(([s, l, impact]) => {
          if (!mounted) return;
          setStats(s);
          setListings(l);
          setCo2Impact(impact);
        })
        .finally(() => {
          if (mounted) setLoading(false);
        });
    };
    load();
    const onDemoUpdated = () => load();
    window.addEventListener('foodbridge:demo-updated', onDemoUpdated);
    return () => {
      mounted = false;
      window.removeEventListener('foodbridge:demo-updated', onDemoUpdated);
    };
  }, []);

  const handleQuickDemo = async (personaId, role) => {
    await signInAsDemoPersona(personaId);
    navigate(ROLE_META[role]?.dashboardPath || '/');
  };

  const featuredListings = listings.slice(0, 3);

  return (
    <div className="pb-12">
      {/* Hero Section */}
      <section className="border-b border-slate-200/80 bg-white">
        <div className="mx-auto grid max-w-7xl gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:items-center lg:px-8 lg:py-20">
          <div className="lg:col-span-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-forest-200 bg-forest-50 px-3 py-1 text-xs font-bold text-forest-700">
              <Leaf className="h-3.5 w-3.5" />
              {t('landing.badge')}
            </div>

            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-charcoal sm:text-5xl">
              {t('landing.heroTitleStart')}{' '}
              <span className="text-forest-600">{t('landing.heroTitleHighlight')}</span>{' '}
              {t('landing.heroTitleEnd')}
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg">
              {t('landing.heroSubtitle')}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              {profile ? (
                isDualRoleUser(profile) ? (
                  <>
                    <Link
                      to="/dashboard/provider"
                      className="btn-primary px-5 py-3 text-sm"
                    >
                      {t('landing.providerDashboardBtn')}
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      to="/dashboard/volunteer"
                      className="btn-secondary px-5 py-3 text-sm"
                    >
                      {t('landing.volunteerDashboardBtn')}
                      <Truck className="h-4 w-4 text-forest-600" />
                    </Link>
                  </>
                ) : (
                  <Link
                    to={ROLE_META[profile.role]?.dashboardPath || '/explore'}
                    className="btn-primary px-5 py-3 text-sm"
                  >
                    {t('landing.openDashboard', {
                      role: t(`roles.${profile.role}.shortLabel`),
                    })}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                )
              ) : (
                <Link to="/auth?mode=signup" className="btn-primary px-5 py-3 text-sm">
                  {t('landing.joinFoodBridge')}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}

              <Link to="/explore" className="btn-secondary px-5 py-3 text-sm">
                <MapPin className="h-4 w-4 text-forest-600" />
                {t('landing.exploreLiveMap')}
              </Link>
            </div>

            <div className="mt-7 grid max-w-2xl grid-cols-1 items-center gap-5 sm:grid-cols-2 sm:gap-6">
              <MonthlyCo2Gauge
                currentKg={co2Impact?.currentMonthCo2Kg ?? 0}
                goalKg={co2Impact?.monthlyGoalKg ?? MONTHLY_CO2_GOAL_KG}
                progressPct={co2Impact?.progressPct ?? 0}
                fillPct={co2Impact?.gaugeFillPct ?? 0}
                loading={loading}
                t={t}
              />
              <Co2AvoidedTrend
                trend={co2Impact?.trend || []}
                loading={loading}
                hasData={Boolean(co2Impact?.hasHistoricalData)}
                t={t}
              />
            </div>

            {!isLiveBackend && (
              <div className="mt-8 rounded-2xl border border-slate-200 bg-canvas p-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <Sparkles className="h-3.5 w-3.5 text-forest-600" />
                  {t('landing.tryDemoHeading')}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <button
                    type="button"
                    onClick={() => handleQuickDemo('demo-provider-1', 'provider')}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-semibold text-charcoal transition hover:border-forest-500 hover:bg-forest-50/60"
                  >
                    {t('roles.provider.shortLabel')}
                    <span className="block text-[10px] font-normal text-slate-500">
                      {t('landing.demoProviderSub')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickDemo('demo-ngo-1', 'ngo')}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-semibold text-charcoal transition hover:border-forest-500 hover:bg-forest-50/60"
                  >
                    {t('roles.ngo.label')}
                    <span className="block text-[10px] font-normal text-slate-500">
                      {t('landing.demoNgoSub')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickDemo('demo-volunteer-1', 'volunteer')}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-semibold text-charcoal transition hover:border-forest-500 hover:bg-forest-50/60"
                  >
                    {t('roles.volunteer.shortLabel')}
                    <span className="block text-[10px] font-normal text-slate-500">
                      {t('landing.demoVolunteerSub')}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleQuickDemo('demo-admin-1', 'admin')}
                    className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-xs font-semibold text-charcoal transition hover:border-forest-500 hover:bg-forest-50/60"
                  >
                    {t('roles.admin.shortLabel')}
                    <span className="block text-[10px] font-normal text-slate-500">
                      {t('landing.demoAdminSub')}
                    </span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Live Map + Snapshot */}
          <div className="lg:col-span-6">
            <div className="card overflow-hidden p-3">
              <div className="mb-3 flex items-center justify-between px-2 pt-1">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
                    {t('landing.liveNetworkLabel')}
                  </p>
                  <p className="text-sm font-bold text-charcoal">
                    {t('landing.activeBatchesNearby', { count: listings.length })}
                  </p>
                </div>
                <Link
                  to="/explore"
                  className="text-xs font-semibold text-forest-600 hover:underline"
                >
                  {t('landing.fullMapLink')}
                </Link>
              </div>
              <FoodBridgeMap
                mode="browse"
                listings={listings}
                heightClass="h-[340px]"
                enableCurrentLocation={true}
                enableSearch={false}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Impact Metrics Strip */}
      <section className="mx-auto mt-10 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('landing.mealsRescued')}
            </p>
            <p className="mt-1.5 text-3xl font-extrabold text-forest-600">
              {loading ? '—' : stats?.totalMealsRescued.toLocaleString()}
            </p>
            <p className="mt-1 text-xs text-slate-500">{t('landing.verifiedHandoffs')}</p>
          </div>
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('landing.activeBatches')}
            </p>
            <p className="mt-1.5 text-3xl font-extrabold text-charcoal">
              {loading ? '—' : stats?.activeListingsCount}
            </p>
            <p className="mt-1 text-xs text-slate-500">{t('landing.readyForPickup')}</p>
          </div>
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('landing.verifiedPartners')}
            </p>
            <p className="mt-1.5 text-3xl font-extrabold text-charcoal">
              {loading ? '—' : (stats?.verifiedNgos || 0) + (stats?.verifiedProviders || 0)}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {t('landing.partnersBreakdown', {
                providers: stats?.verifiedProviders || 0,
                ngos: stats?.verifiedNgos || 0,
              })}
            </p>
          </div>
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {t('landing.co2Prevented')}
            </p>
            <p className="mt-1.5 text-3xl font-extrabold text-forest-600">
              {loading ? '—' : `${stats?.co2PreventedKg.toLocaleString()} ${t('common.km') === 'km' ? 'kg' : 'किग्रा'}`}
            </p>
            <p className="mt-1 text-xs text-slate-500">{t('landing.divertedFromLandfill')}</p>
          </div>
        </div>
      </section>

      {/* Active Listings Preview */}
      <section className="mx-auto mt-14 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight text-charcoal">
              {t('landing.availableNearYou')}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {t('landing.availableNearYouSub')}
            </p>
          </div>
          <Link to="/explore" className="text-sm font-semibold text-forest-600 hover:underline">
            {t('landing.viewAllListings')}
          </Link>
        </div>

        <div className="mt-6 grid gap-6 md:grid-cols-3">
          {featuredListings.map((item) => {
            const urgency = getUrgencyMeta(item.expires_at, t);
            return (
              <div key={item.id} className="card flex flex-col overflow-hidden transition hover:shadow-elevated">
                <div className="relative">
                  <FoodImage src={item.image_url} alt={item.title} className="h-44 w-full object-cover" />
                  <span
                    className={`absolute left-3 top-3 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold shadow-sm ${urgency.badgeClass}`}
                  >
                    <Clock className="h-3 w-3" />
                    {urgency.timeLeftText}
                  </span>
                </div>
                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center justify-between text-xs font-semibold text-forest-600">
                    <span>{t(`categories.${item.category}`) !== `categories.${item.category}` ? t(`categories.${item.category}`) : item.category}</span>
                    <span>{t('common.servingsCount', { count: item.servings_estimate })}</span>
                  </div>
                  <h3 className="mt-1.5 line-clamp-2 text-base font-bold text-charcoal">
                    {item.title}
                  </h3>
                  <p className="mt-2 line-clamp-2 text-xs text-slate-500">{item.description}</p>

                  <div className="mt-auto pt-4">
                    <div className="flex items-center gap-1.5 text-xs text-slate-600">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{item.pickup_address}</span>
                    </div>
                    <Link
                      to="/explore"
                      className="btn-secondary mt-4 w-full justify-center py-2 text-xs"
                    >
                      {t('landing.inspectAndRequest')}
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* How It Works */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-slate-200 bg-white p-8 sm:p-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-forest-600">
              {t('landing.workflowLabel')}
            </p>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-charcoal">
              {t('landing.workflowHeading')}
            </h2>
          </div>

          <div className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {[
              {
                icon: UtensilsCrossed,
                step: '01',
                title: t('landing.step1Title'),
                desc: t('landing.step1Desc'),
              },
              {
                icon: Building2,
                step: '02',
                title: t('landing.step2Title'),
                desc: t('landing.step2Desc'),
              },
              {
                icon: CheckCircle2,
                step: '03',
                title: t('landing.step3Title'),
                desc: t('landing.step3Desc'),
              },
              {
                icon: Truck,
                step: '04',
                title: t('landing.step4Title'),
                desc: t('landing.step4Desc'),
              },
            ].map((item) => (
              <div key={item.step} className="rounded-2xl border border-slate-100 bg-canvas p-5">
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-forest-600 text-white">
                    <item.icon className="h-5 w-5" />
                  </div>
                  <span className="text-xs font-extrabold text-slate-300">{item.step}</span>
                </div>
                <h3 className="mt-4 text-sm font-bold text-charcoal">{item.title}</h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-6">
            <div className="flex items-center gap-2.5 text-xs font-medium text-slate-600">
              <ShieldCheck className="h-4 w-4 text-forest-600" />
              {t('landing.trustNote')}
            </div>
            <Link to="/auth?mode=signup" className="btn-primary text-xs">
              {t('landing.registerOrg')}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
