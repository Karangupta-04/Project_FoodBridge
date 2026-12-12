import { useEffect, useRef, useState } from 'react';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const DURATION_MS = 1300;

export function prefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function easeOutCubic(t) {
  return 1 - (1 - t) ** 3;
}

export function useRevealOnce(ready) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!ready || visible) return undefined;
    const node = ref.current;
    if (!node) return undefined;

    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return undefined;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ready, visible]);

  return [ref, visible];
}

export function animateValue(from, to, onFrame, onDone) {
  if (prefersReducedMotion() || from === to) {
    onFrame(to);
    onDone?.();
    return () => {};
  }

  let frame = 0;
  const start = performance.now();

  const tick = (now) => {
    const elapsed = Math.min(1, (now - start) / DURATION_MS);
    onFrame(from + (to - from) * easeOutCubic(elapsed));
    if (elapsed < 1) {
      frame = requestAnimationFrame(tick);
    } else {
      onFrame(to);
      onDone?.();
    }
  };

  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

export { EASE, DURATION_MS };
