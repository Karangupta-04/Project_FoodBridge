import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '../impact/useImpactReveal';

/**
 * Full-bleed food photography slides for the hero background.
 * Each slide specifies an individual white overlay opacity (within ~20-35%)
 * tuned to the natural brightness and visual density of that photograph.
 */
const HERO_FOOD_SLIDES = [
  {
    id: 'indian-thali',
    src: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=1600&q=80',
    alt: 'Traditional Indian thali with roti, dal, rice and sabzi',
    position: 'center center',
    overlayClass: 'bg-white/35 dark:bg-[#0D1512]/55',
  },
  {
    id: 'indian-biryani',
    src: 'https://images.unsplash.com/photo-1563379091339-03b21ab4a4f8?auto=format&fit=crop&w=1600&q=80',
    alt: 'Authentic aromatic Indian biryani',
    position: 'center center',
    overlayClass: 'bg-white/35 dark:bg-[#0D1512]/55',
  },
  {
    id: 'paneer-curry',
    src: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=1600&q=80',
    alt: 'Paneer curry and Indian cooked meals',
    position: 'center center',
    overlayClass: 'bg-white/35 dark:bg-[#0D1512]/55',
  },
  {
    id: 'idli-dosa',
    src: 'https://images.unsplash.com/photo-1630383249896-424e482df921?auto=format&fit=crop&w=1600&q=80',
    alt: 'South Indian idli and dosa',
    position: 'center center',
    overlayClass: 'bg-white/25 dark:bg-[#0D1512]/50',
  },
  {
    id: 'croissants-bakery',
    src: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?auto=format&fit=crop&w=1600&q=80',
    alt: 'Golden croissants and bakery products',
    position: 'center center',
    overlayClass: 'bg-white/20 dark:bg-[#0D1512]/50',
  },
  {
    id: 'pasta-pizza',
    src: 'https://images.unsplash.com/photo-1565299624946-b28f40a0ae38?auto=format&fit=crop&w=1600&q=80',
    alt: 'Freshly prepared pizza and pasta',
    position: 'center center',
    overlayClass: 'bg-white/30 dark:bg-[#0D1512]/55',
  },
  {
    id: 'indian-meal-boxes',
    src: 'https://images.unsplash.com/photo-1596797038530-2c107229654b?auto=format&fit=crop&w=1600&q=80',
    alt: 'Indian surplus meal boxes ready for redistribution',
    position: 'center center',
    overlayClass: 'bg-white/30 dark:bg-[#0D1512]/55',
  },
];

const SLIDE_INTERVAL_MS = 8000;

/**
 * Single continuous full-width food photography carousel behind the hero section.
 * Displays one photograph at a time with smooth crossfades every ~8 seconds
 * and an adjustable translucent white overlay for crisp foreground legibility.
 */
export function HeroFoodBackdrop() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedUrls, setFailedUrls] = useState(() => new Set());
  const reduceMotion = prefersReducedMotion();

  useEffect(() => {
    if (reduceMotion) return undefined;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % HERO_FOOD_SLIDES.length);
    }, SLIDE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [reduceMotion]);

  const markFailed = (url) => {
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  };

  const activeSlide = HERO_FOOD_SLIDES[activeIndex] || HERO_FOOD_SLIDES[0];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {HERO_FOOD_SLIDES.map((slide, idx) => {
        const isActive = idx === activeIndex;
        if (failedUrls.has(slide.src)) return null;
        return (
          <img
            key={slide.id}
            src={slide.src}
            alt={slide.alt}
            loading={idx < 2 ? 'eager' : 'lazy'}
            decoding="async"
            onError={() => markFailed(slide.src)}
            style={{ objectPosition: slide.position }}
            className={`absolute inset-0 h-full w-full object-cover saturate-[1.08] ${
              reduceMotion ? '' : 'transition-opacity duration-[1600ms] ease-in-out'
            } ${isActive ? 'opacity-100' : 'opacity-0'}`}
          />
        );
      })}

      {/* Translucent white overlay tuned per photograph for balanced visibility & readability */}
      <div
        className={`absolute inset-0 ${
          reduceMotion ? '' : 'transition-colors duration-[1600ms] ease-in-out'
        } ${activeSlide.overlayClass}`}
      />
    </div>
  );
}
