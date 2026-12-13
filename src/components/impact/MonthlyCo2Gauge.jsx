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
    <div
      ref={rootRef}
      className="flex h-full flex-col items-center justify-center rounded-2xl border border-[#1E2B26] bg-[#080A09] px-4 py-3.5 shadow-[0_14px_32px_rgba(8,10,9,0.28)]"
    >
      <p className="mb-1 text-[11px] font-semibold tracking-wide text-[#E8E3D5]/80">
        {t('landing.co2Prevented')}
      </p>
      <svg
        viewBox="0 0 200 112"
        className="h-[92px] w-[172px] sm:h-[104px] sm:w-[192px]"
        role="img"
        aria-label={t('auth.monthlyCo2GaugeAria', {
          value: loading ? '—' : targetKg.toLocaleString(),
          pct: loading ? '—' : `${Math.round(targetPct)}%`,
        })}
      >
        <path
          d="M 22 98 A 78 78 0 0 1 178 98"
          fill="none"
          stroke="#26332D"
          strokeWidth="14"
          strokeLinecap="round"
          pathLength="100"
        />
        <path
          d="M 22 98 A 78 78 0 0 1 178 98"
          fill="none"
          stroke="#F0EBDD"
          strokeWidth="14"
          strokeLinecap="round"
          pathLength="100"
          strokeDasharray={`${shownFill} 100`}
          style={{ transition: fillTransition }}
        />
        <text
          x="100"
          y="74"
          textAnchor="middle"
          fill="#FFFFFF"
          style={{ fontSize: '26px', fontWeight: 800 }}
        >
          {displayKg}
        </text>
        <text
          x="100"
          y="94"
          textAnchor="middle"
          fill="#E8E3D5"
          style={{ fontSize: '11px', fontWeight: 700 }}
        >
          {loading ? '' : `${t('units.kg')} · ${displayPct}`}
        </text>
      </svg>
      <p className="mt-1 max-w-[13rem] text-center text-[11px] leading-snug text-[#E8E3D5]/80">
        {goalLabel}
      </p>
    </div>
  );
}
