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

export function refreshScrollReveals() {
  if (typeof window === 'undefined') return;

  const targets = document.querySelectorAll('.reveal-up:not(.is-visible)');
  if (targets.length === 0) return;

  if (PREFERS_REDUCED_MOTION || !('IntersectionObserver' in window)) {
    targets.forEach((el) => el.classList.add('is-visible'));
    return;
  }

  const viewportH = window.innerHeight || 900;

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
}

/**
 * Lightweight native scroll manager (zero continuous rAF loop).
 * Keeps scrolling crisp and native while ensuring lazy-loaded views never get stuck hidden.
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
        if (document.querySelector('.reveal-up:not(.is-visible)')) {
          refreshScrollReveals();
        }
      }, 180);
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
  };
}

export function scrollToTop(immediate = true) {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, behavior: immediate ? 'auto' : 'smooth' });
}
