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

  const STAGGER_MS = 70;
  const MAX_DELAY_MS = 420;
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

  // -------------------------------------------------------------------------
  // Shared input state: pointer position (smoothed) and scroll position.
  // Read once per frame by the loops below, never inside event handlers.
  // -------------------------------------------------------------------------
  const finePointer = window.matchMedia('(pointer: fine) and (hover: hover)').matches;
  const input = { x: 0.5, y: 0.5, clientX: -999, clientY: -999, active: false, scrollY: window.scrollY };
  window.addEventListener('scroll', () => { input.scrollY = window.scrollY; }, { passive: true });
  if (finePointer) {
    window.addEventListener('pointermove', (event) => {
      if (event.pointerType !== 'mouse') return;
      input.clientX = event.clientX;
      input.clientY = event.clientY;
      input.x = event.clientX / window.innerWidth;
      input.y = event.clientY / window.innerHeight;
      input.active = true;
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { input.active = false; });
    window.addEventListener('blur', () => { input.active = false; });
  }
  const lerp = (from, to, amount) => from + (to - from) * amount;

  // -------------------------------------------------------------------------
  // 2a. Site-wide starfield with three depth layers. Far stars are small,
  // dim and slow; near stars are brighter, faster and shift more on scroll.
  // -------------------------------------------------------------------------
  const STAR_LAYERS = [
    { share: 0.55, size: [0.25, 0.7], speed: 0.06, alpha: [0.18, 0.45], scroll: 0.03, colour: '#a5f3fc' },
    { share: 0.32, size: [0.6, 1.1], speed: 0.14, alpha: [0.3, 0.7], scroll: 0.08, colour: '#b9f5ff' },
    { share: 0.13, size: [1.0, 1.7], speed: 0.3, alpha: [0.5, 0.95], scroll: 0.16, colour: '#ddd6fe' },
  ];
  function setupStarfield() {
    const canvas = document.getElementById('stars');
    if (!canvas) return;
    const context = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let layers = [];
    let last = performance.now();
    let running = false;
    const random = (min, max) => min + Math.random() * (max - min);

    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const total = Math.min(200, Math.floor(width * height / 6800));
      layers = STAR_LAYERS.map((layer) => ({
        ...layer,
        stars: Array.from({ length: Math.round(total * layer.share) }, () => ({
          x: Math.random() * width,
          y: Math.random() * height,
          radius: random(...layer.size),
          alpha: random(...layer.alpha),
          phase: Math.random() * Math.PI * 2,
        })),
      }));
      if (!running) draw(performance.now());
    }

    function draw(now) {
      const delta = Math.min(50, now - last) / 16.67; // frames at 60 fps
      last = now;
      context.clearRect(0, 0, width, height);
      for (const layer of layers) {
        context.fillStyle = layer.colour;
        // Scroll parallax: each layer is offset by its own share of the scroll.
        const offset = reduceMotion ? 0 : input.scrollY * layer.scroll;
        for (const star of layer.stars) {
          if (running) star.y -= layer.speed * delta;
          if (star.y < -2) { star.y += height + 4; star.x = Math.random() * width; }
          const y = (((star.y - offset) % height) + height) % height;
          const twinkle = reduceMotion ? 1 : 0.7 + 0.3 * Math.sin(now * 0.0012 + star.phase);
          context.globalAlpha = star.alpha * twinkle;
          context.beginPath();
          context.arc(star.x, y, star.radius, 0, Math.PI * 2);
          context.fill();
        }
      }
      context.globalAlpha = 1;
      if (running) requestAnimationFrame(draw);
    }

    function setRunning(on) {
      if (on === running || reduceMotion) return;
      running = on;
      if (on) { last = performance.now(); requestAnimationFrame(draw); }
    }
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => setRunning(!document.hidden));
    resize();
    setRunning(!document.hidden);
  }
  setupStarfield();

  // -------------------------------------------------------------------------
  // 2b. Hero depth layers: space image (far), a hero star layer (middle) and
  // the text (near). They move at different rates with the mouse and with
  // scroll. This replaces the old hero tilt in main.js.
  // -------------------------------------------------------------------------
  function setupHeroParallax() {
    const hero = document.querySelector('.hero');
    const image = hero?.querySelector('.hero-scene-image');
    const copy = hero?.querySelector('.hero-copy');
    if (!hero || !image || !copy) return;

    // Middle layer: a static star canvas, drawn once per resize and moved
    // only with transforms.
    const starLayer = document.createElement('canvas');
    starLayer.className = 'hero-stars';
    starLayer.setAttribute('aria-hidden', 'true');
    hero.querySelector('.grid-bg')?.before(starLayer);
    const starContext = starLayer.getContext('2d');
    function drawHeroStars() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = starLayer.offsetWidth;
      const height = starLayer.offsetHeight;
      starLayer.width = Math.round(width * ratio);
      starLayer.height = Math.round(height * ratio);
      starContext.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.min(140, Math.floor(width * height / 9000));
      for (let i = 0; i < count; i++) {
        const radius = Math.random() < 0.12 ? 1.3 + Math.random() * 0.6 : 0.4 + Math.random() * 0.7;
        starContext.globalAlpha = 0.35 + Math.random() * 0.55;
        starContext.fillStyle = Math.random() < 0.25 ? '#c4b5fd' : '#cffafe';
        starContext.beginPath();
        starContext.arc(Math.random() * width, Math.random() * height, radius, 0, Math.PI * 2);
        starContext.fill();
      }
    }
    drawHeroStars();
    window.addEventListener('resize', drawHeroStars);
    if (reduceMotion) return;

    // Depth factors: how far each layer moves (px) for the mouse, and what
    // share of the scroll it follows.
    const layers = [
      { el: image, mouse: 14, scroll: 0.35, scale: 1.08 },
      { el: starLayer, mouse: 26, scroll: 0.18, scale: 1.06 },
      { el: copy, mouse: -18, scroll: -0.12, scale: 1, tilt: true },
    ];
    let mx = 0;
    let my = 0;
    let visible = true;
    let frame = 0;

    function update() {
      frame = 0;
      const bounds = hero.getBoundingClientRect();
      const inHero = input.active && input.clientY >= bounds.top && input.clientY <= bounds.bottom;
      // Ease towards the pointer (or back to centre when it leaves the hero).
      const targetX = inHero ? input.x - 0.5 : 0;
      const targetY = inHero ? (input.clientY - bounds.top) / bounds.height - 0.5 : 0;
      mx = lerp(mx, targetX, 0.08);
      my = lerp(my, targetY, 0.08);
      const scroll = Math.max(0, Math.min(input.scrollY, bounds.height));
      for (const layer of layers) {
        const x = mx * layer.mouse;
        const y = my * layer.mouse * 0.6 + scroll * layer.scroll;
        const tilt = layer.tilt ? ` perspective(900px) rotateY(${(mx * 5).toFixed(2)}deg) rotateX(${(my * -4).toFixed(2)}deg)` : '';
        layer.el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)${tilt} scale(${layer.scale})`;
      }
      // Keep animating while the values are still settling.
      const settling = Math.abs(mx - targetX) > 0.001 || Math.abs(my - targetY) > 0.001;
      if (visible && settling) schedule();
    }
    function schedule() { if (!frame) frame = requestAnimationFrame(update); }

    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) schedule(); }).observe(hero);
    if (finePointer) window.addEventListener('pointermove', () => { if (visible) schedule(); }, { passive: true });
    window.addEventListener('scroll', () => { if (visible) schedule(); }, { passive: true });
    schedule();
  }
  setupHeroParallax();

  // -------------------------------------------------------------------------
  // 2c. Cursor glow: a soft cyan/violet spotlight that trails the mouse.
  // Fine pointers only, never on touch, off with reduced motion.
  // -------------------------------------------------------------------------
  function setupCursorGlow() {
    if (!finePointer || reduceMotion) return;
    const glow = document.createElement('div');
    glow.className = 'cursor-glow';
    glow.setAttribute('aria-hidden', 'true');
    document.body.append(glow);
    let x = window.innerWidth / 2;
    let y = window.innerHeight / 2;
    let frame = 0;
    let shown = false;

    function update() {
      frame = 0;
      x = lerp(x, input.clientX, 0.18);
      y = lerp(y, input.clientY, 0.18);
      glow.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      if (shown !== input.active) { shown = input.active; glow.classList.toggle('is-visible', shown); }
      if (Math.abs(x - input.clientX) > 0.3 || Math.abs(y - input.clientY) > 0.3) frame = requestAnimationFrame(update);
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener('pointermove', (event) => {
      if (!shown) { x = event.clientX; y = event.clientY; } // appear under the cursor, not fly in
      schedule();
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', schedule);
    window.addEventListener('blur', schedule);
  }
  setupCursorGlow();

  // -------------------------------------------------------------------------
  // 3. Page transitions. The CSS (@view-transition) does the work; this only
  // shows the star-streak layer just before the old page is captured, so the
  // streaks get their own snapshot to fling outward. Navigation itself is
  // never intercepted.
  // -------------------------------------------------------------------------
  function setupWarp() {
    if (reduceMotion) return;
    const streaks = document.createElement('div');
    streaks.className = 'warp-streaks';
    streaks.setAttribute('aria-hidden', 'true');
    document.body.append(streaks);
    window.addEventListener('pageswap', (event) => {
      if (!event.viewTransition) return;
      root.classList.add('is-warping');
      event.viewTransition.finished.finally(() => root.classList.remove('is-warping'));
    });
    // Coming back through the back/forward cache: make sure the layer is gone.
    window.addEventListener('pageshow', () => root.classList.remove('is-warping'));
  }
  setupWarp();

  root.classList.add('motion-ready');
})();
