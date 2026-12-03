// Interactive asteroids in the Home hero.
//
// - Asteroids drift, spin and wrap around the hero edges.
// - Click/tap one: it breaks into 2-3 fragments; small fragments turn to dust.
// - Drag one (mouse or touch) and let go: it keeps the throw velocity, then
//   eases back to its drifting speed.
// - Throw one at the name: it shakes and flashes; after 3 hits the letters
//   break apart and bob, further hits spread them a little more (limited, no
//   overlaps, never outside the hero). They reassemble after 12 s without
//   hits, or straight away on a double-click.
//
// Rendering is one canvas; pointer input goes through one small round hit
// element per asteroid, so buttons, links and page scrolling elsewhere in the
// hero work as normal.
(() => {
  const hero = document.querySelector('.hero');
  const title = document.getElementById('hero-title');
  const nameEl = title?.querySelector('.hero-name');
  const copy = hero?.querySelector('.hero-copy');
  if (!hero || !title || !nameEl || !copy) return;

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const NAME = nameEl.textContent;
  title.setAttribute('aria-label', NAME);

  // ---- Tuning --------------------------------------------------------------
  const LIGHT = { x: -0.6, y: -0.8 };          // light comes from the upper left
  const RELAX_RATE = 0.55;                     // how fast throws ease back to drift (1/s)
  const MAX_THROW = 1900;                      // px/s
  const HIT_SPEED = 240;                       // px/s needed to count as a hit on the name
  const HITS_TO_BREAK = 3;
  const REASSEMBLE_AFTER = 12000;              // ms without hits
  const FLASH_GAP = 420;                       // ms; keeps flashes under 3 per second
  const RESPAWN_EVERY = 3500;                  // ms
  const EDGE_MARGIN = 28;                      // px the letters keep from the hero edges
  const CLEARANCE = 24;                        // px new asteroids keep from text, buttons, HUD and nav
  // What a new asteroid must not appear on top of.
  const CONTENT = '.hero-group > *, .hero-hands, .hud-block, .hero-credit, .hero-sector';

  // ---- Layer setup ---------------------------------------------------------
  const field = document.createElement('div');
  field.className = 'asteroid-field';
  field.setAttribute('aria-hidden', 'true');
  const canvas = document.createElement('canvas');
  field.append(canvas);
  hero.append(field);
  const ctx = canvas.getContext('2d');

  let W = 0;
  let H = 0;
  let dpr = 1;
  let heroRect = hero.getBoundingClientRect();
  let blockers = [];          // hero buttons/links, in hero coordinates
  let lastBlockerRead = 0;
  let nameShield = null;      // the name's box: drifting asteroids steer round it
  const asteroids = [];
  const particles = [];
  let drag = null;
  let lastSpawn = 0;

  const random = (min, max) => min + Math.random() * (max - min);
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function targetCount() {
    if (W < 420) return 3;
    if (W < 640) return 4;
    if (W < 1000) return 5;
    if (W < 1400) return 6;
    return 7;
  }
  function baseRadius() { return W < 640 ? random(19, 27) : random(27, 42); }

  // ---- Asteroid creation ---------------------------------------------------
  function makeShape(r) {
    const count = Math.round(random(10, 15));
    const stretch = random(0.78, 1); // slightly potato-shaped, not round
    const points = [];
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + random(-0.2, 0.2);
      const radius = r * random(0.7, 1.08);
      points.push([Math.cos(angle) * radius, Math.sin(angle) * radius * stretch]);
    }
    // Mix rounded stretches with chipped, straight facets: rocky, not blobby.
    const path = new Path2D();
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const start = mid(points[count - 1], points[0]);
    path.moveTo(start[0], start[1]);
    for (let i = 0; i < count; i++) {
      const next = mid(points[i], points[(i + 1) % count]);
      if (Math.random() < 0.45) {
        path.lineTo(points[i][0], points[i][1]);
        path.lineTo(next[0], next[1]);
      } else {
        path.quadraticCurveTo(points[i][0], points[i][1], next[0], next[1]);
      }
    }
    path.closePath();
    // Fine surface grain: light and dark flecks that turn with the rock.
    const grain = Array.from({ length: Math.round(r * 0.7) }, () => {
      const angle = random(0, Math.PI * 2);
      const distance = Math.sqrt(Math.random()) * r * 0.85;
      return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, size: random(0.6, 1.7), light: Math.random() < 0.4 };
    });
    const craters = Array.from({ length: Math.round(random(3, r > 20 ? 7 : 4)) }, (_, index) => {
      const angle = random(0, Math.PI * 2);
      const distance = random(0.1, 0.62) * r;
      // One or two larger craters, the rest small pits.
      const size = index < 2 ? random(0.14, 0.24) : random(0.05, 0.11);
      return { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, r: r * size };
    });
    return { path, craters, grain };
  }

  function makeGlow(r) {
    const size = Math.ceil(r * 1.8);
    const sprite = document.createElement('canvas');
    sprite.width = sprite.height = Math.ceil(size * 2 * dpr);
    const g = sprite.getContext('2d');
    g.scale(dpr, dpr);
    const gradient = g.createRadialGradient(size, size, r * 0.85, size, size, size);
    gradient.addColorStop(0, 'rgba(103, 232, 249, 0.09)');
    gradient.addColorStop(0.5, 'rgba(196, 181, 253, 0.04)');
    gradient.addColorStop(1, 'rgba(196, 181, 253, 0)');
    g.fillStyle = gradient;
    g.fillRect(0, 0, size * 2, size * 2);
    return { sprite, size };
  }

  function createAsteroid(x, y, r, tier, vx, vy) {
    const speed = random(10, 24);
    const heading = random(0, Math.PI * 2);
    const drift = { x: Math.cos(heading) * speed, y: Math.sin(heading) * speed };
    const spin = random(-0.35, 0.35);
    const asteroid = {
      x, y, r, tier,
      vx: vx ?? drift.x, vy: vy ?? drift.y, drift,
      angle: random(0, Math.PI * 2), spin, baseSpin: spin,
      alpha: 0, thrown: false, canHit: false, hitCooldown: 0,
      ...makeShape(r), glow: makeGlow(r),
      hit: null, hitOff: null,
    };
    if (!reduceMotion) attachHitArea(asteroid);
    asteroids.push(asteroid);
    return asteroid;
  }

  function spawnFromEdge() {
    const r = baseRadius();
    const side = Math.floor(random(0, 4));
    const pad = r * 1.7;
    const x = side === 0 ? -pad : side === 1 ? W + pad : random(0, W);
    const y = side === 2 ? -pad : side === 3 ? H + pad : random(0, H);
    // Aim roughly across the hero.
    const tx = random(W * 0.2, W * 0.8);
    const ty = random(visibleHeight() * 0.15, visibleHeight() * 0.85);
    const length = Math.hypot(tx - x, ty - y) || 1;
    const speed = random(16, 30);
    const asteroid = createAsteroid(x, y, r, 3, ((tx - x) / length) * speed, ((ty - y) / length) * speed);
    asteroid.drift = { x: asteroid.vx, y: asteroid.vy };
    asteroid.alpha = 1;
  }

  // The part of the hero on screen at load (on phones the hero is taller
  // than the viewport): start and aim asteroids there so they are seen.
  function visibleHeight() {
    return clamp(window.innerHeight - Math.max(0, heroRect.top), 200, H);
  }

  // Boxes (hero coordinates) of the text, buttons, HUD labels and the nav.
  function contentBoxes() {
    const elements = [...hero.querySelectorAll(CONTENT), document.querySelector('.site-nav')];
    return elements
      .filter((element) => element && element.getClientRects().length)
      .map((element) => relativeRect(element.getBoundingClientRect()))
      .filter((box) => box.right > box.left && box.bottom > box.top);
  }

  function seed() {
    // Only in open space, CLEARANCE px from any content. If the hero has no
    // room left, leave the slot empty (respawns drift in from the edges).
    const keepOut = contentBoxes();
    const bottom = visibleHeight();
    const placed = [];
    for (let i = 0; i < targetCount(); i++) {
      const r = baseRadius();
      const reach = r * 1.1 + CLEARANCE; // the drawn rock (rough edge included) plus the clearance
      for (let attempt = 0; attempt < 120; attempt++) {
        // The part on screen first; then (phones) the rest of the hero.
        const x = random(r, W - r);
        const y = random(r, (attempt < 60 ? bottom : H) - r);
        if (keepOut.some((box) => circleHitsRect(x, y, reach, box))) continue;
        if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < p.r + r + 12)) continue;
        createAsteroid(x, y, r, 3);
        placed.push({ x, y, r });
        break;
      }
    }
  }

  // A drifting (not thrown or dragged) asteroid that reaches the name turns
  // away from it, so only a deliberate throw ever covers the letters.
  function steerOffName(a) {
    if (!nameShield || a.thrown) return;
    const reach = a.r * 1.1 + 6;
    const contact = circleHitsRect(a.x, a.y, reach, nameShield);
    if (!contact) return;
    let nx = a.x - contact.cx;
    let ny = a.y - contact.cy;
    const length = Math.hypot(nx, ny);
    if (length < 0.001) {
      // Centre inside the box: leave by the nearest side.
      const box = nameShield;
      const exits = [[a.x - box.left, -1, 0], [box.right - a.x, 1, 0], [a.y - box.top, 0, -1], [box.bottom - a.y, 0, 1]];
      exits.sort((p, q) => p[0] - q[0]);
      [, nx, ny] = exits[0];
    } else {
      nx /= length; ny /= length;
    }
    a.x = contact.cx + nx * reach;
    a.y = contact.cy + ny * reach;
    const reflect = (v) => {
      const along = v.x * nx + v.y * ny;
      if (along < 0) { v.x -= 2 * along * nx; v.y -= 2 * along * ny; }
    };
    const velocity = { x: a.vx, y: a.vy };
    reflect(velocity);
    a.vx = velocity.x; a.vy = velocity.y;
    reflect(a.drift);
  }

  // ---- Hit areas (the only parts of the field that take the pointer) ------
  function attachHitArea(asteroid) {
    const hit = document.createElement('div');
    hit.className = 'asteroid-hit';
    const size = Math.max(40, asteroid.r * 2.1);
    hit.style.width = hit.style.height = `${size}px`;
    asteroid.hitSize = size;
    hit.addEventListener('pointerdown', (event) => startDrag(event, asteroid));
    hit.addEventListener('pointermove', moveDrag);
    hit.addEventListener('pointerup', endDrag);
    hit.addEventListener('pointercancel', endDrag);
    hit.addEventListener('lostpointercapture', endDrag);
    hit.addEventListener('dragstart', (event) => event.preventDefault());
    field.append(hit);
    asteroid.hit = hit;
  }

  function removeAsteroid(asteroid) {
    asteroid.hit?.remove();
    const index = asteroids.indexOf(asteroid);
    if (index >= 0) asteroids.splice(index, 1);
  }

  // ---- Dragging and throwing -----------------------------------------------
  function startDrag(event, asteroid) {
    if (drag || event.button > 0) return;
    event.preventDefault();
    asteroid.hit.setPointerCapture(event.pointerId);
    const px = event.clientX - heroRect.left;
    const py = event.clientY - heroRect.top;
    drag = {
      asteroid, id: event.pointerId,
      offsetX: asteroid.x - px, offsetY: asteroid.y - py,
      startX: event.clientX, startY: event.clientY, startTime: performance.now(),
      clientX: event.clientX, clientY: event.clientY,
      samples: [{ x: px, y: py, t: performance.now() }], moved: 0,
    };
    asteroid.thrown = true;
    asteroid.canHit = true;
    document.documentElement.classList.add('asteroid-dragging');
    dismissHint();
  }

  function moveDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    drag.clientX = event.clientX;
    drag.clientY = event.clientY;
    drag.moved = Math.max(drag.moved, Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY));
  }

  function endDrag(event) {
    if (!drag || event.pointerId !== drag.id) return;
    const { asteroid } = drag;
    const quick = performance.now() - drag.startTime < 350;
    if (event.type === 'pointerup' && drag.moved < 7 && quick) {
      breakAsteroid(asteroid);
    } else {
      // Throw velocity from the last ~90 ms of movement.
      const now = performance.now();
      const recent = drag.samples.filter((sample) => now - sample.t < 90);
      const first = recent[0] || drag.samples[drag.samples.length - 1];
      const lastSample = drag.samples[drag.samples.length - 1];
      const seconds = Math.max(0.016, (lastSample.t - first.t) / 1000);
      let vx = (lastSample.x - first.x) / seconds;
      let vy = (lastSample.y - first.y) / seconds;
      const speed = Math.hypot(vx, vy);
      if (speed > MAX_THROW) { vx *= MAX_THROW / speed; vy *= MAX_THROW / speed; }
      if (now - lastSample.t > 120) { vx = asteroid.drift.x; vy = asteroid.drift.y; } // held still before letting go
      asteroid.vx = vx;
      asteroid.vy = vy;
      asteroid.spin = asteroid.baseSpin + clamp((vx * 0.004), -4, 4);
    }
    drag = null;
    document.documentElement.classList.remove('asteroid-dragging');
  }

  // ---- Breaking --------------------------------------------------------------
  function burst(x, y, count, kind, baseVx = 0, baseVy = 0) {
    for (let i = 0; i < count; i++) {
      const angle = random(0, Math.PI * 2);
      const speed = kind === 'spark' ? random(60, 260) : random(15, 90);
      const life = kind === 'spark' ? random(0.35, 0.75) : random(0.7, 1.4);
      particles.push({
        x, y, kind, life, max: life,
        vx: Math.cos(angle) * speed + baseVx * 0.3,
        vy: Math.sin(angle) * speed + baseVy * 0.3,
        size: kind === 'spark' ? random(1.2, 2.6) : random(1, 2.4),
        colour: kind === 'spark' ? (Math.random() < 0.5 ? '#67e8f9' : Math.random() < 0.5 ? '#a5f3fc' : '#c4b5fd') : (Math.random() < 0.5 ? '#94a3b8' : '#a78bfa'),
      });
    }
    if (particles.length > 260) particles.splice(0, particles.length - 260);
  }

  function breakAsteroid(asteroid) {
    removeAsteroid(asteroid);
    if (asteroid.tier <= 1) {
      burst(asteroid.x, asteroid.y, 26, 'dust', asteroid.vx, asteroid.vy);
      burst(asteroid.x, asteroid.y, 8, 'spark', asteroid.vx, asteroid.vy);
      return;
    }
    burst(asteroid.x, asteroid.y, 18, 'spark', asteroid.vx, asteroid.vy);
    burst(asteroid.x, asteroid.y, 10, 'dust', asteroid.vx, asteroid.vy);
    const pieces = asteroid.tier === 3 ? (Math.random() < 0.5 ? 2 : 3) : 2;
    const offset = random(0, Math.PI * 2);
    for (let i = 0; i < pieces; i++) {
      const angle = offset + (i / pieces) * Math.PI * 2;
      const r = asteroid.r * (pieces === 3 ? random(0.5, 0.58) : random(0.58, 0.66));
      const speed = random(70, 130);
      const fragment = createAsteroid(
        asteroid.x + Math.cos(angle) * r * 0.7, asteroid.y + Math.sin(angle) * r * 0.7, r, asteroid.tier - 1,
        asteroid.vx * 0.5 + Math.cos(angle) * speed, asteroid.vy * 0.5 + Math.sin(angle) * speed,
      );
      fragment.alpha = 1;
      fragment.spin = random(-1.6, 1.6);
    }
    lastSpawn = performance.now(); // give the player a moment before new ones arrive
  }

  // ---- The name --------------------------------------------------------------
  const name = { hits: 0, broken: false, level: 0, letters: [], jitter: [], lastHit: 0, lastFlash: 0, timer: 0, restoreTimer: 0 };

  function flashName() {
    const now = performance.now();
    if (now - name.lastFlash < FLASH_GAP) return;
    name.lastFlash = now;
    nameEl.animate([
      { transform: 'translateX(0)', filter: 'drop-shadow(0 0 0 rgba(103,232,249,0)) brightness(1)' },
      { transform: 'translateX(-6px) rotate(-.6deg)', filter: 'drop-shadow(0 0 16px rgba(103,232,249,.85)) brightness(1.3)', offset: 0.2 },
      { transform: 'translateX(5px) rotate(.5deg)', offset: 0.42 },
      { transform: 'translateX(-3px)', offset: 0.64 },
      { transform: 'translateX(2px)', offset: 0.82 },
      { transform: 'translateX(0)', filter: 'drop-shadow(0 0 0 rgba(103,232,249,0)) brightness(1)' },
    ], { duration: 420, easing: 'ease-out' });
  }

  // The name's gradient (see .hero-name in styles.css): white, then #a5f3fc
  // at 45%, then #c4b5fd. Returns the colour at position t (0 to 1).
  const NAME_STOPS = [[0, [255, 255, 255]], [0.45, [165, 243, 252]], [1, [196, 181, 253]]];
  function gradientColour(t) {
    t = clamp(t, 0, 1);
    let i = 0;
    while (i < NAME_STOPS.length - 2 && t > NAME_STOPS[i + 1][0]) i++;
    const [t0, from] = NAME_STOPS[i];
    const [t1, to] = NAME_STOPS[i + 1];
    const k = (t - t0) / (t1 - t0);
    return `rgb(${from.map((value, c) => Math.round(value + (to[c] - value) * k)).join(' ')})`;
  }

  function splitName() {
    window.clearTimeout(name.restoreTimer);
    const box = nameEl.getBoundingClientRect();
    nameEl.textContent = '';
    name.letters = [...NAME].map((character) => {
      const letter = document.createElement('span');
      letter.className = 'name-letter';
      letter.textContent = character;
      nameEl.append(letter);
      return letter;
    });
    nameEl.classList.add('is-broken');
    title.classList.add('name-is-broken');
    name.letters.forEach((letter, index) => {
      // Each letter takes one solid colour from the name's gradient, picked at
      // the letter's centre, so the broken name still reads as one gradient.
      const centre = letter.offsetLeft - nameEl.offsetLeft + letter.offsetWidth / 2;
      letter.style.color = gradientColour(centre / box.width);
      letter.style.setProperty('--bob-delay', `${(-index * 0.37).toFixed(2)}s`);
    });
    name.jitter = name.letters.map(() => ({ y: random(-1, 1), rotate: random(-1, 1) }));
    name.broken = true;
  }

  // Lay the letters out for the current spread level. Letters only move apart
  // from their neighbours, so they never overlap, and the whole word is
  // shifted so it stays inside the hero.
  function layoutLetters() {
    const count = name.letters.length;
    const centre = (count - 1) / 2;
    const fontSize = parseFloat(getComputedStyle(title).fontSize);
    const gap = fontSize * 0.09;
    const box = nameEl.getBoundingClientRect();
    const room = (box.left - heroRect.left - EDGE_MARGIN) + (heroRect.right - box.right - EDGE_MARGIN);
    const maxLevel = Math.max(0, Math.min(5, room / ((count - 1) * gap)));
    const level = Math.min(name.level, maxLevel);
    const half = centre * level * gap;
    // Shift right if the left side has less room than the spread needs.
    const roomLeft = box.left - heroRect.left - EDGE_MARGIN;
    const shift = Math.max(0, half - roomLeft);
    const strength = Math.min(1, level);
    name.letters.forEach((letter, index) => {
      const x = (index - centre) * level * gap + shift;
      const y = name.jitter[index].y * (4 + level * 3) * strength;
      const rotate = clamp(name.jitter[index].rotate * (3 + level * 1.5), -9, 9) * strength;
      letter.style.transform = level > 0 ? `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) rotate(${rotate.toFixed(1)}deg)` : '';
    });
  }

  function reassemble() {
    window.clearTimeout(name.timer);
    if (!name.broken) return;
    name.level = 0;
    name.hits = 0;
    nameEl.classList.remove('is-scattered');
    nameEl.classList.add('is-reassembling');
    layoutLetters();
    window.clearTimeout(name.restoreTimer);
    name.restoreTimer = window.setTimeout(() => {
      nameEl.textContent = NAME;
      nameEl.classList.remove('is-broken', 'is-reassembling');
      title.classList.remove('name-is-broken');
      name.letters = [];
      name.broken = false;
    }, 1150);
  }

  function hitName() {
    name.hits += 1;
    flashName();
    window.clearTimeout(name.timer);
    name.timer = window.setTimeout(reassemble, REASSEMBLE_AFTER);
    if (name.hits < HITS_TO_BREAK) return;
    if (!name.broken || nameEl.classList.contains('is-reassembling')) {
      if (!name.broken) splitName();
      nameEl.classList.remove('is-reassembling');
      window.clearTimeout(name.restoreTimer);
    }
    name.level = Math.min(5, name.level + 1);
    nameEl.classList.add('is-scattered');
    layoutLetters();
  }

  title.addEventListener('dblclick', () => {
    if (!name.broken) return;
    window.getSelection()?.removeAllRanges();
    reassemble();
  });

  // Boxes to test asteroid hits against: the whole name, or each letter.
  function nameBoxes() {
    const elements = name.broken ? name.letters.filter((letter) => letter.textContent.trim()) : [nameEl];
    return elements.map((element) => relativeRect(element.getBoundingClientRect()));
  }

  // ---- Geometry helpers ------------------------------------------------------
  function relativeRect(rect) {
    return { left: rect.left - heroRect.left, top: rect.top - heroRect.top, right: rect.right - heroRect.left, bottom: rect.bottom - heroRect.top };
  }
  function circleHitsRect(x, y, r, rect) {
    const cx = clamp(x, rect.left, rect.right);
    const cy = clamp(y, rect.top, rect.bottom);
    return Math.hypot(x - cx, y - cy) < r ? { cx, cy } : null;
  }

  // ---- Hint -----------------------------------------------------------------
  let hint = null;
  if (!reduceMotion && !sessionStorage.getItem('asteroid-hint-dismissed')) {
    hint = document.createElement('p');
    hint.className = 'asteroid-hint';
    hint.setAttribute('aria-hidden', 'true');
    hint.innerHTML = 'Psst&hellip; try throwing an asteroid at my name <span>&#9732;</span>';
    (copy.querySelector('.hero-left') || copy).append(hint);
  }
  function dismissHint() {
    if (!hint) return;
    const node = hint;
    hint = null;
    sessionStorage.setItem('asteroid-hint-dismissed', '1');
    node.classList.add('is-dismissed');
    window.setTimeout(() => node.remove(), 700);
  }

  // ---- Simulation --------------------------------------------------------------
  function step(dt, now) {
    // Reads first (layout), then physics, then writes.
    heroRect = hero.getBoundingClientRect();
    if (now - lastBlockerRead > 400) {
      lastBlockerRead = now;
      blockers = [...hero.querySelectorAll('a, button')].map((element) => relativeRect(element.getBoundingClientRect()));
      const parts = nameBoxes();
      nameShield = parts.length ? {
        left: Math.min(...parts.map((b) => b.left)), top: Math.min(...parts.map((b) => b.top)),
        right: Math.max(...parts.map((b) => b.right)), bottom: Math.max(...parts.map((b) => b.bottom)),
      } : null;
    }
    const fast = asteroids.some((a) => a.thrown && Math.hypot(a.vx, a.vy) > HIT_SPEED) || drag;
    const boxes = fast ? nameBoxes() : null;

    // Dragged asteroid follows the pointer.
    if (drag) {
      const a = drag.asteroid;
      const px = drag.clientX - heroRect.left;
      const py = drag.clientY - heroRect.top;
      const nx = clamp(px + drag.offsetX, a.r * 0.5, W - a.r * 0.5);
      const ny = clamp(py + drag.offsetY, a.r * 0.5, H - a.r * 0.5);
      a.vx = (nx - a.x) / Math.max(dt, 0.001);
      a.vy = (ny - a.y) / Math.max(dt, 0.001);
      a.x = nx;
      a.y = ny;
      drag.samples.push({ x: px, y: py, t: now });
      while (drag.samples.length > 2 && now - drag.samples[0].t > 140) drag.samples.shift();
    }

    const relax = 1 - Math.exp(-dt * RELAX_RATE);
    for (const a of asteroids) {
      if (a.alpha < 1) a.alpha = Math.min(1, a.alpha + dt * 1.6);
      a.hitCooldown = Math.max(0, a.hitCooldown - dt);
      a.angle += a.spin * dt;
      a.spin += (a.baseSpin - a.spin) * relax;
      if (drag?.asteroid === a) continue;
      a.vx += (a.drift.x - a.vx) * relax;
      a.vy += (a.drift.y - a.vy) * relax;
      a.x += a.vx * dt;
      a.y += a.vy * dt;
      if (a.thrown && Math.hypot(a.vx, a.vy) < Math.hypot(a.drift.x, a.drift.y) * 1.6) a.thrown = false;
      steerOffName(a);
      // Wrap around the edges once fully out of view.
      const pad = a.r * 1.8;
      if (a.x < -pad) a.x = W + pad; else if (a.x > W + pad) a.x = -pad;
      if (a.y < -pad) a.y = H + pad; else if (a.y > H + pad) a.y = -pad;
    }

    // Asteroids bump into each other (a dragged one pushes the rest aside).
    for (let i = 0; i < asteroids.length; i++) {
      for (let j = i + 1; j < asteroids.length; j++) {
        const a = asteroids[i];
        const b = asteroids[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const min = (a.r + b.r) * 0.88;
        const distance = Math.hypot(dx, dy);
        if (distance >= min || distance === 0) continue;
        const nx = dx / distance;
        const ny = dy / distance;
        const aFixed = drag?.asteroid === a;
        const bFixed = drag?.asteroid === b;
        const ma = aFixed ? 1e6 : a.r * a.r;
        const mb = bFixed ? 1e6 : b.r * b.r;
        const overlap = min - distance;
        if (!aFixed) { a.x -= nx * overlap * (mb / (ma + mb)); a.y -= ny * overlap * (mb / (ma + mb)); }
        if (!bFixed) { b.x += nx * overlap * (ma / (ma + mb)); b.y += ny * overlap * (ma / (ma + mb)); }
        const relative = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (relative <= 0) continue;
        const impulse = (1.7 * relative) / (1 / ma + 1 / mb);
        if (!aFixed) { a.vx -= (impulse / ma) * nx; a.vy -= (impulse / ma) * ny; }
        if (!bFixed) { b.vx += (impulse / mb) * nx; b.vy += (impulse / mb) * ny; }
        if (Math.abs(relative) > 200) {
          // A hard knock sends the rocks flying, but only a rock the visitor
          // grabbed counts as a hit on the name.
          if (!aFixed) a.thrown = true;
          if (!bFixed) b.thrown = true;
          burst((a.x + b.x) / 2, (a.y + b.y) / 2, 4, 'spark');
        }
      }
    }

    // Thrown or dragged asteroids hitting the name.
    if (boxes) {
      for (const a of asteroids) {
        const isDragged = drag?.asteroid === a;
        // A held rock re-arms once it is clear of the name, so each new
        // swipe into the letters counts without letting go.
        if (isDragged && !a.canHit && !boxes.some((box) => circleHitsRect(a.x, a.y, a.r * 0.8, box))) a.canHit = true;
        if (!a.canHit || !(a.thrown || isDragged) || a.hitCooldown > 0 || Math.hypot(a.vx, a.vy) < HIT_SPEED) continue;
        for (const box of boxes) {
          const contact = circleHitsRect(a.x, a.y, a.r * 0.8, box);
          if (!contact) continue;
          a.hitCooldown = 0.6;
          a.canHit = false; // one hit per throw, or per swipe while held
          burst(contact.cx, contact.cy, 7, 'spark', a.vx * 0.2, a.vy * 0.2);
          if (!isDragged) {
            // Bounce off the letters.
            let nx = a.x - contact.cx;
            let ny = a.y - contact.cy;
            const length = Math.hypot(nx, ny) || 1;
            nx /= length; ny /= length;
            if (nx === 0 && ny === 0) ny = -1;
            const along = a.vx * nx + a.vy * ny;
            if (along < 0) { a.vx = (a.vx - 2 * along * nx) * 0.55; a.vy = (a.vy - 2 * along * ny) * 0.55; }
            a.x = contact.cx + nx * a.r * 0.82;
            a.y = contact.cy + ny * a.r * 0.82;
          }
          hitName();
          break;
        }
      }
    }

    // Particles.
    const damping = Math.exp(-dt * 2.2);
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles.splice(i, 1); continue; }
      p.vx *= damping; p.vy *= damping;
      p.x += p.vx * dt; p.y += p.vy * dt;
    }

    // Keep the hero populated.
    if (asteroids.length < targetCount() && now - lastSpawn > RESPAWN_EVERY) {
      lastSpawn = now;
      spawnFromEdge();
    }
  }

  // ---- Drawing -----------------------------------------------------------------
  function drawAsteroid(a) {
    const r = a.r;
    ctx.save();
    ctx.globalAlpha = a.alpha;
    ctx.translate(a.x, a.y);
    ctx.drawImage(a.glow.sprite, -a.glow.size, -a.glow.size, a.glow.size * 2, a.glow.size * 2);
    ctx.rotate(a.angle);
    // Light direction in the asteroid's own (rotated) space, so the lit side
    // stays on the upper left however the rock turns.
    const cos = Math.cos(-a.angle);
    const sin = Math.sin(-a.angle);
    const lx = LIGHT.x * cos - LIGHT.y * sin;
    const ly = LIGHT.x * sin + LIGHT.y * cos;
    const body = ctx.createRadialGradient(lx * r * 0.62, ly * r * 0.62, r * 0.04, lx * r * 0.45, ly * r * 0.45, r * 1.75);
    body.addColorStop(0, '#e6edf5');
    body.addColorStop(0.14, '#a3a9c2');
    body.addColorStop(0.36, '#5e6382');
    body.addColorStop(0.62, '#2b2e48');
    body.addColorStop(1, '#090b1a');
    ctx.fillStyle = body;
    ctx.fill(a.path);

    ctx.save();
    ctx.clip(a.path);
    const lightAngle = Math.atan2(ly, lx);
    for (const fleck of a.grain) {
      ctx.fillStyle = fleck.light ? 'rgba(226, 232, 240, 0.22)' : 'rgba(6, 8, 24, 0.35)';
      ctx.fillRect(fleck.x, fleck.y, fleck.size, fleck.size);
    }
    for (const crater of a.craters) {
      ctx.beginPath();
      ctx.arc(crater.x, crater.y, crater.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(14, 16, 40, 0.3)';
      ctx.fill();
      // The rim nearest the light throws a crescent of shadow into the crater.
      ctx.beginPath();
      ctx.arc(crater.x, crater.y, crater.r, lightAngle - 1.5, lightAngle + 1.5);
      ctx.arc(crater.x - lx * crater.r * 0.35, crater.y - ly * crater.r * 0.35, crater.r * 0.8, lightAngle + 1.3, lightAngle - 1.3, true);
      ctx.closePath();
      ctx.fillStyle = 'rgba(4, 6, 20, 0.5)';
      ctx.fill();
      // The crater wall facing the light catches it (the far side).
      ctx.beginPath();
      ctx.arc(crater.x, crater.y, crater.r * 0.92, lightAngle + Math.PI - 1.05, lightAngle + Math.PI + 1.05);
      ctx.strokeStyle = 'rgba(207, 250, 254, 0.32)';
      ctx.lineWidth = Math.max(0.7, crater.r * 0.18);
      ctx.stroke();
    }
    // Night side.
    const shade = ctx.createLinearGradient(lx * r, ly * r, -lx * r, -ly * r);
    shade.addColorStop(0, 'rgba(2, 6, 23, 0)');
    shade.addColorStop(0.4, 'rgba(2, 6, 23, 0.12)');
    shade.addColorStop(0.75, 'rgba(2, 6, 23, 0.6)');
    shade.addColorStop(1, 'rgba(2, 6, 23, 0.88)');
    ctx.fillStyle = shade;
    ctx.fillRect(-r * 1.2, -r * 1.2, r * 2.4, r * 2.4);
    ctx.restore();

    // Cyan rim light on the lit edge.
    const rim = ctx.createLinearGradient(lx * r, ly * r, 0, 0);
    rim.addColorStop(0, 'rgba(165, 243, 252, 0.85)');
    rim.addColorStop(0.55, 'rgba(165, 243, 252, 0.15)');
    rim.addColorStop(1, 'rgba(165, 243, 252, 0)');
    ctx.strokeStyle = rim;
    ctx.lineWidth = 1.3;
    ctx.stroke(a.path);
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    for (const a of asteroids) drawAsteroid(a);
    if (particles.length) {
      for (const p of particles) {
        const fade = p.life / p.max;
        ctx.globalCompositeOperation = p.kind === 'spark' ? 'lighter' : 'source-over';
        ctx.globalAlpha = p.kind === 'spark' ? fade : fade * 0.7;
        ctx.fillStyle = p.colour;
        ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
    }
  }

  // Move the hit areas with their asteroids. A hit area that floats over a
  // hero button or link switches off, so it never blocks a click.
  function placeHitAreas() {
    for (const a of asteroids) {
      if (!a.hit) continue;
      const half = a.hitSize / 2;
      a.hit.style.transform = `translate3d(${(a.x - half).toFixed(1)}px, ${(a.y - half).toFixed(1)}px, 0)`;
      const off = drag?.asteroid !== a && blockers.some((box) => circleHitsRect(a.x, a.y, half + 6, box));
      if (off !== a.hitOff) { a.hitOff = off; a.hit.classList.toggle('is-off', off); }
    }
  }

  // ---- Loop, sizing and pausing -------------------------------------------------
  let running = false;
  let visible = true;
  let last = 0;

  function frame(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(dt, now);
    draw();
    placeHitAreas();
    requestAnimationFrame(frame);
  }
  let started = false;
  function updateRunning() {
    if (!started) return;
    const shouldRun = visible && !document.hidden && !reduceMotion;
    if (shouldRun === running) return;
    running = shouldRun;
    if (running) { last = performance.now(); requestAnimationFrame(frame); }
    else if (drag) endDrag({ pointerId: drag.id, type: 'pointercancel' });
  }

  function resize() {
    heroRect = hero.getBoundingClientRect();
    const oldW = W;
    const oldH = H;
    W = hero.clientWidth;
    H = hero.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (oldW && oldH) for (const a of asteroids) { a.x *= W / oldW; a.y *= H / oldH; }
    lastBlockerRead = 0;
    if (name.broken) layoutLetters();
    if (!running) draw();
  }

  let resizeTimer = 0;
  window.addEventListener('resize', () => { window.clearTimeout(resizeTimer); resizeTimer = window.setTimeout(resize, 120); });
  document.addEventListener('visibilitychange', updateRunning);
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; updateRunning(); }).observe(hero);

  // Seed only once the text sits where it will stay: web fonts loaded and
  // any slide-in (the CSS fallback) finished, so the clearance is measured
  // against the final boxes.
  function textSettled() {
    const slideIns = document.getAnimations?.().filter((animation) =>
      /^heroFrom/.test(animation.animationName || '') && hero.contains(animation.effect?.target)) || [];
    const loaded = document.readyState === 'complete' ? Promise.resolve()
      : new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
    const fonts = loaded.then(() => document.fonts?.ready);
    const done = Promise.all([fonts, ...slideIns.map((animation) => animation.finished.catch(() => {}))]);
    return Promise.race([done, new Promise((resolve) => window.setTimeout(resolve, 2500))])
      .then(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  }

  async function start() {
    await textSettled();
    started = true;
    resize();
    seed();
    for (const a of asteroids) a.alpha = reduceMotion ? 1 : 0; // fade in on load
    if (reduceMotion) draw(); // still asteroids, no interaction
    lastSpawn = performance.now();
    updateRunning();
  }
  // While the hero intro plays (js/hero/hero.js) the asteroids wait, so they
  // never cross the opening shot; they drift in once the scene settles.
  if (document.documentElement.classList.contains('hero-intro')) {
    document.addEventListener('hero:settled', start, { once: true });
  } else {
    start();
  }
})();
