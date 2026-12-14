import { Sparkles, Target, FileBarChart2, CalendarHeart } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  COLLECTIVE_MILESTONES,
  COMMUNITY_GOALS,
  SEASONAL_CAMPAIGNS,
} from '../../config/journey';

export function CommunityImpactSection({ impact }) {
  const { t } = useLanguage();
  if (!impact) return null;

  const reachedMilestones = COLLECTIVE_MILESTONES.filter(
    (m) => (Number(impact[m.metric]) || 0) >= m.threshold
  );

  return (
    <div className="space-y-6">
      {/* Collective Milestone Celebrations (modest, non-intrusive) */}
      {reachedMilestones.length > 0 && (
        <div
          className="rounded-2xl border border-forest-200 bg-forest-50/70 p-4 dark:border-forest-800 dark:bg-forest-950/30"
          role="status"
          aria-live="polite"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Sparkles className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
            <span className="text-xs font-extrabold uppercase tracking-wider text-forest-700 dark:text-forest-300">
              {t('journey.collectiveMilestoneTitle')}
            </span>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {reachedMilestones.map((m) => (
              <span
                key={m.key}
                className="inline-flex items-center rounded-full border border-forest-300 bg-white px-3 py-1 text-xs font-bold text-forest-800 shadow-sm dark:border-forest-700 dark:bg-[#13221C] dark:text-forest-200"
              >
                {t(`journey.collective.${m.key}`)}
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Community Impact Goals & Monthly Transparency Report */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Target className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
              {t('journey.communityGoalsTitle')}
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('journey.communityGoalsSubtitle')}
          </p>
          <div className="mt-4 space-y-4">
            {COMMUNITY_GOALS.map((goal) => {
              const current = Number(impact[goal.metric]) || 0;
              const pct = Math.min(100, Math.round((current / Math.max(1, goal.target)) * 100));
              return (
                <div key={goal.key}>
                  <div className="mb-1 flex items-center justify-between text-xs">
                    <span className="font-semibold text-charcoal dark:text-slate-200">
                      {t(`journey.goals.${goal.key}`)}
                    </span>
                    <span className="font-bold text-forest-700 dark:text-forest-300">
                      {current.toLocaleString()} / {goal.target.toLocaleString()} ({pct}%)
                    </span>
                  </div>
                  <div
                    className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="h-full rounded-full bg-forest-600 motion-safe:transition-all motion-safe:duration-500 dark:bg-forest-400"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Monthly Transparency Report */}
        <div className="card p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileBarChart2
                className="h-4 w-4 text-forest-600 dark:text-forest-400"
                aria-hidden="true"
              />
              <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
                {t('journey.transparencyTitle')}
              </h3>
            </div>
            <span className="rounded-full border border-slate-200 bg-canvas px-2.5 py-0.5 text-[11px] font-bold text-slate-600 dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-300">
              {impact.reportingPeriodUtc} UTC
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('journey.transparencySubtitle')}
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-800 dark:bg-[#111C17]">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('journey.reportMonthlyServings')}
              </p>
              <p className="mt-1 text-xl font-extrabold text-charcoal dark:text-slate-100">
                {(Number(impact.monthlyServings) || 0).toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-800 dark:bg-[#111C17]">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('journey.reportMonthlyDeliveries')}
              </p>
              <p className="mt-1 text-xl font-extrabold text-charcoal dark:text-slate-100">
                {(Number(impact.monthlyDeliveries) || 0).toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-800 dark:bg-[#111C17]">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('journey.reportProviders')}
              </p>
              <p className="mt-1 text-xl font-extrabold text-charcoal dark:text-slate-100">
                {(Number(impact.participatingProviders) || 0).toLocaleString()}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/80 bg-canvas p-3 dark:border-slate-800 dark:bg-[#111C17]">
              <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {t('journey.reportNgos')}
              </p>
              <p className="mt-1 text-xl font-extrabold text-charcoal dark:text-slate-100">
                {(Number(impact.supportedNgos) || 0).toLocaleString()}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Seasonal Food Rescue Campaigns */}
      <div className="card p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <CalendarHeart className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
          <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
            {t('journey.campaignsTitle')}
          </h3>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {SEASONAL_CAMPAIGNS.map((c) => (
            <div
              key={c.key}
              className="rounded-2xl border border-slate-200/80 bg-canvas p-4 dark:border-slate-800 dark:bg-[#111C17]"
            >
              <span className="inline-flex rounded-full bg-forest-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-forest-700 dark:bg-forest-900/40 dark:text-forest-300">
                {t(c.badgeKey)}
              </span>
              <h4 className="mt-2 text-sm font-extrabold text-charcoal dark:text-slate-100">
                {t(c.titleKey)}
              </h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {t(c.descKey)}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
