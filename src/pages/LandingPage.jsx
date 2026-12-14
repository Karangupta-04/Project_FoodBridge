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
  PackageCheck,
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

  const impactCards = [
    {
      key: 'meals',
      label: t('landing.mealsRescued'),
      value: loading ? '—' : stats?.totalMealsRescued.toLocaleString(),
      sub: t('landing.verifiedHandoffs'),
      icon: UtensilsCrossed,
      iconBg: 'bg-brand-mint/15 text-brand-mint',
      accentBar: 'bg-brand-mint',
    },
    {
      key: 'batches',
      label: t('landing.activeBatches'),
      value: loading ? '—' : stats?.activeListingsCount,
      sub: t('landing.readyForPickup'),
      icon: PackageCheck,
      iconBg: 'bg-brand-amber/15 text-[#B87314]',
      accentBar: 'bg-brand-amber',
    },
    {
      key: 'partners',
      label: t('landing.verifiedPartners'),
      value: loading ? '—' : (stats?.verifiedNgos || 0) + (stats?.verifiedProviders || 0),
      sub: t('landing.partnersBreakdown', {
        providers: stats?.verifiedProviders || 0,
        ngos: stats?.verifiedNgos || 0,
      }),
      icon: Building2,
      iconBg: 'bg-brand-forest/10 text-brand-forest dark:bg-brand-mint/15 dark:text-brand-mint',
      accentBar: 'bg-brand-forest',
    },
    {
      key: 'co2',
      label: t('landing.co2Prevented'),
      value: loading
        ? '—'
        : `${stats?.co2PreventedKg.toLocaleString()} ${t('common.km') === 'km' ? 'kg' : 'किग्रा'}`,
      sub: t('landing.divertedFromLandfill'),
      icon: Leaf,
      iconBg: 'bg-brand-mint/15 text-brand-mint',
      accentBar: 'bg-brand-mint',
    },
  ];

  return (
    <div className="bg-canvas pb-16 dark:bg-[#0B1411]">
      {/* Compact Botanical Pine Hero with Centered Copy + 3-Column Horizontal Cards */}
      <section className="relative overflow-hidden bg-gradient-to-b from-[#1F4437] via-[#254D3F] to-[#173429] pb-10 pt-8 sm:pb-12 sm:pt-10">
        {/* Subtle Fernwood-style dot-matrix texture */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-35"
          style={{
            backgroundImage: 'radial-gradient(rgba(234, 229, 219, 0.24) 1px, transparent 1px)',
            backgroundSize: '20px 20px',
          }}
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#F3F0EA]/25 to-transparent dark:from-[#0B1411]/60"
        />

        <div className="relative z-10 mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          {/* Centered Hero Header */}
          <div className="fb-fade-up mx-auto max-w-3xl text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#88AE9D]/40 bg-[#173429]/80 px-3.5 py-1 text-[11px] font-semibold text-[#EAE5DB]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#88AE9D]" />
              {t('landing.badge')}
            </div>

            <h1 className="mt-4 text-3xl font-extrabold leading-[1.12] tracking-tight text-[#EAE5DB] sm:text-5xl">
              {t('landing.heroTitleStart')}
              <br />
              <span className="text-[#B5CBC0]">{t('landing.heroTitleHighlight')}</span>
              <br />
              {t('landing.heroTitleEnd')}
            </h1>

            <p className="mx-auto mt-3.5 max-w-2xl text-sm leading-relaxed text-[#EAE5DB]/85 sm:text-base">
              {t('landing.heroSubtitle')}
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {profile ? (
                isDualRoleUser(profile) ? (
                  <>
                    <Link
                      to="/dashboard/provider"
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#080A09] px-6 py-2.5 text-sm font-semibold text-[#F0EBDD] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:bg-black"
                    >
                      {t('landing.providerDashboardBtn')}
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                    <Link
                      to="/dashboard/volunteer"
                      className="inline-flex items-center justify-center gap-2 rounded-full bg-[#426D59] px-6 py-2.5 text-sm font-semibold text-[#F0EBDD] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#4c7c66]"
                    >
                      {t('landing.volunteerDashboardBtn')}
                      <Truck className="h-4 w-4" />
                    </Link>
                  </>
                ) : (
                  <Link
                    to={ROLE_META[profile.role]?.dashboardPath || '/explore'}
                    className="inline-flex items-center justify-center gap-2 rounded-full bg-[#080A09] px-6 py-2.5 text-sm font-semibold text-[#F0EBDD] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:bg-black"
                  >
                    {t('landing.openDashboard', {
                      role: t(`roles.${profile.role}.shortLabel`),
                    })}
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                )
              ) : (
                <Link
                  to="/auth?mode=signup"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#080A09] px-6 py-2.5 text-sm font-semibold text-[#F0EBDD] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:bg-black"
                >
                  {t('landing.joinFoodBridge')}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              )}

              <Link
                to="/explore"
                className="inline-flex items-center justify-center gap-2 rounded-full bg-[#426D59]/85 px-6 py-2.5 text-sm font-semibold text-[#F0EBDD] shadow-sm transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#426D59]"
              >
                <MapPin className="h-4 w-4" />
                {t('landing.exploreLiveMap')}
              </Link>
            </div>
          </div>

          {/* Three Compact Cards in One Horizontal Row on Desktop */}
          <div
            className="fb-fade-up mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:items-stretch"
            style={{ animationDelay: '90ms' }}
          >
            {/* LEFT CARD: Live Surplus Map */}
            <div className="flex h-full flex-col justify-between rounded-2xl border border-[#E8E3D5] bg-[#F0EBDD] p-3.5 shadow-[0_10px_28px_rgba(8,10,9,0.16)]">
              <div className="mb-2 flex items-center justify-between gap-2 px-1">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#426D59]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#173D30]" />
                    {t('landing.liveNetworkLabel')}
                  </div>
                  <p className="truncate text-xs font-extrabold text-[#102E25]">
                    {t('landing.activeBatchesNearby', { count: listings.length })}
                  </p>
                </div>
                <Link
                  to="/explore"
                  className="shrink-0 rounded-full bg-[#E8E3D5] px-2.5 py-1 text-[11px] font-bold text-[#102E25] transition hover:bg-[#ded7c5]"
                >
                  {t('landing.fullMapLink')}
                </Link>
              </div>
              <FoodBridgeMap
                mode="browse"
                listings={listings}
                heightClass="h-[135px]"
                enableCurrentLocation={true}
                enableSearch={false}
                showStyleToggle={false}
                tileOpacity={0.95}
              />
            </div>

            {/* CENTRE CARD: CO2 Impact Gauge */}
            <div className="h-full lg:scale-[1.02]">
              <MonthlyCo2Gauge
                currentKg={co2Impact?.currentMonthCo2Kg ?? 0}
                goalKg={co2Impact?.monthlyGoalKg ?? MONTHLY_CO2_GOAL_KG}
                progressPct={co2Impact?.progressPct ?? 0}
                fillPct={co2Impact?.gaugeFillPct ?? 0}
                loading={loading}
                t={t}
              />
            </div>

            {/* RIGHT CARD: CO2 Trend Graph */}
            <div className="h-full md:col-span-2 lg:col-span-1">
              <Co2AvoidedTrend
                trend={co2Impact?.trend || []}
                loading={loading}
                hasData={Boolean(co2Impact?.hasHistoricalData)}
                t={t}
              />
            </div>
          </div>

          {!isLiveBackend && (
            <div className="mt-5 rounded-2xl border border-[#426D59]/50 bg-[#102E25]/85 p-3.5 backdrop-blur-sm">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#E8E3D5]">
                <Sparkles className="h-3.5 w-3.5 text-[#E8A23A]" />
                {t('landing.tryDemoHeading')}
              </div>
              <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => handleQuickDemo('demo-provider-1', 'provider')}
                  className="rounded-xl border border-[#426D59]/50 bg-[#173D30]/80 px-3 py-2 text-left text-xs font-semibold text-[#F0EBDD] transition hover:border-[#F0EBDD]/50 hover:bg-[#173D30]"
                >
                  {t('roles.provider.shortLabel')}
                  <span className="block text-[10px] font-normal text-[#E8E3D5]/75">
                    {t('landing.demoProviderSub')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('demo-ngo-1', 'ngo')}
                  className="rounded-xl border border-[#426D59]/50 bg-[#173D30]/80 px-3 py-2 text-left text-xs font-semibold text-[#F0EBDD] transition hover:border-[#F0EBDD]/50 hover:bg-[#173D30]"
                >
                  {t('roles.ngo.label')}
                  <span className="block text-[10px] font-normal text-[#E8E3D5]/75">
                    {t('landing.demoNgoSub')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('demo-volunteer-1', 'volunteer')}
                  className="rounded-xl border border-[#426D59]/50 bg-[#173D30]/80 px-3 py-2 text-left text-xs font-semibold text-[#F0EBDD] transition hover:border-[#F0EBDD]/50 hover:bg-[#173D30]"
                >
                  {t('roles.volunteer.shortLabel')}
                  <span className="block text-[10px] font-normal text-[#E8E3D5]/75">
                    {t('landing.demoVolunteerSub')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickDemo('demo-admin-1', 'admin')}
                  className="rounded-xl border border-[#426D59]/50 bg-[#173D30]/80 px-3 py-2 text-left text-xs font-semibold text-[#F0EBDD] transition hover:border-[#F0EBDD]/50 hover:bg-[#173D30]"
                >
                  {t('roles.admin.shortLabel')}
                  <span className="block text-[10px] font-normal text-[#E8E3D5]/75">
                    {t('landing.demoAdminSub')}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Four Impact Cards */}
      <section className="mx-auto mt-10 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {impactCards.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.key}
                className="group relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_2px_14px_rgba(7,59,42,0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_28px_rgba(7,59,42,0.09)]"
              >
                <div className={`absolute inset-x-0 top-0 h-1 ${item.accentBar}`} />
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-brand-forest/75 dark:text-slate-300">
                      {item.label}
                    </p>
                    <p className="mt-2 text-3xl font-extrabold tracking-tight text-brand-forest dark:text-slate-100">
                      {item.value}
                    </p>
                  </div>
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${item.iconBg}`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                </div>
                <p className="mt-2 text-xs text-slate-500">{item.sub}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Available Surplus Near You */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-brand-mint">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-amber" />
              {t('landing.liveNetworkLabel')}
            </span>
            <h2 className="mt-1 text-2xl font-extrabold tracking-tight text-brand-forest dark:text-slate-100 sm:text-3xl">
              {t('landing.availableNearYou')}
            </h2>
            <p className="mt-1 text-sm text-slate-600">{t('landing.availableNearYouSub')}</p>
          </div>
          <Link
            to="/explore"
            className="inline-flex items-center gap-1 self-start rounded-full border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-brand-forest shadow-sm transition hover:border-brand-mint hover:bg-[#F2FAF6] sm:self-auto dark:border-[#426D59] dark:bg-[#15201B] dark:text-[#7BC3A4] dark:hover:border-[#7BC3A4] dark:hover:bg-[#1D2D26]"
          >
            {t('landing.viewAllListings')}
          </Link>
        </div>

        <div className="mt-7 grid gap-6 md:grid-cols-3">
          {featuredListings.map((item) => {
            const urgency = getUrgencyMeta(item.expires_at, t);
            const categoryLabel =
              t(`categories.${item.category}`) !== `categories.${item.category}`
                ? t(`categories.${item.category}`)
                : item.category;
            const isUrgentOrCritical =
              urgency.level === 'critical' || urgency.level === 'urgent';

            return (
              <div
                key={item.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_2px_14px_rgba(7,59,42,0.05)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_30px_rgba(7,59,42,0.1)]"
              >
                <div className="relative overflow-hidden">
                  <FoodImage
                    src={item.image_url}
                    alt={item.title}
                    className="h-48 w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                  <span
                    className={`absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-bold shadow-sm ${
                      isUrgentOrCritical
                        ? 'border-brand-amber/40 bg-[#FFF8EB] text-[#9A5B09]'
                        : 'border-brand-mint/30 bg-white/95 text-brand-forest'
                    }`}
                  >
                    <Clock
                      className={`h-3 w-3 ${
                        isUrgentOrCritical ? 'text-brand-amber' : 'text-brand-mint'
                      }`}
                    />
                    {urgency.timeLeftText}
                  </span>
                </div>

                <div className="flex flex-1 flex-col p-5">
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <span className="rounded-full bg-[#F2FAF6] px-2.5 py-0.5 text-brand-mint">
                      {categoryLabel}
                    </span>
                    <span className="text-brand-forest dark:text-slate-200">
                      {t('common.servingsCount', { count: item.servings_estimate })}
                    </span>
                  </div>

                  <h3 className="mt-2.5 line-clamp-2 text-base font-bold text-brand-forest dark:text-slate-100">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">
                    {item.description}
                  </p>

                  <div className="mt-auto pt-4">
                    <div className="flex items-center gap-1.5 text-xs text-slate-600">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-brand-mint" />
                      <span className="truncate">{item.pickup_address}</span>
                    </div>
                    <Link
                      to="/explore"
                      className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-forest px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition-all duration-150 hover:bg-forest-800 focus:outline-none focus:ring-2 focus:ring-brand-mint focus:ring-offset-2"
                    >
                      {t('landing.inspectAndRequest')}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* End-to-End Rescue Workflow */}
      <section className="mx-auto mt-16 max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="rounded-3xl border border-slate-200/80 bg-white p-7 shadow-[0_4px_24px_rgba(7,59,42,0.05)] sm:p-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-wider text-brand-mint">
              {t('landing.workflowLabel')}
            </p>
            <h2 className="mt-2 text-2xl font-extrabold tracking-tight text-brand-forest dark:text-slate-100 sm:text-3xl">
              {t('landing.workflowHeading')}
            </h2>
          </div>

          <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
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
              <div
                key={item.step}
                className="rounded-2xl border border-brand-mint/20 bg-[#F4FBF7] p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand-mint/40 hover:shadow-sm dark:border-slate-800 dark:bg-[#16221D]"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-forest text-white shadow-sm">
                    <item.icon className="h-5 w-5" />
                  </div>
                  <span className="text-xs font-extrabold text-brand-amber">{item.step}</span>
                </div>
                <h3 className="mt-4 text-sm font-bold text-brand-forest dark:text-slate-100">
                  {item.title}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.desc}</p>
              </div>
            ))}
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-6">
            <div className="flex items-center gap-2.5 text-xs font-medium text-slate-600">
              <ShieldCheck className="h-4 w-4 text-brand-mint" />
              {t('landing.trustNote')}
            </div>
            <Link
              to="/auth?mode=signup"
              className="inline-flex items-center justify-center gap-2 rounded-full bg-brand-forest px-5 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-forest-800"
            >
              {t('landing.registerOrg')}
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}
