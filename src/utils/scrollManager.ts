const PREFERS_REDUCED_MOTION =
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const SCROLL_THRESHOLD = 24;
let headerCompact = false;

function updateHeaderState(scrollY: number) {
  const header = document.getElementById('siteHeader');
  if (!header) return;
  const shouldCompact = scrollY > SCROLL_THRESHOLD;
  if (shouldCompact !== headerCompact) {
    headerCompact = shouldCompact;
    header.classList.toggle('is-scrolled', headerCompact);
  }
}

let activeObserver: IntersectionObserver | null = null;
let cardScrollObserver: IntersectionObserver | null = null;

export function refreshScrollReveals() {
  if (typeof window === 'undefined') return;

  const targets = document.querySelectorAll('.reveal-up:not(.is-visible)');
  const viewportH = window.innerHeight || 900;

  if (PREFERS_REDUCED_MOTION || !('IntersectionObserver' in window)) {
    targets.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  if (!activeObserver) {
    activeObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            activeObserver?.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.02, rootMargin: '80px 0px 80px 0px' }
    );
  }

  targets.forEach((el) => {
    const htmlEl = el as HTMLElement;
    const delay = htmlEl.dataset.revealDelay;
    if (delay) {
      htmlEl.style.setProperty('--reveal-delay', `${delay}s`);
    }
    const rect = htmlEl.getBoundingClientRect();
    // Immediately reveal elements already within or near the initial viewport
    if (rect.top < viewportH + 120 && rect.bottom > -120) {
      htmlEl.classList.add('is-visible');
    } else {
      activeObserver?.observe(htmlEl);
    }
  });

  // Also observe below-fold cards/panels so scrolling into them gives fluid entrance without hiding initial paint
  if (!cardScrollObserver) {
    cardScrollObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const target = entry.target as HTMLElement;
            target.classList.add('sigre-scroll-in');
            cardScrollObserver?.unobserve(target);
          }
        });
      },
      { threshold: 0.05, rootMargin: '0px 0px -24px 0px' }
    );
  }

  const belowFoldCandidates = document.querySelectorAll(
    '#main-content section:not(.reveal-up):not([data-scroll-bound]), #main-content article:not([data-scroll-bound]), #main-content .rams-card:not([data-scroll-bound]), #main-content .summary-card:not([data-scroll-bound])'
  );
  belowFoldCandidates.forEach((node) => {
    const el = node as HTMLElement;
    el.dataset.scrollBound = '1';
    const rect = el.getBoundingClientRect();
    if (rect.top > viewportH * 0.96) {
      cardScrollObserver?.observe(el);
    }
  });
}

/**
 * Lightweight native scroll manager (zero continuous rAF loop).
 * Keeps scrolling crisp and native while driving fluid scroll-reveal entrances across all screens.
 */
export function initSmoothScroll(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let ticking = false;
  const handleNativeScroll = () => {
    if (ticking) return;
    ticking = true;
    window.requestAnimationFrame(() => {
      updateHeaderState(window.scrollY);
      ticking = false;
    });
  };

  let mutationTimer: number | null = null;
  let observer: MutationObserver | null = null;
  const rootEl = document.getElementById('root') || document.body;
  if (typeof MutationObserver !== 'undefined' && rootEl) {
    observer = new MutationObserver(() => {
      if (mutationTimer !== null) return;
      mutationTimer = window.setTimeout(() => {
        mutationTimer = null;
        refreshScrollReveals();
      }, 150);
    });
    observer.observe(rootEl, { childList: true, subtree: true });
  }

  updateHeaderState(window.scrollY);
  refreshScrollReveals();
  window.addEventListener('scroll', handleNativeScroll, { passive: true });

  return () => {
    window.removeEventListener('scroll', handleNativeScroll);
    if (mutationTimer !== null) {
      window.clearTimeout(mutationTimer);
    }
    observer?.disconnect();
    activeObserver?.disconnect();
    cardScrollObserver?.disconnect();
  };
}

export function scrollToTop(immediate = true) {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, behavior: immediate ? 'auto' : 'smooth' });
}
