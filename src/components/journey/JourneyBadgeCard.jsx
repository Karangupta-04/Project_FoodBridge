import { CheckCircle2, Lock } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { JourneyBadgeArtwork } from './JourneyBadgeArtwork';

export function JourneyBadgeCard({
  levelMeta,
  role = 'provider',
  earned = false,
  earnedDate = null,
  size = 'md',
  compact = false,
}) {
  const { t } = useLanguage();
  if (!levelMeta) return null;

  const levelName = t(`journey.levels.${levelMeta.key}.name`);
  const roleTitle = t(
    levelMeta.roleTitleKey?.[role] || levelMeta.roleTitleKey?.provider || `journey.levels.${levelMeta.key}.name`
  );
  const desc = t(`journey.levels.${levelMeta.key}.description`);
  const unit =
    role === 'volunteer'
      ? t('journey.deliveriesUnit')
      : role === 'ngo'
        ? t('journey.rescuesUnit')
        : t('common.servings');
  const thresholdKey = role === 'volunteer' ? 'volunteer' : role === 'ngo' ? 'ngo' : 'provider';
  const threshold = levelMeta.thresholds?.[thresholdKey] || 0;

  return (
    <div
      className={`flex items-start gap-3 rounded-2xl border p-3.5 transition ${earned
          ? 'border-forest-200 bg-forest-50/50 dark:border-forest-800 dark:bg-[#13221C]'
          : 'border-slate-200/80 bg-slate-50/70 opacity-85 dark:border-slate-800 dark:bg-[#101915]'
        }`}
    >
      <JourneyBadgeArtwork
        level={levelMeta.key}
        size={size}
        earned={earned}
        ariaLabel={`${roleTitle} (${levelName}) — ${earned ? t('journey.earned') : t('journey.locked')}`}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-extrabold text-charcoal dark:text-slate-100">
            {roleTitle}
          </span>
          <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:border-slate-700 dark:bg-[#182620] dark:text-slate-300">
            {levelName}
          </span>
          {earned ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-700 dark:text-forest-400">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {earnedDate
                ? t('journey.earnedOn', { date: new Date(earnedDate).toLocaleDateString() })
                : t('journey.earned')}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              <Lock className="h-3 w-3" aria-hidden="true" />
              {t('journey.locked')}
            </span>
          )}
        </div>
        {!compact && (
          <>
            <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {desc}
            </p>
            <p className="mt-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {t('journey.requirementLine', {
                count: threshold.toLocaleString(),
                unit,
                days: levelMeta.tenureDays,
              })}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
