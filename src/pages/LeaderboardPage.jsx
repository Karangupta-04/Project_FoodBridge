import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  ArrowDownCircle,
  HeartHandshake,
  Lightbulb,
  ShieldCheck,
  Truck,
  Utensils,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';
import { dataService } from '../services/dataService';
import { getLevelMeta } from '../config/journey';
import { JourneyBadgeArtwork } from '../components/journey/JourneyBadgeArtwork';
import { CommunityImpactSection } from '../components/journey/CommunityImpactSection';

function initialsFromName(name) {
  const parts = (name || 'FB').trim().split(/\s+/);
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function LeaderboardPage() {
  const { profile } = useAuth();
  const { t } = useLanguage();

  const [category, setCategory] = useState('provider');
  const [period, setPeriod] = useState('all_time');
  const [rows, setRows] = useState([]);
  const [mySummary, setMySummary] = useState(null);
  const [impact, setImpact] = useState(null);
  const [wallNotes, setWallNotes] = useState([]);
  const [tips, setTips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const myRowRef = useRef(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    Promise.all([
      dataService.getLeaderboard({
        category,
        period,
        limit: 50,
        currentUserId: profile?.id || null,
      }),
      dataService.getCommunityImpact().catch(() => null),
      dataService.getPublicAppreciationWall(8).catch(() => []),
      dataService.listMentorshipTips().catch(() => []),
      profile?.id ? dataService.getMyJourneySummary(profile).catch(() => null) : Promise.resolve(null),
    ])
      .then(([boardRows, impactData, wall, tipList, summary]) => {
        if (!active) return;
        setRows(boardRows || []);
        setImpact(impactData);
        setWallNotes(wall || []);
        setTips(tipList || []);
        setMySummary(summary);
      })
      .catch(() => {
        if (active) setError(t('leaderboard.loadError'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [category, period, profile, t]);

  const podium = useMemo(() => rows.slice(0, 3), [rows]);
  const rest = useMemo(() => rows.slice(3), [rows]);
  const myPublicRow = useMemo(() => rows.find((r) => r.is_current_user) || null, [rows]);

  const unitLabel = category === 'volunteer' ? t('journey.deliveriesUnit') : t('common.servings');

  const handleJumpToMe = () => {
    if (!myRowRef.current) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    myRowRef.current.scrollIntoView({
      behavior: reduced ? 'auto' : 'smooth',
      block: 'center',
    });
  };

  const renderBadgeChip = (badgeLevel) => {
    if (!badgeLevel || badgeLevel === 'none') return null;
    const meta = getLevelMeta(badgeLevel);
    if (!meta) return null;
    const title = t(meta.roleTitleKey?.[category] || `journey.levels.${badgeLevel}.name`);
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-forest-200 bg-forest-50 px-2 py-0.5 text-[11px] font-bold text-forest-800 dark:border-forest-800 dark:bg-forest-950/50 dark:text-forest-200">
        <JourneyBadgeArtwork level={badgeLevel} size="sm" earned className="!h-5 !w-5" />
        {title}
      </span>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-wider text-forest-600 dark:text-forest-400">
            {t('journey.title')}
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-charcoal dark:text-slate-100 sm:text-3xl">
            {t('leaderboard.heading')}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            {t('leaderboard.subheading')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label={t('leaderboard.periodLabel')}
            className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-700 dark:bg-[#16221D]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={period === 'this_month'}
              onClick={() => setPeriod('this_month')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                period === 'this_month'
                  ? 'bg-forest-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
              }`}
            >
              {t('leaderboard.thisMonth')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={period === 'all_time'}
              onClick={() => setPeriod('all_time')}
              className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                period === 'all_time'
                  ? 'bg-forest-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-charcoal dark:text-slate-300'
              }`}
            >
              {t('leaderboard.allTime')}
            </button>
          </div>
        </div>
      </div>

      {/* Category Tabs */}
      <div
        role="tablist"
        aria-label={t('leaderboard.categoryLabel')}
        className="flex flex-wrap gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={category === 'provider'}
          onClick={() => setCategory('provider')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition ${
            category === 'provider'
              ? 'border-forest-600 bg-forest-600 text-white shadow-sm'
              : 'border-slate-200 bg-white text-slate-700 hover:border-forest-300 dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-200'
          }`}
        >
          <Utensils className="h-4 w-4" aria-hidden="true" />
          {t('leaderboard.topProviders')}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={category === 'volunteer'}
          onClick={() => setCategory('volunteer')}
          className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-bold transition ${
            category === 'volunteer'
              ? 'border-forest-600 bg-forest-600 text-white shadow-sm'
              : 'border-slate-200 bg-white text-slate-700 hover:border-forest-300 dark:border-slate-700 dark:bg-[#16221D] dark:text-slate-200'
          }`}
        >
          <Truck className="h-4 w-4" aria-hidden="true" />
          {t('leaderboard.topRiders')}
        </button>
      </div>

      {/* Logged-in Sticky Rank Bar */}
      {profile && (myPublicRow || mySummary) && (
        <div
          className="sticky top-20 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-forest-300 bg-white/95 px-4 py-3 shadow-card backdrop-blur dark:border-forest-700 dark:bg-[#13221C]/95"
          aria-live="polite"
        >
          <div className="flex items-center gap-2.5 text-xs font-bold text-charcoal dark:text-slate-100">
            <Award className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
            {myPublicRow ? (
              <span>
                {t('leaderboard.youAreRank', {
                  rank: myPublicRow.rank,
                  total: rows.length,
                })}
              </span>
            ) : mySummary && mySummary.leaderboardVisible === false ? (
              <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                {t('leaderboard.optedOutNotice')}
              </span>
            ) : (
              <span className="text-slate-600 dark:text-slate-300">
                {t('leaderboard.notRankedYet')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {myPublicRow && (
              <button
                type="button"
                onClick={handleJumpToMe}
                className="inline-flex items-center gap-1.5 rounded-lg bg-forest-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-forest-700"
              >
                <ArrowDownCircle className="h-3.5 w-3.5" aria-hidden="true" />
                {t('leaderboard.jumpToMe')}
              </button>
            )}
            <Link to="/profile" className="btn-secondary text-xs">
              {t('leaderboard.privacySettings')}
            </Link>
          </div>
        </div>
      )}

      {/* Main Leaderboard Content */}
      {loading ? (
        <div className="card space-y-3 p-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/60" />
          ))}
        </div>
      ) : error ? (
        <div className="card p-6 text-center text-sm text-rose-600 dark:text-rose-400">
          {error}
        </div>
      ) : rows.length === 0 ? (
        <div className="card p-8 text-center">
          <p className="text-sm font-bold text-charcoal dark:text-slate-100">
            {t('leaderboard.emptyTitle')}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('leaderboard.emptySubtitle')}
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Top-3 Podium */}
          <div className="grid gap-4 sm:grid-cols-3">
            {podium.map((entry) => (
              <div
                key={`${entry.rank}-${entry.display_name}`}
                ref={entry.is_current_user ? myRowRef : undefined}
                className={`card relative flex flex-col items-center p-5 text-center ${
                  entry.is_current_user
                    ? 'ring-2 ring-forest-500 dark:ring-forest-400'
                    : ''
                }`}
              >
                <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-forest-600 text-xs font-extrabold text-white">
                  #{entry.rank}
                </span>
                <div className="mt-3 flex h-12 w-12 items-center justify-center rounded-full bg-forest-50 text-sm font-extrabold text-forest-700 dark:bg-forest-900/40 dark:text-forest-300">
                  {initialsFromName(entry.display_name)}
                </div>
                <h2 className="mt-3 text-base font-extrabold text-charcoal dark:text-slate-100">
                  {entry.display_name}
                </h2>
                <div className="mt-2">{renderBadgeChip(entry.badge_level)}</div>
                <p className="mt-3 text-xl font-extrabold text-forest-700 dark:text-forest-300">
                  {entry.contribution_total.toLocaleString()}{' '}
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                    {unitLabel}
                  </span>
                </p>
              </div>
            ))}
          </div>

          {/* Remaining Ranked List */}
          {rest.length > 0 && (
            <div className="card overflow-hidden">
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {rest.map((entry) => (
                  <li
                    key={`${entry.rank}-${entry.display_name}`}
                    ref={entry.is_current_user ? myRowRef : undefined}
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 ${
                      entry.is_current_user
                        ? 'bg-forest-50/70 dark:bg-forest-950/40'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-8 text-sm font-extrabold text-slate-500 dark:text-slate-400">
                        #{entry.rank}
                      </span>
                      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-extrabold text-charcoal dark:bg-slate-800 dark:text-slate-200">
                        {initialsFromName(entry.display_name)}
                      </div>
                      <div>
                        <p className="text-sm font-bold text-charcoal dark:text-slate-100">
                          {entry.display_name}
                          {entry.is_current_user && (
                            <span className="ml-2 rounded-full bg-forest-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              {t('leaderboard.youTag')}
                            </span>
                          )}
                        </p>
                        <div className="mt-1">{renderBadgeChip(entry.badge_level)}</div>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="text-sm font-extrabold text-charcoal dark:text-slate-100">
                        {entry.contribution_total.toLocaleString()} {unitLabel}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t('journey.tenureDays', { days: entry.tenure_days })}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Community Impact Goals, Collective Milestones & Monthly Transparency Report */}
      <CommunityImpactSection impact={impact} />

      {/* NGO Appreciation Wall & Community Mentorship Tips */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <HeartHandshake className="h-4 w-4 text-forest-600 dark:text-forest-400" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
              {t('recognition.appreciationWallTitle')}
            </h3>
          </div>
          {wallNotes.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {t('recognition.appreciationWallEmpty')}
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {wallNotes.map((n) => (
                <div
                  key={n.id}
                  className="rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <p className="text-xs leading-relaxed text-charcoal dark:text-slate-200">
                    “{n.message}”
                  </p>
                  <p className="mt-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    {n.sender_name} → {n.recipient_name}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-amber-500" aria-hidden="true" />
            <h3 className="text-base font-extrabold text-charcoal dark:text-slate-100">
              {t('recognition.mentorshipTitle')}
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {t('recognition.mentorshipSubtitle')}
          </p>
          {tips.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              {t('recognition.mentorshipEmpty')}
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {tips.slice(0, 6).map((tip) => (
                <div
                  key={tip.id}
                  className="rounded-xl border border-slate-200/80 bg-canvas p-3.5 dark:border-slate-800 dark:bg-[#111C17]"
                >
                  <p className="text-xs leading-relaxed text-charcoal dark:text-slate-200">
                    {tip.tip_text}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <ShieldCheck className="mr-1 inline h-3 w-3 text-forest-600" aria-hidden="true" />
                    {tip.authorName}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Responsible Food Rescue Notice */}
      <p className="text-center text-xs text-slate-500 dark:text-slate-400">
        {t('leaderboard.safetyDisclaimer')}
      </p>
    </div>
  );
}
