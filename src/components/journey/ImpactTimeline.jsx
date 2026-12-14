import { useEffect, useState } from 'react';
import { Award, CheckCircle2, HeartHandshake, Sparkles, Clock } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import { formatRelativeTime } from '../../utils/formatters';

export function ImpactTimeline({ profile }) {
  const { t } = useLanguage();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (!profile?.id) {
      setLoading(false);
      return;
    }
    dataService
      .getPersonalTimeline(profile)
      .then((res) => {
        if (active) setEvents(res || []);
      })
      .catch(() => {
        if (active) setEvents([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [profile]);

  const iconForType = (type) => {
    switch (type) {
      case 'certificate':
        return <Award className="h-4 w-4 text-amber-600 dark:text-amber-400" />;
      case 'thank_you':
        return <HeartHandshake className="h-4 w-4 text-forest-600 dark:text-forest-400" />;
      case 'milestone':
        return <Sparkles className="h-4 w-4 text-forest-600 dark:text-forest-400" />;
      default:
        return <CheckCircle2 className="h-4 w-4 text-forest-600 dark:text-forest-400" />;
    }
  };

  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-center gap-2">
        <Clock className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
        <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
          {t('journey.timelineTitle')}
        </h3>
      </div>

      {loading ? (
        <div className="mt-4 h-20 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
      ) : events.length === 0 ? (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          {t('journey.timelineEmpty')}
        </p>
      ) : (
        <ol className="mt-4 space-y-3 border-l-2 border-forest-200 pl-4 dark:border-forest-800">
          {events.map((ev) => (
            <li key={ev.id} className="relative">
              <span className="absolute -left-[25px] top-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-forest-200 bg-white dark:border-forest-800 dark:bg-[#13221C]">
                {iconForType(ev.type)}
              </span>
              <p className="text-xs font-bold text-charcoal dark:text-slate-100">{ev.title}</p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                {ev.subtitle}
                {ev.timestamp ? <> &middot; {formatRelativeTime(ev.timestamp, t)}</> : null}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
