// Home hero: the cinematic intro, then the settled interactive scene.
//
// Modes
// - Intro (html.hero-intro, decided in <head>): once per browser session. The
//   scene plays one continuous take; the text slides in as the hands touch.
//   Any click, scroll, key or tap skips to the settled state.
// - Settled: later visits in the session. The scene fades up over the still.
// - Reduced motion: one still frame of the settled scene, nothing moves.
// - No WebGL: the intro video (or the still) with the CSS text animation.
// - Data saver, 2G or a very low-end device: the still, no 3D at all.
//
// three.js and GSAP load from a CDN (exact versions) after the first paint.
// The text is never left half hidden: every path ends by clearing the intro
// state, and <head> has a timer that shows the text if this file never runs.

import { TIMING } from './scene.js';
import { TEXT, addTextIn, addHudIn } from './text-timeline.js';

const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js';
const GSAP_URL = 'https://cdn.jsdelivr.net/npm/gsap@3.15.0/index.js';
const LOAD_TIMEOUT = 4500;   // ms: if the scene isn't ready by then, skip the intro
const VIDEO_URL = 'assets/hero/hero-intro.mp4';

window.__heroIntroStarted = true;
const root = document.documentElement;
const hero = document.querySelector('.hero');
const stage = hero?.querySelector('.hero-stage');
const slot = hero?.querySelector('.hero-hands');

if (hero && stage && slot) init();

function init() {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const narrow = () => window.innerWidth < 768;
  const conn = navigator.connection || {};
  const lowEnd = !!(conn.saveData || /2g/.test(conn.effectiveType || '')
    || (navigator.deviceMemory && navigator.deviceMemory <= 2)
    || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2));
  let intro = root.classList.contains('hero-intro');

  const left = [...hero.querySelectorAll('.hero-left > *')].slice(0, 3);
  const right = [...hero.querySelectorAll('.hero-right > *')];
  const hud = {
    brackets: [...hero.querySelectorAll('.hud-bracket')],
    lines: [...hero.querySelectorAll('.hud-line, .hero-credit')],
    reticle: hero.querySelector('.hero-reticle'),
  };
  const skipButton = hero.querySelector('.hero-skip');
  const SKIP_EVENTS = ['pointerdown', 'wheel', 'keydown', 'touchstart'];
  let skipHandler = null;

  startClock();

  // ---- Ending the intro (every path comes through here) --------------------
  let settledOnce = false;
  function settle() {
    if (settledOnce) return;
    settledOnce = true;
    root.classList.remove('hero-intro');
    removeSkipListeners();
    document.dispatchEvent(new CustomEvent('hero:settled'));
  }
  // Without the scene: the CSS slide-in, on the same beat if we can.
  function cssText(delay = 0) {
    window.setTimeout(() => {
      root.classList.add('hero-text-css');
      settle();
    }, delay);
  }

  // The still under the scene (hidden by html.hero-scene while the scene
  // loads): shown whenever the scene can't run, fails or is slow.
  const showPoster = () => root.classList.remove('hero-scene');

  if (lowEnd) {
    showPoster();
    if (intro) cssText();
    return;
  }
  if (!hasWebGL()) {
    showPoster();
    if (intro) playVideo();
    return;
  }

  // ---- The scene -------------------------------------------------------------
  let scene = null;
  let canvas = null;
  let start = 0;          // performance.now() at t = 0
  let raf = 0;
  let onScreen = true;
  let playing = false;    // the intro is running
  let timeline = null;    // GSAP text timeline (intro only)
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };

  function layout() {
    const box = hero.getBoundingClientRect();
    const hands = slot.getBoundingClientRect();
    return { width: box.width, height: box.height, hands: { x: hands.left - box.left, y: hands.top - box.top, w: hands.width, h: hands.height } };
  }

  async function load() {
    const [THREE, { createHeroScene }, gsapModule] = await Promise.all([
      import(THREE_URL),
      import('./scene.js'),
      intro && !reduce ? import(GSAP_URL).catch(() => null) : Promise.resolve(null),
    ]);
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    stage.append(canvas);
    const small = narrow();
    const s = await createHeroScene(THREE, canvas, {
      textureBase: 'assets/hero/',
      quality: small ? '1k' : '2k',
      pixelRatio: Math.min(window.devicePixelRatio || 1, small ? 1.5 : 2),
      stars: small ? 1500 : 2600,
      handPoints: small ? 1600 : 2600,
      handCell: small ? 0.15 : 0.12,
      layout,
    });
    return { scene: s, gsap: gsapModule?.gsap || gsapModule?.default || null };
  }

  // Wait for the first paint, then fetch the 3D code.
  const loading = new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0))).then(load);
  const posterTimer = window.setTimeout(showPoster, LOAD_TIMEOUT);
  loading.then(() => window.clearTimeout(posterTimer), showPoster);

  if (intro && !reduce) {
    const timer = window.setTimeout(() => { intro = false; cssText(); }, LOAD_TIMEOUT);
    // A key, click or scroll while it loads also skips to the end.
    addSkipListeners(() => { window.clearTimeout(timer); intro = false; cssText(); });
    loading.then(({ scene: s, gsap }) => {
      scene = s;
      if (intro) {
        window.clearTimeout(timer);
        playIntro(gsap);
      } else {
        showSettled();
      }
    }).catch(() => { window.clearTimeout(timer); if (intro) { intro = false; cssText(); } canvas?.remove(); });
  } else {
    loading.then(({ scene: s }) => { scene = s; showSettled(); }).catch(() => canvas?.remove());
  }

  // ---- Intro -----------------------------------------------------------------
  function playIntro(gsap) {
    playing = true;
    start = performance.now();
    if (gsap) {
      timeline = gsap.timeline({ paused: true });
      addHudIn(timeline, hud);
      addTextIn(timeline, { left, right }, TEXT.start);
    }
    removeSkipListeners();
    addSkipListeners(skip);
    canvas.classList.add('is-live');
    loop();
  }

  function skip() {
    if (!playing) return;
    start = performance.now() - TIMING.settled * 1000;
    finishIntro();
  }

  function finishIntro() {
    playing = false;
    if (timeline) {
      timeline.progress(1);
      // Hand the elements back to CSS (hover lifts, the asteroid game).
      timeline.getChildren(true, true, false).forEach((tween) => tween.targets().forEach((el) => { el.style.cssText = ''; }));
      timeline.kill();
      timeline = null;
    } else {
      root.classList.add('hero-text-css');
    }
    settle();
  }

  // ---- Settled ----------------------------------------------------------------
  function showSettled() {
    start = performance.now() - TIMING.settled * 1000;
    canvas.classList.add('is-live');
    if (reduce) {
      scene.renderAt(TIMING.settled);
      return;
    }
    loop();
  }

  // ---- Frame loop --------------------------------------------------------------
  function loop() {
    if (!raf && onScreen && !document.hidden && scene && !reduce) raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0;
    const t = (now - start) / 1000;
    // Ease the pointer for the camera and the hands.
    pointer.x += (pointer.tx - pointer.x) * 0.06;
    pointer.y += (pointer.ty - pointer.y) * 0.06;
    scene.setPointer(pointer.x, pointer.y);
    scene.renderAt(t);
    if (playing) {
      if (timeline) timeline.time(Math.min(t, timeline.duration()));
      else if (t >= TEXT.start) root.classList.add('hero-text-css');
      if (t >= TIMING.settled) finishIntro();
    }
    loop();
  }

  // Pause when the hero is off screen or the tab is hidden.
  new IntersectionObserver(([entry]) => {
    onScreen = entry.isIntersecting;
    if (!onScreen && playing) skip();
    loop();
  }).observe(hero);
  document.addEventListener('visibilitychange', loop);

  if (window.matchMedia('(pointer: fine)').matches && !reduce) {
    window.addEventListener('pointermove', (event) => {
      const box = hero.getBoundingClientRect();
      const inside = event.clientY >= box.top && event.clientY <= box.bottom;
      pointer.tx = inside ? (event.clientX - box.left) / box.width * 2 - 1 : 0;
      pointer.ty = inside ? (event.clientY - box.top) / box.height * 2 - 1 : 0;
    }, { passive: true });
  }

  let resizeTimer = 0;
  new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!scene) return;
      scene.resize();
      if (reduce) scene.renderAt(TIMING.settled);
    }, 80);
  }).observe(hero);

  // Free the GPU when leaving the page; rebuild (settled) if it comes back
  // from the back/forward cache.
  window.addEventListener('pagehide', () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (playing) finishIntro();
    scene?.dispose();
    scene = null;
    canvas?.remove();
  });
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted || scene) return;
    load().then(({ scene: s }) => { scene = s; showSettled(); }).catch(() => { canvas?.remove(); showPoster(); });
  });

  // ---- No WebGL: the rendered intro video, text in CSS on the same beat --------
  function playVideo() {
    const video = document.createElement('video');
    Object.assign(video, { muted: true, playsInline: true, autoplay: true, preload: 'auto' });
    video.className = 'hero-video';
    video.setAttribute('aria-hidden', 'true');
    video.poster = hero.querySelector('.hero-poster')?.currentSrc || '';
    video.src = VIDEO_URL;
    stage.append(video);
    let shown = false;
    const show = () => { if (!shown) { shown = true; cssText(); } };
    video.addEventListener('timeupdate', () => { if (video.currentTime >= TEXT.start) show(); });
    video.addEventListener('ended', show);
    video.addEventListener('error', () => { video.remove(); show(); });
    window.setTimeout(show, (TEXT.start + 3) * 1000); // never wait on a stalled video
    addSkipListeners(() => {
      if (video.duration) video.currentTime = video.duration;
      show();
    });
  }

  // ---- Skip on any input --------------------------------------------------------
  function addSkipListeners(handler) {
    skipHandler = () => handler();
    for (const type of SKIP_EVENTS) window.addEventListener(type, skipHandler, { passive: true, capture: true });
    window.addEventListener('scroll', skipHandler, { passive: true });
    skipButton?.addEventListener('click', skipHandler);
  }
  function removeSkipListeners() {
    if (!skipHandler) return;
    for (const type of SKIP_EVENTS) window.removeEventListener(type, skipHandler, { capture: true });
    window.removeEventListener('scroll', skipHandler);
    skipButton?.removeEventListener('click', skipHandler);
    skipHandler = null;
  }
}

// ---- HUD clock: UTC, ticking once a second while the hero is on screen --------
function startClock() {
  const out = hero.querySelector('[data-utc]');
  if (!out) return;
  const tick = () => { out.textContent = new Date().toISOString().slice(11, 19); };
  tick();
  let timer = 0;
  const run = (on) => {
    window.clearInterval(timer);
    if (on) { tick(); timer = window.setInterval(tick, 1000); }
  };
  let visible = true;
  new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; run(visible && !document.hidden); }).observe(hero);
  document.addEventListener('visibilitychange', () => run(visible && !document.hidden));
}

function hasWebGL() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
