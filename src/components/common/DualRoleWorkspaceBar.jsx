import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Truck,
  UtensilsCrossed,
  Package,
  Navigation,
  History,
  Settings,
  ArrowRightLeft,
  Sparkles,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  ROLE_META,
  isDualRoleUser,
  getSecondaryCapabilityTarget,
} from '../../utils/formatters';

export function DualRoleWorkspaceBar({ activeMode = 'provider' }) {
  const { profile, activateCapability, refreshProfile } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const [activating, setActivating] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const [error, setError] = useState('');

  if (!profile || !['provider', 'volunteer'].includes(profile.role)) {
    return null;
  }

  const dualRole = isDualRoleUser(profile);
  const secondaryTarget = getSecondaryCapabilityTarget(profile);
  const isRejected = profile.verification_status === 'rejected';

  const handleActivate = async () => {
    if (!secondaryTarget || activating) return;
    setError('');
    setActivating(true);
    try {
      await activateCapability(secondaryTarget);
      navigate(
        secondaryTarget === 'volunteer'
          ? '/dashboard/volunteer'
          : '/dashboard/provider'
      );
    } catch (err) {
      setError(err.message || t('dualRole.activationError'));
    } finally {
      setActivating(false);
    }
  };

  if (!dualRole && secondaryTarget) {
    const isProviderBecomingVolunteer = secondaryTarget === 'volunteer';
    return (
      <div className="card mb-6 border-forest-200/80 bg-gradient-to-r from-forest-50/80 via-white to-canvas p-4 sm:p-5 dark:border-forest-900/60 dark:from-[#13241D] dark:via-[#15201B] dark:to-[#101A16]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-forest-600 text-white shadow-sm">
              {isProviderBecomingVolunteer ? (
                <Truck className="h-5 w-5" />
              ) : (
                <UtensilsCrossed className="h-5 w-5" />
              )}
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-forest-700 dark:text-forest-400">
                <Sparkles className="h-3.5 w-3.5" />
                {t('dualRole.communityOption')}
              </div>
              <h2 className="mt-0.5 text-sm font-extrabold text-charcoal sm:text-base">
                {isProviderBecomingVolunteer
                  ? t('dualRole.providerToVolunteerTitle')
                  : t('dualRole.volunteerToProviderTitle')}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                {isProviderBecomingVolunteer
                  ? t('dualRole.providerToVolunteerDesc')
                  : t('dualRole.volunteerToProviderDesc')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-[#101A16]">
              <button
                type="button"
                disabled={activating || isRejected}
                onClick={() =>
                  activeMode === 'provider'
                    ? navigate('/dashboard/provider')
                    : handleActivate()
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeMode === 'provider'
                    ? 'bg-forest-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
                }`}
              >
                <UtensilsCrossed className="h-3.5 w-3.5" />
                {t('dualRole.providerMode')}
              </button>
              <button
                type="button"
                disabled={activating || isRejected}
                onClick={() =>
                  activeMode === 'volunteer'
                    ? navigate('/dashboard/volunteer')
                    : handleActivate()
                }
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  activeMode === 'volunteer'
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
                }`}
              >
                <Truck className="h-3.5 w-3.5" />
                {t('dualRole.volunteerMode')}
              </button>
            </div>

            <button
              type="button"
              disabled={activating || isRejected}
              onClick={handleActivate}
              className="btn-primary shrink-0 text-xs sm:text-sm"
            >
              {isProviderBecomingVolunteer ? (
                <Truck className="h-4 w-4" />
              ) : (
                <UtensilsCrossed className="h-4 w-4" />
              )}
              {activating
                ? t('dualRole.activating')
                : isProviderBecomingVolunteer
                ? t('dualRole.becomeVolunteerCta')
                : t('dualRole.shareSurplusCta')}
            </button>
          </div>
        </div>

        {profile.capabilitySchemaMissing && !error && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {t('dualRole.schemaPendingPrefix')}{' '}
                <code>public.user_capabilities</code>{' '}
                {t('dualRole.schemaPendingMiddle')}{' '}
                <code>supabase/migrations/20261211_dual_role_capabilities.sql</code>{' '}
                {t('dualRole.schemaPendingSuffix')}
              </span>
            </div>
            <button
              type="button"
              disabled={rechecking}
              onClick={async () => {
                setRechecking(true);
                try {
                  await refreshProfile();
                } finally {
                  setRechecking(false);
                }
              }}
              className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50 dark:border-amber-700 dark:bg-[#15201B] dark:text-amber-200"
            >
              {rechecking ? t('dualRole.checking') : t('dualRole.recheckStatus')}
            </button>
          </div>
        )}

        {error && (
          <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>
    );
  }

  const navItems = [
    {
      label: t('dualRole.myProviderDashboard'),
      to: '/dashboard/provider',
      icon: UtensilsCrossed,
      active:
        location.pathname === '/dashboard/provider' &&
        location.hash !== '#my-listings',
    },
    {
      label: t('dualRole.myVolunteerDashboard'),
      to: '/dashboard/volunteer',
      icon: Truck,
      active:
        location.pathname === '/dashboard/volunteer' &&
        !['#available-deliveries', '#delivery-history'].includes(location.hash),
    },
    {
      label: t('dualRole.myFoodListings'),
      to: '/dashboard/provider#my-listings',
      icon: Package,
      active:
        location.pathname === '/dashboard/provider' &&
        location.hash === '#my-listings',
    },
    {
      label: t('dualRole.availableDeliveries'),
      to: '/dashboard/volunteer#available-deliveries',
      icon: Navigation,
      active:
        location.pathname === '/dashboard/volunteer' &&
        location.hash === '#available-deliveries',
    },
    {
      label: t('dualRole.myDeliveryHistory'),
      to: '/dashboard/volunteer#delivery-history',
      icon: History,
      active:
        location.pathname === '/dashboard/volunteer' &&
        location.hash === '#delivery-history',
    },
    {
      label: t('dualRole.profileAndSettings'),
      to: '/profile',
      icon: Settings,
      active: location.pathname === '/profile',
    },
  ];

  const primaryRoleLabel =
    t(`roles.${profile.role}.label`) !== `roles.${profile.role}.label`
      ? t(`roles.${profile.role}.label`)
      : ROLE_META[profile.role]?.label;

  return (
    <div className="card mb-6 p-4 sm:p-5">
      <div className="flex flex-col gap-3 border-b border-slate-100 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
              activeMode === 'volunteer'
                ? 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200'
                : activeMode === 'provider'
                ? 'border-forest-200 bg-forest-50 text-forest-700 dark:border-forest-800 dark:bg-forest-950/50 dark:text-forest-200'
                : 'border-slate-200 bg-canvas text-charcoal'
            }`}
          >
            <ArrowRightLeft className="h-3 w-3" />
            {activeMode === 'volunteer'
              ? t('dualRole.activeModeVolunteer')
              : activeMode === 'provider'
              ? t('dualRole.activeModeProvider')
              : t('dualRole.dualRoleAccount')}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-canvas px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
            <CheckCircle2 className="h-3 w-3 text-forest-600" />
            {t('dualRole.primaryPrefix', { role: primaryRoleLabel })}
          </span>
          <span className="text-[11px] font-medium text-slate-500">
            {t('dualRole.enabledOnOneAccount')}
          </span>
        </div>

        <div className="inline-flex rounded-xl border border-slate-200 bg-canvas p-1 dark:border-slate-700 dark:bg-[#101A16]">
          <Link
            to="/dashboard/provider"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeMode === 'provider'
                ? 'bg-forest-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
            }`}
          >
            <UtensilsCrossed className="h-3.5 w-3.5" />
            {t('dualRole.providerMode')}
          </Link>
          <Link
            to="/dashboard/volunteer"
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeMode === 'volunteer'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
            }`}
          >
            <Truck className="h-3.5 w-3.5" />
            {t('dualRole.volunteerMode')}
          </Link>
        </div>
      </div>

      <nav
        aria-label="Dual-role dashboard navigation"
        className="mt-3 flex flex-wrap gap-2"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.to}
              to={item.to}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                item.active
                  ? 'border-forest-600 bg-forest-50 text-forest-700 dark:border-forest-500 dark:bg-forest-950/40 dark:text-forest-200'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-forest-300 hover:text-charcoal dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
