// Motion layer: scroll reveals, starfield depth, hero parallax, comet cursor
// and the hero entrance. Loaded after main.js, so content that main.js
// renders (portfolio sections, case study, project marquee) already exists here.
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
    '.what-card', '#project-marquee', '.marquee-cta', '.game-shell', '.cta-band',
    // About
    '.profile-photo', '.about-lead', '.about-text', '.about-intro .hero-social',
    '.skill-group', '.tools-line', '.cert-card', '.quest', '#education article', '#community article',
    // Portfolio
    '.work-filters', '.work-section-head', '.work-card',
    // Case study
    '.case-topbar', '.case-hero-copy > *', '.case-hero > .work-thumb', '.gallery-grid figure',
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
    // transitions (hover lifts, marquee drift) behave exactly as before.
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
  // 2c. Comet cursor: a small star at the pointer tip with a curving tail that
  // follows the mouse path and sheds sparkles. Over links, buttons, cards and
  // asteroids the star blooms into a small spinning galaxy; a click throws a
  // short burst of stars. The system cursor stays visible (a canvas is always
  // a frame or two behind the hardware cursor, so hiding it would make
  // clicking feel imprecise). Mouse only; nothing on touch or reduced motion.
  // -------------------------------------------------------------------------
  function setupCometCursor() {
    if (!finePointer || reduceMotion) return;
    if (document.querySelector('canvas.comet-cursor')) return; // never two

    const canvas = document.createElement('canvas');
    canvas.className = 'comet-cursor';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    const ctx = canvas.getContext('2d');

    // ---- Tuning ----
    const TAIL_LIFE_MIN = 0.16;   // s a path point stays in the tail when slow
    const TAIL_LIFE_MAX = 0.38;   // ...and when fast; the tail is gone within this after stopping
    const TAIL_WIDTH = 5;         // px at the head
    const STAR_SIZE = 30;         // px, the star sprite
    const GALAXY_SIZE = 66;       // px, the hover galaxy sprite (the visible disc is about 52 px)
    const MORPH_RATE = 7;         // star <-> galaxy speed (per second)
    const SPIN = 1.5;             // galaxy turns, radians per second
    const IDLE_STOP = 4000;       // ms without movement before the galaxy stops spinning
    const MAX_SPARKS = 140;
    const POINTS = 64;
    const HOVER = 'a[href], button, [role="button"], summary, select, label[for], .asteroid-hit, .what-card, .work-card, .cert-card, .marquee-card, .gallery-grid figure';
    const TEXT = 'input:not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="color"]):not([type="file"]), textarea, [contenteditable=""], [contenteditable="true"]';

    // Tail colours from the head back: cyan-blue, violet, then pink/magenta.
    const PALETTE = [];
    const STOPS = [[0, [125, 211, 252]], [0.4, [196, 181, 253]], [0.75, [232, 121, 249]], [1, [244, 114, 182]]];
    for (let i = 0; i < 32; i++) {
      const t = i / 31;
      let k = 0;
      while (k < STOPS.length - 2 && t > STOPS[k + 1][0]) k++;
      const [t0, c0] = STOPS[k];
      const [t1, c1] = STOPS[k + 1];
      const m = (t - t0) / (t1 - t0);
      PALETTE.push(`rgb(${c0.map((v, j) => Math.round(v + (c1[j] - v) * m)).join(' ')})`);
    }

    // ---- Sprites, drawn once ----
    function sprite(size, draw) {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      draw(c.getContext('2d'), size / 2);
      return c;
    }
    const star = sprite(96, (g, r) => {
      let grad = g.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, 'rgb(255 255 255 / 100%)');
      grad.addColorStop(0.08, 'rgb(255 255 255 / 95%)');
      grad.addColorStop(0.2, 'rgb(103 232 249 / 55%)');
      grad.addColorStop(0.5, 'rgb(103 232 249 / 12%)');
      grad.addColorStop(1, 'rgb(103 232 249 / 0%)');
      g.fillStyle = grad;
      g.fillRect(0, 0, r * 2, r * 2);
      // Four thin spikes.
      g.globalCompositeOperation = 'lighter';
      for (const [w, h] of [[r * 0.9, 1.6], [1.6, r * 0.9]]) {
        grad = g.createRadialGradient(r, r, 0, r, r, Math.max(w, h));
        grad.addColorStop(0, 'rgb(224 250 255 / 90%)');
        grad.addColorStop(1, 'rgb(103 232 249 / 0%)');
        g.fillStyle = grad;
        g.fillRect(r - w, r - h, w * 2, h * 2);
      }
    });
    const galaxy = sprite(160, (g, r) => {
      g.globalCompositeOperation = 'lighter';
      const dot = (x, y, size, colour, alpha) => {
        g.globalAlpha = alpha;
        g.fillStyle = colour;
        g.beginPath(); g.arc(x, y, size, 0, Math.PI * 2); g.fill();
      };
      // Soft halo of the disc.
      let grad = g.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, 'rgb(196 181 253 / 30%)');
      grad.addColorStop(0.55, 'rgb(103 232 249 / 8%)');
      grad.addColorStop(1, 'rgb(103 232 249 / 0%)');
      g.fillStyle = grad; g.fillRect(0, 0, r * 2, r * 2);
      // Two spiral arms of speckles: cyan near the core, violet further out.
      for (let arm = 0; arm < 2; arm++) {
        for (let i = 0; i < 260; i++) {
          const t = Math.random() ** 0.8;
          const angle = arm * Math.PI + t * Math.PI * 2.3;
          const radius = 8 + t * (r - 14);
          const spread = (2 + t * 9) * (Math.random() - 0.5) * 2;
          const x = r + Math.cos(angle) * radius + Math.cos(angle + 1.57) * spread;
          const y = r + Math.sin(angle) * radius + Math.sin(angle + 1.57) * spread;
          const colour = Math.random() < 0.55 - t * 0.35 ? '#67e8f9' : '#c4b5fd';
          dot(x, y, 0.7 + Math.random() * 1.5, colour, (1 - t * 0.6) * (0.5 + Math.random() * 0.5));
        }
      }
      // Scattered white stars.
      for (let i = 0; i < 70; i++) {
        const a = Math.random() * Math.PI * 2;
        const d = Math.random() ** 0.6 * (r - 6);
        dot(r + Math.cos(a) * d, r + Math.sin(a) * d, 0.4 + Math.random() * 0.8, '#ffffff', 0.3 + Math.random() * 0.6);
      }
      // Pink/magenta core.
      g.globalAlpha = 1;
      grad = g.createRadialGradient(r, r, 0, r, r, r * 0.34);
      grad.addColorStop(0, 'rgb(255 240 250 / 100%)');
      grad.addColorStop(0.25, 'rgb(240 171 252 / 85%)');
      grad.addColorStop(0.6, 'rgb(217 70 239 / 35%)');
      grad.addColorStop(1, 'rgb(217 70 239 / 0%)');
      g.fillStyle = grad; g.fillRect(0, 0, r * 2, r * 2);
    });
    const sparkle = sprite(16, (g, r) => {
      const grad = g.createRadialGradient(r, r, 0, r, r, r);
      grad.addColorStop(0, 'rgb(255 255 255 / 100%)');
      grad.addColorStop(0.3, 'rgb(255 255 255 / 50%)');
      grad.addColorStop(1, 'rgb(255 255 255 / 0%)');
      g.fillStyle = grad; g.fillRect(0, 0, r * 2, r * 2);
    });
    // Tinted copies of the sparkle, one per palette band, so drawing a
    // coloured sparkle is a single drawImage.
    const tints = [0, 10, 20, 31].map((index) => sprite(16, (g) => {
      g.drawImage(sparkle, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = PALETTE[index]; g.globalAlpha = 0.75; g.fillRect(0, 0, 16, 16);
    }));
    tints.push(sparkle); // index 4: plain white

    // ---- State, allocated once ----
    const px = new Float32Array(POINTS);
    const py = new Float32Array(POINTS);
    const pt = new Float64Array(POINTS);
    let head = -1; // index of the newest point
    let count = 0;
    const spark = {
      x: new Float32Array(MAX_SPARKS), y: new Float32Array(MAX_SPARKS),
      vx: new Float32Array(MAX_SPARKS), vy: new Float32Array(MAX_SPARKS),
      life: new Float32Array(MAX_SPARKS), max: new Float32Array(MAX_SPARKS),
      size: new Float32Array(MAX_SPARKS), tint: new Uint8Array(MAX_SPARKS), phase: new Float32Array(MAX_SPARKS),
    };
    let nextSpark = 0;
    let sparksAlive = 0;

    let width = 0; let height = 0; let dpr = 1;
    let x = -100; let y = -100;   // pointer, exactly as reported
    let inside = false;           // pointer is over the page
    let hoverTarget = 0;          // 1 over an interactive element
    let textTarget = false;       // over a text field: hide the effect
    let morph = 0;                // 0 star, 1 galaxy
    let presence = 0;             // fades the head in and out
    let speed = 0;                // smoothed px/s
    let spin = 0;
    let lastMove = 0;
    let lastFrame = 0;
    let frame = 0;
    let dragging = false;

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth; height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      schedule();
    }

    function addPoint(nx, ny, time) {
      if (count && Math.abs(nx - px[head]) + Math.abs(ny - py[head]) < 1.5) { pt[head] = time; return; }
      head = (head + 1) % POINTS;
      px[head] = nx; py[head] = ny; pt[head] = time;
      if (count < POINTS) count++;
    }

    function emit(sx, sy, vx, vy, life, size, tint) {
      const i = nextSpark;
      nextSpark = (nextSpark + 1) % MAX_SPARKS; // the pool is capped: the oldest is reused
      if (spark.life[i] <= 0) sparksAlive++;
      spark.x[i] = sx; spark.y[i] = sy; spark.vx[i] = vx; spark.vy[i] = vy;
      spark.life[i] = life; spark.max[i] = life; spark.size[i] = size; spark.tint[i] = tint;
      spark.phase[i] = Math.random() * 6.28;
    }

    function updateTarget(target) {
      const element = target instanceof Element ? target : null;
      textTarget = !!element?.closest(TEXT);
      hoverTarget = !textTarget && !dragging && element?.closest(HOVER) ? 1 : 0;
    }

    function onMove(event) {
      if (event.pointerType !== 'mouse') return;
      const now = performance.now();
      if (!inside) { count = 0; presence = 0; } // appear at the pointer, no streak from the last spot
      inside = true;
      dragging = root.classList.contains('asteroid-dragging');
      const events = event.getCoalescedEvents ? event.getCoalescedEvents() : null;
      if (events && events.length > 1) for (const e of events) addPoint(e.clientX, e.clientY, now);
      else addPoint(event.clientX, event.clientY, now);
      x = event.clientX; y = event.clientY;
      lastMove = now;
      updateTarget(event.target);
      schedule();
    }

    function burst(bx, by) {
      for (let i = 0; i < 12; i++) {
        const angle = (i / 12) * Math.PI * 2 + Math.random() * 0.4;
        const v = 50 + Math.random() * 90;
        emit(bx, by, Math.cos(angle) * v, Math.sin(angle) * v, 0.35 + Math.random() * 0.2, 0.7 + Math.random() * 0.6, i % 5);
      }
      schedule();
    }

    function reset() {
      count = 0; head = -1; speed = 0;
      for (let i = 0; i < MAX_SPARKS; i++) spark.life[i] = 0;
      sparksAlive = 0;
      inside = false; presence = 0; morph = 0;
      ctx.clearRect(0, 0, width, height);
    }

    function step(now) {
      frame = 0;
      const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000) || 0.016;
      lastFrame = now;

      // Speed from the newest stretch of path, smoothed.
      let moved = 0;
      if (count > 1) {
        const prev = (head - 1 + POINTS) % POINTS;
        const span = Math.max(0.008, (pt[head] - pt[prev]) / 1000);
        moved = now - lastMove < 60 ? Math.hypot(px[head] - px[prev], py[head] - py[prev]) / span : 0;
      }
      speed += (Math.min(moved, 4000) - speed) * Math.min(1, dt * 10);
      const energy = Math.min(1, speed / 1600);
      const tailLife = TAIL_LIFE_MIN + (TAIL_LIFE_MAX - TAIL_LIFE_MIN) * energy;

      const visibleTarget = inside && !textTarget ? 1 : 0;
      presence += (visibleTarget - presence) * Math.min(1, dt * 12);
      const morphTarget = hoverTarget && !dragging ? 1 : 0;
      morph += Math.sign(morphTarget - morph) * Math.min(Math.abs(morphTarget - morph), dt * MORPH_RATE);
      const idle = now - lastMove > IDLE_STOP;
      if (!idle) spin += dt * SPIN;

      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      // ---- Tail: walk from the head back through points younger than tailLife.
      let n = 0;
      if (count > 1 && presence > 0.02) {
        // How many points are still alive.
        for (let i = 0; i < count; i++) {
          const index = (head - i + POINTS) % POINTS;
          if ((now - pt[index]) / 1000 > tailLife) break;
          n = i + 1;
        }
        if (n > 1) {
          ctx.lineCap = 'butt'; // round caps overlap at the joins and add up into beads
          const brightness = (0.45 + 0.55 * energy) * presence;
          let ax = x; let ay = y; // start the tail exactly at the pointer
          let mx = x; let my = y;
          for (let i = 1; i < n; i++) {
            const index = (head - i + POINTS) % POINTS;
            const bx = px[index]; const by = py[index];
            const t = i / (n - 1);
            const age = Math.min(1, (now - pt[index]) / 1000 / tailLife);
            const fade = (1 - t) ** 0.65 * (1 - age * 0.5);
            const nx = (ax + bx) / 2; const ny = (ay + by) / 2;
            ctx.strokeStyle = PALETTE[Math.min(31, Math.round(t * 31))];
            ctx.beginPath();
            ctx.moveTo(mx, my);
            ctx.quadraticCurveTo(ax, ay, nx, ny);
            // Wide faint glow, then the bright thin core.
            ctx.globalAlpha = 0.32 * brightness * fade;
            ctx.lineWidth = TAIL_WIDTH * 3.4 * (1 - t * 0.6);
            ctx.stroke();
            ctx.globalAlpha = brightness * fade;
            ctx.lineWidth = Math.max(0.8, TAIL_WIDTH * (1 - t) ** 1.1);
            ctx.stroke();
            mx = nx; my = ny; ax = bx; ay = by;
          }
          // Shed sparkles along the front half of the tail, more when fast.
          let toEmit = Math.min(3, energy * 3.2 + (Math.random() < energy ? 1 : 0)) | 0;
          while (toEmit-- > 0) {
            const i = 1 + ((Math.random() * (n - 1) * 0.6) | 0);
            const index = (head - i + POINTS) % POINTS;
            const t = i / (n - 1);
            emit(px[index] + (Math.random() - 0.5) * 6, py[index] + (Math.random() - 0.5) * 6,
              (Math.random() - 0.5) * 40, (Math.random() - 0.5) * 40 + 8,
              0.45 + Math.random() * 0.45, 0.5 + Math.random() * 0.7, Math.random() < 0.3 ? 4 : Math.min(3, (t * 4) | 0));
          }
        }
      }

      // ---- Sparkles: drift, twinkle and fade.
      if (sparksAlive) {
        let alive = 0;
        const drain = visibleTarget ? dt : dt * 4; // clear out quickly over text fields
        for (let i = 0; i < MAX_SPARKS; i++) {
          if (spark.life[i] <= 0) continue;
          spark.life[i] -= drain;
          if (spark.life[i] <= 0) continue;
          alive++;
          spark.vx[i] *= 1 - dt * 2.2; spark.vy[i] *= 1 - dt * 2.2;
          spark.x[i] += spark.vx[i] * dt; spark.y[i] += spark.vy[i] * dt;
          const life = spark.life[i] / spark.max[i];
          ctx.globalAlpha = life * (0.55 + 0.45 * Math.sin(now * 0.02 + spark.phase[i]));
          const size = 7 * spark.size[i];
          ctx.drawImage(tints[spark.tint[i]], spark.x[i] - size / 2, spark.y[i] - size / 2, size, size);
        }
        sparksAlive = alive;
      }

      // ---- Head: the star, blooming into the galaxy on hover.
      if (presence > 0.02) {
        const eased = morph * morph * (3 - 2 * morph);
        if (eased < 0.99) {
          const size = STAR_SIZE * (1 + energy * 0.25) * (1 - eased * 0.5);
          ctx.globalAlpha = presence * (1 - eased);
          ctx.drawImage(star, x - size / 2, y - size / 2, size, size);
        }
        if (eased > 0.01) {
          const size = GALAXY_SIZE * (0.35 + 0.65 * eased);
          ctx.globalAlpha = presence * eased;
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(-0.45);
          ctx.scale(1, 0.62);           // tilted disc
          ctx.rotate(spin);
          ctx.drawImage(galaxy, -size / 2, -size / 2, size, size);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      // Keep going while anything is still changing; otherwise stop and leave
      // the last frame (the resting star) on the canvas.
      const busy = n > 1 || sparksAlive > 0
        || Math.abs(presence - visibleTarget) > 0.01 || Math.abs(morph - morphTarget) > 0.001
        || (morph > 0.01 && !idle) || speed > 5;
      if (busy && !document.hidden) frame = requestAnimationFrame(step);
      else lastFrame = 0;
    }

    function schedule() {
      if (!frame && !document.hidden) frame = requestAnimationFrame(step);
    }

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', (event) => {
      if (event.pointerType !== 'mouse' || event.button !== 0) return;
      updateTarget(event.target);
      if (!textTarget) burst(event.clientX, event.clientY);
    }, { passive: true });
    // Dragging an asteroid: show the plain star so the throw reads as a comet.
    window.addEventListener('pointerup', () => { dragging = false; schedule(); }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { inside = false; schedule(); });
    window.addEventListener('blur', () => { inside = false; schedule(); });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { cancelAnimationFrame(frame); frame = 0; reset(); }
    });
    // Leaving the page: clear it so no trail is caught in the transition, and
    // start clean if the page comes back from the back/forward cache.
    window.addEventListener('pageswap', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', (event) => { if (event.persisted) reset(); });
    resize();
  }
  setupCometCursor();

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
