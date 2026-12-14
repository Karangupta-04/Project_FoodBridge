import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, ArrowRight, Sparkles, ShieldCheck } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import { JOURNEY_LEVELS } from '../../config/journey';
import { JourneyBadgeArtwork } from './JourneyBadgeArtwork';
import { JourneyBadgeCard } from './JourneyBadgeCard';

export function JourneyProgressPanel({ profile, role = 'provider', showAllBadges = false }) {
  const { t } = useLanguage();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    if (!profile?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(false);
    dataService
      .getMyJourneySummary(profile)
      .then((res) => {
        if (active) setSummary(res);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile]);

  if (loading) {
    return (
      <section className="card p-5 sm:p-6" aria-label={t('journey.title')}>
        <div className="h-24 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
      </section>
    );
  }

  if (error || !summary) {
    return (
      <section className="card p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-forest-600 dark:text-forest-400">
              {t('journey.title')}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {t('journey.unavailableNotice')}
            </p>
          </div>
          <Link to="/leaderboard" className="btn-secondary text-xs">
            {t('journey.viewLeaderboard')}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>
    );
  }

  const isVolunteer = role === 'volunteer';
  const isNgo = role === 'ngo';
  const progress = isVolunteer
    ? summary.volunteerProgress
    : isNgo
      ? summary.ngoProgress || summary.providerProgress
      : summary.providerProgress;
  const contributionTotal = isNgo
    ? summary.ngoVerifiedDeliveries || 0
    : progress.contributionTotal;
  const rank = isVolunteer ? summary.volunteerRank : summary.providerRank;
  const totalRanked = isVolunteer ? summary.volunteerTotal : summary.providerTotal;
  const unitLabel = isVolunteer
    ? t('journey.deliveriesUnit')
    : isNgo
      ? t('journey.rescuesUnit')
      : t('common.servings');

  const currentLevel = progress.currentLevel;
  const nextLevel = progress.nextLevel;
  const displayLevelKey = currentLevel?.key || 'seedling';
  const currentTitle = currentLevel
    ? t(currentLevel.roleTitleKey?.[role] || `journey.levels.${currentLevel.key}.name`)
    : t('journey.gettingStarted');

  const hasFirstContribution = contributionTotal >= 1 && contributionTotal <= (isVolunteer || isNgo ? 4 : 150);

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="journey-panel-heading">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <JourneyBadgeArtwork
            level={displayLevelKey}
            size="lg"
            earned={Boolean(currentLevel)}
            ariaLabel={currentTitle}
          />
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-forest-600 dark:text-forest-400">
              {t('journey.title')}
            </p>
            <h2
              id="journey-panel-heading"
              className="mt-0.5 text-lg font-extrabold text-charcoal dark:text-slate-100"
            >
              {currentTitle}
            </h2>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-bold text-charcoal dark:text-white">
                {contributionTotal.toLocaleString()} {unitLabel}
              </span>
              <span>&middot;</span>
              <span>{t('journey.tenureDays', { days: summary.tenureDays })}</span>
              {!isNgo && rank && (
                <>
                  <span>&middot;</span>
                  <span className="rounded-full bg-forest-50 px-2 py-0.5 text-[11px] font-bold text-forest-700 dark:bg-forest-900/40 dark:text-forest-300">
                    {t('journey.youAreRank', { rank, total: totalRanked })}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link to="/profile#my-badges" className="btn-secondary text-xs">
            <Award className="h-3.5 w-3.5" aria-hidden="true" />
            {t('journey.viewMyBadges')}
          </Link>
          <Link to="/leaderboard" className="btn-secondary text-xs">
            {t('journey.viewLeaderboard')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>

      {/* First Verified Contribution Welcome Moment */}
      {hasFirstContribution && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-forest-200 bg-forest-50/70 px-3.5 py-2.5 text-xs text-forest-800 dark:border-forest-800 dark:bg-forest-950/40 dark:text-forest-200">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-forest-600 dark:text-forest-400" />
          <div>
            <span className="font-bold">{t('journey.firstWelcomeTitle')}</span>{' '}
            <span>{t('journey.firstWelcomeBody')}</span>
          </div>
        </div>
      )}

      {/* Progress toward next level (Providers, Riding Saviors & NGOs) */}
      {nextLevel && (
        <div className="mt-5 rounded-2xl border border-slate-200/80 bg-canvas p-4 dark:border-slate-800 dark:bg-[#111C17]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-charcoal dark:text-slate-200">
              {t('journey.nextBadgeLabel', {
                badge: t(nextLevel.roleTitleKey?.[role] || `journey.levels.${nextLevel.key}.name`),
              })}
            </span>
            <span className="font-semibold text-slate-500 dark:text-slate-400">
              {progress.remainingContribution > 0
                ? t('journey.remainingContribution', {
                  count: progress.remainingContribution.toLocaleString(),
                  unit: unitLabel,
                })
                : t('journey.contributionMet')}
              {' · '}
              {progress.remainingTenureDays > 0
                ? t('journey.remainingTenure', { days: progress.remainingTenureDays })
                : t('journey.tenureMet')}
            </span>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1 flex justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <span>{t('journey.contributionProgress')}</span>
                <span>{progress.contributionPct}%</span>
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
                <span>{progress.tenurePct}%</span>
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
        </div>
      )}

      {/* Milestone Badges */}
      {summary.milestones?.length > 0 && (
        <div className="mt-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {t('journey.milestonesHeading')}
          </p>
          <div className="flex flex-wrap gap-2">
            {summary.milestones.map((m) => (
              <span
                key={m.key}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${m.earned
                    ? 'border-forest-200 bg-forest-50 text-forest-800 dark:border-forest-800 dark:bg-forest-950/50 dark:text-forest-300'
                    : 'border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500'
                  }`}
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                {t(`journey.milestones.${m.key}`)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Full 5-Badge Collection (optional) */}
      {showAllBadges && (
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {JOURNEY_LEVELS.map((lvl) => {
            const earned = Boolean(progress.levels.find((l) => l.key === lvl.key)?.earned);
            return (
              <JourneyBadgeCard
                key={lvl.key}
                levelMeta={lvl}
                role={role}
                earned={earned}
                size="sm"
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
