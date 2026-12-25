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

/**
 * Lightweight IntersectionObserver reveal strictly for explicit `.reveal-up` nodes.
 * Zero `#root` MutationObserver and zero synchronous `getBoundingClientRect()` loops,
 * preventing forced layout reflow storms on page switches and modal clicks.
 */
export function refreshScrollReveals() {
  if (typeof window === 'undefined') return;

  const targets = document.querySelectorAll('.reveal-up:not(.is-visible)');
  if (targets.length === 0) return;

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
      { threshold: 0.01, rootMargin: '120px 0px 120px 0px' }
    );
  }

  targets.forEach((el) => {
    const htmlEl = el as HTMLElement;
    const delay = htmlEl.dataset.revealDelay;
    if (delay) {
      htmlEl.style.setProperty('--reveal-delay', `${delay}s`);
    }
    activeObserver?.observe(htmlEl);
  });
}

/**
 * Ultra-lightweight native scroll manager (zero MutationObserver, zero forced reflows).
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

  updateHeaderState(window.scrollY);
  refreshScrollReveals();
  window.addEventListener('scroll', handleNativeScroll, { passive: true });

  return () => {
    window.removeEventListener('scroll', handleNativeScroll);
    activeObserver?.disconnect();
    activeObserver = null;
  };
}

export function scrollToTop(immediate = true) {
  if (typeof window === 'undefined') return;
  window.scrollTo({ top: 0, behavior: immediate ? 'auto' : 'smooth' });
}
