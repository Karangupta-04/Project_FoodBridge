import { useEffect, useRef, useState } from 'react';
import { DURATION_MS, EASE, prefersReducedMotion, useRevealOnce } from './useImpactReveal';

function buildSmoothPath(points) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const previous = points[i - 1] || points[i];
    const current = points[i];
    const next = points[i + 1];
    const after = points[i + 2] || next;
    const cp1x = current.x + (next.x - previous.x) / 6;
    const cp1y = current.y + (next.y - previous.y) / 6;
    const cp2x = next.x - (after.x - current.x) / 6;
    const cp2y = next.y - (after.y - current.y) / 6;
    path += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${next.x} ${next.y}`;
  }
  return path;
}

const MONTH_KEYS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * Compact estimated CO₂-avoided trend from genuine completed-rescue monthly totals.
 */
export function Co2AvoidedTrend({ trend = [], loading = false, hasData = false, t }) {
  const startedRef = useRef(false);
  const ready = !loading && hasData;
  const [rootRef, visible] = useRevealOnce(ready);
  const [drawn, setDrawn] = useState(false);

  const width = 260;
  const height = 98;
  const padX = 12;
  const padY = 12;
  const values = trend.map((point) => Number(point.co2Kg) || 0);
  const maxValue = Math.max(1, ...values);
  const step = trend.length > 1 ? (width - padX * 2) / (trend.length - 1) : 0;

  const points = trend.map((point, index) => ({
    x: padX + index * step,
    y: height - padY - ((Number(point.co2Kg) || 0) / maxValue) * (height - padY * 2),
  }));

  const path = buildSmoothPath(points);
  const showEmpty = !loading && !hasData;

  useEffect(() => {
    if (!ready || !visible || startedRef.current) return undefined;
    startedRef.current = true;

    if (prefersReducedMotion()) {
      setDrawn(true);
      return undefined;
    }

    setDrawn(false);
    const frame = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(frame);
  }, [ready, visible]);

  const reduceMotion = prefersReducedMotion();
  const lineTransition = reduceMotion ? 'none' : `stroke-dashoffset ${DURATION_MS}ms ${EASE}`;
  const dotTransition = reduceMotion
    ? 'none'
    : `opacity 280ms ${EASE} ${Math.round(DURATION_MS * 0.72)}ms`;

  return (
    <div ref={rootRef}>
      <h3 className="text-sm font-extrabold text-charcoal sm:text-base">{t('auth.co2AvoidedHeading')}</h3>
      <p className="mt-0.5 text-[11px] text-slate-500">{t('auth.co2TrendHint')}</p>
      {loading ? (
        <p className="mt-3 text-xs text-slate-400">—</p>
      ) : showEmpty ? (
        <p className="mt-3 text-xs text-slate-500">{t('auth.co2TrendEmpty')}</p>
      ) : (
        <svg
          viewBox={`0 0 ${width} ${height + 18}`}
          className="mt-1.5 h-[92px] w-full min-w-[180px] sm:h-[108px]"
          role="img"
          aria-label={t('auth.co2AvoidedHeading')}
        >
          <path
            d={path}
            fill="none"
            stroke="#43A875"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength="1"
            strokeDasharray="1"
            strokeDashoffset={drawn ? 0 : 1}
            style={{ transition: lineTransition }}
          />
          {points.map((point, index) => (
            <circle
              key={trend[index]?.key || index}
              cx={point.x}
              cy={point.y}
              r="2.6"
              fill="#176B4D"
              opacity={drawn ? 1 : 0}
              style={{ transition: dotTransition }}
            />
          ))}
          {trend.map((point, index) => (
            <text
              key={`${point.key}-label`}
              x={points[index].x}
              y={height + 14}
              textAnchor="middle"
              className="fill-slate-400"
              style={{ fontSize: '9px', fontWeight: 600 }}
            >
              {t(`auth.monthShort.${MONTH_KEYS[point.month]}`)}
            </text>
          ))}
        </svg>
      )}
    </div>
  );
}
