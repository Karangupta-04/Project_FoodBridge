import { useEffect, useId, useRef, useState } from 'react';
import { DURATION_MS, EASE, animateValue, prefersReducedMotion, useRevealOnce } from './useImpactReveal';

/**
 * Compact semicircular gauge of current-calendar-month CO₂ avoided vs monthly goal.
 */
export function MonthlyCo2Gauge({
  currentKg = 0,
  goalKg = 0,
  progressPct = 0,
  fillPct = 0,
  loading = false,
  t,
}) {
  const gradientId = useId();
  const playedRef = useRef(false);
  const [rootRef, visible] = useRevealOnce(!loading);

  const targetKg = Math.round(Number(currentKg) || 0);
  const targetPct = Number(progressPct) || 0;
  const clampedFill = Math.min(100, Math.max(0, Number(fillPct) || 0));

  const [shownKg, setShownKg] = useState(0);
  const [shownPct, setShownPct] = useState(0);
  const [shownFill, setShownFill] = useState(0);

  useEffect(() => {
    if (loading || !visible) return undefined;

    if (playedRef.current) {
      setShownKg(targetKg);
      setShownPct(targetPct);
      setShownFill(clampedFill);
      return undefined;
    }

    playedRef.current = true;

    if (prefersReducedMotion()) {
      setShownKg(targetKg);
      setShownPct(targetPct);
      setShownFill(clampedFill);
      return undefined;
    }

    setShownKg(0);
    setShownPct(0);
    setShownFill(0);

    const cancelKg = animateValue(0, targetKg, (value) => setShownKg(Math.round(value)));
    const cancelPct = animateValue(0, targetPct, (value) => setShownPct(value));
    const frame = requestAnimationFrame(() => {
      setShownFill(clampedFill);
    });

    return () => {
      cancelKg();
      cancelPct();
      cancelAnimationFrame(frame);
    };
  }, [loading, visible, targetKg, targetPct, clampedFill]);

  const displayKg = loading ? '—' : shownKg.toLocaleString();
  const displayPct = loading ? '—' : `${Math.round(shownPct)}%`;
  const goalLabel = t('auth.monthlyCo2Goal', { goal: Number(goalKg || 0).toLocaleString() });
  const fillTransition = prefersReducedMotion()
    ? 'none'
    : `stroke-dasharray ${DURATION_MS}ms ${EASE}`;

  return (
    <div ref={rootRef} className="flex flex-col items-center">
      <svg
        viewBox="0 0 200 118"
        className="h-[96px] w-[176px] sm:h-[110px] sm:w-[200px]"
        role="img"
        aria-label={t('auth.monthlyCo2GaugeAria', {
          value: loading ? '—' : targetKg.toLocaleString(),
          pct: loading ? '—' : `${Math.round(targetPct)}%`,
        })}
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#7BC3A4" />
            <stop offset="55%" stopColor="#24855F" />
            <stop offset="100%" stopColor="#EAB308" />
          </linearGradient>
        </defs>
        <path
          d="M 22 102 A 78 78 0 0 1 178 102"
          fill="none"
          stroke="#D4ECE1"
          strokeWidth="14"
          strokeLinecap="round"
          pathLength="100"
        />
        <path
          d="M 22 102 A 78 78 0 0 1 178 102"
          fill="none"
          stroke={`url(#${gradientId})`}
          strokeWidth="14"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={`${shownFill} 100`}
          style={{ transition: fillTransition }}
        />
        <text
          x="100"
          y="76"
          textAnchor="middle"
          className="fill-charcoal dark:fill-slate-100"
          style={{ fontSize: '26px', fontWeight: 800 }}
        >
          {displayKg}
        </text>
        <text
          x="100"
          y="96"
          textAnchor="middle"
          className="fill-forest-600 dark:fill-forest-300"
          style={{ fontSize: '11px', fontWeight: 700 }}
        >
          {loading ? '' : `${t('units.kg')} · ${displayPct}`}
        </text>
      </svg>
      <p className="mt-1 max-w-[13rem] text-center text-[11px] leading-snug text-slate-500 sm:text-xs">
        {goalLabel}
      </p>
    </div>
  );
}
