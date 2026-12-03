// Motion layer: scroll reveals, starfield depth, hero parallax, cursor glow
// and the hero entrance. Loaded after main.js, so content that main.js
// renders (portfolio sections, case study, carousel) already exists here.
(() => {
  const root = document.documentElement;
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // -------------------------------------------------------------------------
  // 1. Scroll reveals
  // -------------------------------------------------------------------------
  const REVEAL_SELECTORS = [
    // Section headings on every page (the hero has its own entrance).
    'main .section-kicker', 'main .section-title', 'main .section-intro',
    'main section > div > p.tech', 'main section > div > h2', 'main section > div > h2 + p',
    // Home
    '.what-card', '#project-carousel', '.game-shell', '.cta-band',
    // About
    '.profile-photo', '.about-lead', '.about-text', '.about-intro .hero-social',
    '.skill-group', '.tools-line', '.cert-card', '.quest', '#education article', '#community article',
    // Portfolio
    '.work-filters', '.work-section-head', '.work-card',
    // Case study
    '.breadcrumb', '.case-hero-copy > *', '.case-hero > .work-thumb', '.gallery-grid figure',
    '.case-section', '.pager-link',
    // Contact
    '.contact-item', '.contact-form',
    // Footer
    '.footer-inner', '.footer-copy',
  ].join(',');

  const STAGGER_MS = 90;
  const MAX_DELAY_MS = 540;
  const REVEAL_DURATION_MS = 950;

  function reveal(element, delay) {
    element.style.setProperty('--reveal-delay', `${delay}ms`);
    element.classList.add('is-revealing');
    // Once the reveal is over, drop every trace of it so the element's own
    // transitions (hover lifts, carousel moves) behave exactly as before.
    window.setTimeout(() => {
      element.removeAttribute('data-reveal');
      element.classList.remove('is-revealing');
      element.style.removeProperty('--reveal-delay');
    }, delay + REVEAL_DURATION_MS);
  }

  function setupReveals() {
    if (!('IntersectionObserver' in window)) return;
    const candidates = [...document.querySelectorAll(REVEAL_SELECTORS)];
    const set = new Set(candidates);
    // Skip anything inside another reveal target, so it animates once, as part of its parent.
    const targets = candidates.filter((element) => {
      for (let parent = element.parentElement; parent; parent = parent.parentElement) {
        if (set.has(parent)) return false;
      }
      return true;
    });

    const observer = new IntersectionObserver((entries) => {
      // Stagger the elements that enter together, in document order.
      const entering = entries.filter((entry) => entry.isIntersecting).map((entry) => entry.target);
      entering.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
      entering.forEach((element, index) => {
        observer.unobserve(element);
        reveal(element, Math.min(index * STAGGER_MS, MAX_DELAY_MS));
      });
    // No negative bottom margin: the footer at the very end of the page must
    // still be able to cross into view.
    }, { threshold: 0.08 });

    targets.forEach((element) => {
      element.setAttribute('data-reveal', '');
      observer.observe(element);
    });
  }

  if (!reduceMotion) setupReveals();
  root.classList.add('motion-ready');
})();
