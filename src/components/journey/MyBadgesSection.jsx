import { useEffect, useState } from 'react';
import { Award, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import { JOURNEY_LEVELS, evaluateMilestoneBadges } from '../../config/journey';
import { getProfileCapabilities } from '../../utils/formatters';
import { JourneyBadgeArtwork } from './JourneyBadgeArtwork';
import { JourneyBadgeCard } from './JourneyBadgeCard';

export function MyBadgesSection({ profile }) {
  const { t } = useLanguage();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeRole, setActiveRole] = useState(profile?.role || 'provider');

  const capabilities = getProfileCapabilities(profile);
  const roleTabs =
    profile?.role === 'ngo'
      ? ['ngo']
      : capabilities.length > 1
      ? capabilities
      : [profile?.role || 'provider'];

  useEffect(() => {
    if (profile?.role && !roleTabs.includes(activeRole)) {
      setActiveRole(profile.role);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.role, capabilities.join(',')]);

  useEffect(() => {
    let active = true;
    if (!profile?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    dataService
      .getMyJourneySummary(profile)
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch(() => {
        if (active) setSummary(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile]);

  if (!profile || profile.role === 'admin') return null;

  const isVolunteer = activeRole === 'volunteer';
  const isNgo = activeRole === 'ngo';
  const progress = summary
    ? isVolunteer
      ? summary.volunteerProgress
      : isNgo
      ? summary.ngoProgress
      : summary.providerProgress
    : null;

  const unitLabel = isVolunteer
    ? t('journey.deliveriesUnit')
    : isNgo
    ? t('journey.rescuesUnit')
    : t('common.servings');

  const currentLevel = progress?.currentLevel || null;
  const nextLevel = progress?.nextLevel || null;
  const currentTitle = currentLevel
    ? t(currentLevel.roleTitleKey?.[activeRole] || `journey.levels.${currentLevel.key}.name`)
    : t('journey.gettingStarted');

  const milestones = summary
    ? evaluateMilestoneBadges({
        role: activeRole,
        contributionTotal:
          activeRole === 'volunteer'
            ? Number(summary.volunteerDeliveriesAllTime) || 0
            : Number(summary.providerServingsAllTime) || 0,
        ngoVerifiedDeliveries: Number(summary.ngoVerifiedDeliveries) || 0,
        tenureDays: Number(summary.tenureDays) || 0,
        isVerifiedAccount: profile.verification_status === 'verified',
      })
    : [];

  return (
    <section
      id="my-badges"
      className="card p-5 sm:p-6"
      aria-labelledby="my-badges-heading"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
            <h2
              id="my-badges-heading"
              className="text-lg font-extrabold text-charcoal dark:text-slate-100"
            >
              {t('journey.myBadgesTitle')}
            </h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('journey.myBadgesSubtitle')}
          </p>
        </div>

        {roleTabs.length > 1 && (
          <div
            role="tablist"
            aria-label={t('journey.badgeRoleSwitchLabel')}
            className="inline-flex rounded-xl border border-slate-200 bg-canvas p-1 dark:border-slate-700 dark:bg-[#111C17]"
          >
            {roleTabs.map((r) => (
              <button
                key={r}
                type="button"
                role="tab"
                aria-selected={activeRole === r}
                onClick={() => setActiveRole(r)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  activeRole === r
                    ? 'bg-forest-600 text-white shadow-sm'
                    : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
                }`}
              >
                {t(`roles.${r}.label`)}
              </button>
            ))}
          </div>
        )}
      </div>

      {loading ? (
        <div className="mt-5 h-32 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
      ) : !summary || !progress ? (
        <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
          {t('journey.unavailableNotice')}
        </p>
      ) : (
        <div className="mt-5 space-y-6">
          {/* Current Level + Next Achievement Progress */}
          <div className="rounded-2xl border border-slate-200/80 bg-canvas p-4 dark:border-slate-800 dark:bg-[#111C17]">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <JourneyBadgeArtwork
                  level={currentLevel?.key || 'seedling'}
                  size="lg"
                  earned={Boolean(currentLevel)}
                  ariaLabel={currentTitle}
                />
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600 dark:text-forest-400">
                    {t('journey.currentAchievementLabel')}
                  </p>
                  <p className="text-base font-extrabold text-charcoal dark:text-slate-100">
                    {currentTitle}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                    {progress.contributionTotal.toLocaleString()} {unitLabel} &middot;{' '}
                    {t('journey.tenureDays', { days: summary.tenureDays })}
                  </p>
                </div>
              </div>

              {nextLevel && (
                <span className="rounded-full border border-forest-200 bg-forest-50 px-3 py-1 text-[11px] font-bold text-forest-700 dark:border-forest-800 dark:bg-forest-950/50 dark:text-forest-300">
                  {t('journey.nextBadgeLabel', {
                    badge: t(nextLevel.roleTitleKey?.[activeRole] || `journey.levels.${nextLevel.key}.name`),
                  })}
                </span>
              )}
            </div>

            {nextLevel && (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <span>{t('journey.contributionProgress')}</span>
                    <span>
                      {progress.remainingContribution > 0
                        ? t('journey.remainingContribution', {
                            count: progress.remainingContribution.toLocaleString(),
                            unit: unitLabel,
                          })
                        : t('journey.contributionMet')}{' '}
                      ({progress.contributionPct}%)
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                    role="progressbar"
                    aria-valuenow={progress.contributionPct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-forest-600 motion-safe:transition-all motion-safe:duration-500 dark:bg-forest-400"
                      style={{ width: `${progress.contributionPct}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    <span>{t('journey.tenureProgress')}</span>
                    <span>
                      {progress.remainingTenureDays > 0
                        ? t('journey.remainingTenure', { days: progress.remainingTenureDays })
                        : t('journey.tenureMet')}{' '}
                      ({progress.tenurePct}%)
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                    role="progressbar"
                    aria-valuenow={progress.tenurePct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-amber-500 motion-safe:transition-all motion-safe:duration-500 dark:bg-amber-400"
                      style={{ width: `${progress.tenurePct}%` }}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Five Main Progression Badges */}
          <div>
            <h3 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {t('journey.mainLevelsHeading')}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {JOURNEY_LEVELS.map((lvl) => {
                const levelState = progress.levels.find((l) => l.key === lvl.key);
                const earned = Boolean(levelState?.earned);
                const earnedDate = summary.earnedDates?.[activeRole]?.[lvl.key] || null;
                return (
                  <JourneyBadgeCard
                    key={lvl.key}
                    levelMeta={lvl}
                    role={activeRole}
                    earned={earned}
                    earnedDate={earnedDate}
                    size="md"
                  />
                );
              })}
            </div>
          </div>

          {/* Separate Additional Milestone Badges */}
          {milestones.length > 0 && (
            <div>
              <h3 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                {t('journey.milestonesHeading')}
              </h3>
              <div className="grid gap-2.5 sm:grid-cols-2">
                {milestones.map((m) => (
                  <div
                    key={m.key}
                    className={`flex items-start gap-2.5 rounded-xl border p-3 ${
                      m.earned
                        ? 'border-forest-200 bg-forest-50/50 dark:border-forest-800 dark:bg-[#13221C]'
                        : 'border-slate-200/80 bg-slate-50/70 opacity-80 dark:border-slate-800 dark:bg-[#101915]'
                    }`}
                  >
                    {m.earned ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0 text-forest-600 dark:text-forest-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <Lock
                        className="mt-0.5 h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-charcoal dark:text-slate-100">
                          {t(`journey.milestones.${m.key}`)}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-bold ${
                            m.earned
                              ? 'text-forest-700 dark:text-forest-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                          {m.earned ? t('journey.earned') : t('journey.locked')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {t(`journey.milestoneHints.${m.key}`)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
