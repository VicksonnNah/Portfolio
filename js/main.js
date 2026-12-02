// Animated starfield background.
(() => {
  const canvas = document.getElementById('stars');
  if (!canvas) return;
  const context = canvas.getContext('2d');
  let width = 0;
  let height = 0;
  let ratio = 1;
  let stars = [];

  function resize() {
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    stars = Array.from({ length: Math.min(180, Math.floor(width * height / 7500)) }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: Math.random() * 1.4 + 0.25,
      speed: Math.random() * 0.26 + 0.04,
      alpha: Math.random() * 0.7 + 0.2,
    }));
  }

  function draw() {
    context.clearRect(0, 0, width, height);
    for (const star of stars) {
      star.y -= star.speed;
      if (star.y < 0) {
        star.y = height;
        star.x = Math.random() * width;
      }
      context.globalAlpha = star.alpha * (0.65 + 0.35 * Math.sin(Date.now() * 0.001 + star.x));
      context.fillStyle = '#b9f5ff';
      context.beginPath();
      context.arc(star.x, star.y, star.radius, 0, Math.PI * 2);
      context.fill();
    }
    context.globalAlpha = 1;
    requestAnimationFrame(draw);
  }

  window.addEventListener('resize', resize);
  resize();
  draw();
})();

const year = document.getElementById('year');
if (year) year.textContent = new Date().getFullYear();

// Cursor tilt and glow on the hero banner.
const hero = document.querySelector('.hero');
const heroTitle = hero?.querySelector('h1');
// Build the hero name from glowing pixels, then disperse those pixels as the
// visitor scrolls away from the opening screen.
const pixelCanvas = document.getElementById('title-pixels');
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
if (hero && heroTitle && pixelCanvas && !reduceMotion) {
  const ctx = pixelCanvas.getContext('2d');
  const sample = document.createElement('canvas');
  const sampleCtx = sample.getContext('2d', { willReadFrequently: true });
  let particles = [];
  let introStart = performance.now();
  let framePending = false;

  function buildPixels() {
    const bounds = heroTitle.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    pixelCanvas.width = Math.ceil(bounds.width * dpr);
    pixelCanvas.height = Math.ceil(bounds.height * dpr);
    pixelCanvas.style.width = `${bounds.width}px`;
    pixelCanvas.style.height = `${bounds.height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sample.width = Math.ceil(bounds.width);
    sample.height = Math.ceil(bounds.height);
    const style = getComputedStyle(heroTitle);
    sampleCtx.clearRect(0, 0, sample.width, sample.height);
    sampleCtx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    sampleCtx.textBaseline = 'top';
    sampleCtx.fillStyle = '#fff';
    sampleCtx.fillText('Vickson Nah', 0, 0);
    const pixels = sampleCtx.getImageData(0, 0, sample.width, sample.height).data;
    particles = [];
    const step = 3;
    for (let y = 0; y < sample.height; y += step) for (let x = 0; x < sample.width; x += step) {
      if (pixels[(y * sample.width + x) * 4 + 3] > 100) {
        // Keep the starting cloud inside the canvas. Scattering particles far
        // beyond its bounds clipped almost all of them, making the effect hard
        // to see on initial load.
        particles.push({ x, y, size: 1 + Math.random() * 1.2, delay: Math.random() * .2,
          sx: Math.random() * bounds.width, sy: Math.random() * bounds.height });
      }
    }
    heroTitle.classList.add('pixel-active');
    drawPixels();
  }

  function drawPixels() {
    framePending = false;
    const bounds = hero.getBoundingClientRect();
    const scrollProgress = Math.max(0, Math.min(1, -bounds.top / (bounds.height * .3)));
    const introProgress = Math.min(1, (performance.now() - introStart) / 1500);
    const formation = 1 - Math.max(scrollProgress, 1 - introProgress);
    const ease = formation * formation * (3 - 2 * formation);
    // Once the particles have formed the name, fade in the solid, readable title.
    heroTitle.classList.toggle('pixel-formed', ease > 0.97);
    ctx.clearRect(0, 0, pixelCanvas.width, pixelCanvas.height);
    for (const p of particles) {
      const scattered = Math.max(0, Math.min(1, (1 - ease - p.delay) / (1 - p.delay)));
      const x = p.x + (p.sx - p.x) * scattered;
      const y = p.y + (p.sy - p.y) * scattered + scrollProgress * (14 + p.delay * 30);
      ctx.globalAlpha = Math.max(0, 1 - scattered) * (1 - scrollProgress * .75);
      ctx.fillStyle = p.delay < .34 ? '#a5f3fc' : '#c4b5fd';
      ctx.shadowColor = '#22d3ee';
      ctx.shadowBlur = 7;
      ctx.fillRect(x, y, p.size, p.size);
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    if (scrollProgress < 1 || introProgress < 1) requestAnimationFrame(() => { framePending = false; drawPixels(); });
  }

  function requestPixelFrame() {
    if (!framePending) { framePending = true; requestAnimationFrame(drawPixels); }
  }
  window.addEventListener('scroll', requestPixelFrame, { passive: true });
  window.addEventListener('resize', buildPixels);
  buildPixels();
  if (document.fonts?.ready) document.fonts.ready.then(() => {
    introStart = performance.now();
    buildPixels();
  });
}
if (hero && heroTitle) {
  hero.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') return;
    const bounds = hero.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    const rotateY = x * 8;
    const rotateX = y * -6;
    heroTitle.style.transform = `perspective(800px) rotateY(${rotateY}deg) rotateX(${rotateX}deg)`;
    hero.style.setProperty('--scene-tilt-y', `${x * -1.4}deg`);
    hero.style.setProperty('--scene-tilt-x', `${y * 1.1}deg`);
    hero.style.setProperty('--mx', `${event.clientX - bounds.left}px`);
    hero.style.setProperty('--my', `${event.clientY - bounds.top}px`);
  });
  hero.addEventListener('pointerleave', () => {
    heroTitle.style.transform = '';
    hero.style.removeProperty('--scene-tilt-x');
    hero.style.removeProperty('--scene-tilt-y');
  });
}

// Copy contact details.
document.querySelectorAll('.copy').forEach((button) => {
  button.addEventListener('click', async () => {
    const output = document.getElementById('copy-status');
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      output.textContent = 'Copied to clipboard.';
    } catch {
      output.textContent = `Clipboard unavailable. Select and copy: ${button.dataset.copy}`;
    }
  });
});

// ---------------------------------------------------------------------------
// Site navigation: mobile menu and the Portfolio dropdown.
// ---------------------------------------------------------------------------
const navToggle = document.querySelector('.nav-toggle');
const navLinks = document.getElementById('nav-links');
navToggle?.addEventListener('click', () => {
  const open = navToggle.getAttribute('aria-expanded') !== 'true';
  navToggle.setAttribute('aria-expanded', String(open));
  navLinks?.classList.toggle('is-open', open);
});
document.querySelectorAll('.nav-dropdown').forEach((dropdown) => {
  const trigger = dropdown.querySelector('.dropdown-toggle');
  trigger?.addEventListener('click', () => {
    const open = trigger.getAttribute('aria-expanded') !== 'true';
    trigger.setAttribute('aria-expanded', String(open));
    dropdown.classList.toggle('is-open', open);
  });
  dropdown.addEventListener('focusout', (event) => {
    if (!dropdown.contains(event.relatedTarget)) {
      trigger?.setAttribute('aria-expanded', 'false');
      dropdown.classList.remove('is-open');
    }
  });
  dropdown.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      trigger?.setAttribute('aria-expanded', 'false');
      dropdown.classList.remove('is-open');
      trigger?.focus();
    }
  });
  document.addEventListener('click', (event) => {
    if (!dropdown.contains(event.target)) {
      trigger?.setAttribute('aria-expanded', 'false');
      dropdown.classList.remove('is-open');
    }
  });
});

// ---------------------------------------------------------------------------
// Shared helpers for project data.
// ---------------------------------------------------------------------------
const PROJECTS = window.PORTFOLIO_PROJECTS || [];
const CATEGORIES = window.PORTFOLIO_CATEGORIES || [];
const categoryLabel = (id) => CATEGORIES.find((category) => category.id === id)?.label || '';
const projectUrl = (project) => `project.html?id=${encodeURIComponent(project.id)}`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// A project's cover image, or a designed placeholder when there is no screenshot.
function makeThumb(project, eager = false) {
  const thumb = el('div', `work-thumb${project.cover ? '' : ` work-thumb-graphic thumb-${project.theme || 'default'}`}`);
  if (project.cover) {
    const img = el('img');
    img.src = project.cover;
    img.alt = '';
    img.loading = eager ? 'eager' : 'lazy';
    img.decoding = 'async';
    thumb.append(img);
  } else {
    if (project.logo) {
      const logo = el('img', 'thumb-logo');
      logo.src = project.logo;
      logo.alt = '';
      thumb.append(logo);
    }
    thumb.append(el('strong', 'tech', project.thumbLabel || project.name));
    if (project.thumbSub) thumb.append(el('span', 'thumb-sub', project.thumbSub));
  }
  if (project.status) thumb.append(el('span', 'status-badge', project.status));
  return thumb;
}

function makeWorkCard(project) {
  const card = el('a', 'work-card panel');
  card.href = projectUrl(project);
  card.append(makeThumb(project));
  const body = el('div', 'work-card-body');
  body.append(el('p', 'tech work-card-kicker', categoryLabel(project.category)));
  body.append(el('h3', '', project.name));
  body.append(el('p', 'work-card-summary', project.summary));
  const tags = el('div', 'project-tags');
  project.tools.slice(0, 3).forEach((tool) => tags.append(el('span', '', tool)));
  body.append(tags);
  body.append(el('span', 'project-read-more', 'View case study →'));
  card.append(body);
  return card;
}

// ---------------------------------------------------------------------------
// Home page: featured project carousel.
// ---------------------------------------------------------------------------
const carousel = document.getElementById('project-carousel');
const track = document.getElementById('repos');
const dots = document.getElementById('carousel-dots');
if (carousel && track && dots && PROJECTS.length) {
  const featured = PROJECTS.filter((project) => project.featured);
  const slides = [...featured, { id: '__all', name: 'See all my work', summary: `${PROJECTS.length} projects across ${CATEGORIES.length} categories.`, tools: [] }];
  let active = 0;
  let hovered = false;
  let focused = false;
  let pointerStartX = null;
  let suppressClick = false;

  slides.forEach((project, index) => {
    const slide = el('article', 'project-slide panel');
    slide.setAttribute('role', 'group');
    slide.setAttribute('aria-roledescription', 'slide');
    slide.setAttribute('aria-label', `${index + 1} of ${slides.length}`);
    const link = el('a', 'project-open');
    if (project.id === '__all') {
      link.href = 'portfolio.html';
      const thumb = el('div', 'work-thumb work-thumb-graphic thumb-default');
      thumb.append(el('strong', 'tech', 'All work'), el('span', 'thumb-sub', CATEGORIES.map((c) => c.label).join(' · ')));
      link.append(thumb);
    } else {
      link.href = projectUrl(project);
      link.append(makeThumb(project, index === 0));
    }
    const copy = el('div', 'project-card-copy');
    copy.append(el('p', 'tech project-language', project.id === '__all' ? 'PORTFOLIO' : categoryLabel(project.category)));
    copy.append(el('h3', '', project.name));
    copy.append(el('p', '', project.summary));
    copy.append(el('span', 'project-read-more', project.id === '__all' ? 'Open portfolio →' : 'View case study →'));
    link.append(copy);
    link.addEventListener('click', (event) => {
      if (suppressClick || !slide.classList.contains('slide-active')) {
        event.preventDefault();
        if (!suppressClick) { active = index; update(); }
      }
      suppressClick = false;
    });
    slide.append(link);
    track.append(slide);

    const dot = el('button', 'carousel-dot');
    dot.type = 'button';
    dot.setAttribute('aria-label', `Show ${project.name}`);
    dot.addEventListener('click', () => { active = index; update(); });
    dots.append(dot);
  });

  function update() {
    const count = slides.length;
    const prev = (active - 1 + count) % count;
    const next = (active + 1) % count;
    [...track.children].forEach((slide, index) => {
      slide.classList.remove('slide-active', 'slide-prev', 'slide-next', 'slide-hidden', 'slide-hidden-right');
      const visible = index === active || index === prev || index === next;
      if (index === active) slide.classList.add('slide-active');
      else if (index === prev) slide.classList.add('slide-prev');
      else if (index === next) slide.classList.add('slide-next');
      else {
        slide.classList.add('slide-hidden');
        if ((index - active + count) % count < count / 2) slide.classList.add('slide-hidden-right');
      }
      slide.inert = !visible;
      if (visible) slide.removeAttribute('aria-hidden'); else slide.setAttribute('aria-hidden', 'true');
      const link = slide.querySelector('a');
      if (link) link.tabIndex = index === active ? 0 : -1;
    });
    [...dots.children].forEach((dot, index) => dot.classList.toggle('is-active', index === active));
  }
  const step = (direction) => { active = (active + direction + slides.length) % slides.length; update(); };

  carousel.querySelector('.carousel-prev')?.addEventListener('click', () => step(-1));
  carousel.querySelector('.carousel-next')?.addEventListener('click', () => step(1));
  carousel.addEventListener('mouseenter', () => { hovered = true; });
  carousel.addEventListener('mouseleave', () => { hovered = false; });
  carousel.addEventListener('focusin', () => { focused = true; });
  carousel.addEventListener('focusout', (event) => { if (!carousel.contains(event.relatedTarget)) focused = false; });
  carousel.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1); }
    if (event.key === 'ArrowRight') { event.preventDefault(); step(1); }
  });
  carousel.addEventListener('pointerdown', (event) => { pointerStartX = event.pointerType === 'mouse' ? null : event.clientX; });
  carousel.addEventListener('pointerup', (event) => {
    if (pointerStartX === null) return;
    const distance = event.clientX - pointerStartX;
    if (Math.abs(distance) > 45) { suppressClick = true; step(distance < 0 ? 1 : -1); }
    pointerStartX = null;
  });
  update();
  window.setInterval(() => {
    if (!hovered && !focused && !document.hidden && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) step(1);
  }, 5500);
}

// Home page: category tiles with project counts.
document.querySelectorAll('[data-category-count]').forEach((node) => {
  const count = PROJECTS.filter((project) => project.category === node.dataset.categoryCount).length;
  node.textContent = `${count} project${count === 1 ? '' : 's'}`;
});

// ---------------------------------------------------------------------------
// Portfolio page: category sections with a filter.
// ---------------------------------------------------------------------------
const workRoot = document.getElementById('work-sections');
if (workRoot) {
  const filters = document.getElementById('work-filters');
  const sections = [];
  CATEGORIES.forEach((category) => {
    const items = PROJECTS.filter((project) => project.category === category.id);
    if (!items.length) return;
    const section = el('section', 'work-section');
    section.id = category.id;
    section.setAttribute('aria-labelledby', `${category.id}-title`);
    const header = el('div', 'work-section-head');
    const title = el('h2', 'section-title', category.label);
    title.id = `${category.id}-title`;
    header.append(title, el('p', 'section-intro', `${category.blurb} ${items.length} project${items.length === 1 ? '' : 's'}.`));
    const grid = el('div', 'work-grid');
    items.forEach((project) => grid.append(makeWorkCard(project)));
    section.append(header, grid);
    workRoot.append(section);
    sections.push(section);
  });

  const buttons = [];
  const addFilter = (id, label) => {
    const button = el('button', 'filter-chip', label);
    button.type = 'button';
    button.dataset.filter = id;
    button.addEventListener('click', () => applyFilter(id, true));
    filters?.append(button);
    buttons.push(button);
  };
  addFilter('all', `All (${PROJECTS.length})`);
  CATEGORIES.forEach((category) => addFilter(category.id, category.label));

  function applyFilter(id, updateHash) {
    const valid = id === 'all' || sections.some((section) => section.id === id);
    const filter = valid ? id : 'all';
    sections.forEach((section) => { section.hidden = filter !== 'all' && section.id !== filter; });
    buttons.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.filter === filter)));
    if (updateHash) history.replaceState(null, '', filter === 'all' ? 'portfolio.html' : `#${filter}`);
  }
  const fromHash = () => applyFilter(location.hash.slice(1) || 'all', false);
  window.addEventListener('hashchange', fromHash);
  fromHash();
}

// ---------------------------------------------------------------------------
// Project page: case study rendered from the project data.
// ---------------------------------------------------------------------------
const caseRoot = document.getElementById('case-study');
if (caseRoot) {
  const id = new URLSearchParams(location.search).get('id');
  const index = PROJECTS.findIndex((project) => project.id === id);
  const project = PROJECTS[index];
  if (!project) {
    caseRoot.append(el('h1', 'section-title', 'Project not found'));
    const back = el('a', 'project-link', '← Back to portfolio');
    back.href = 'portfolio.html';
    caseRoot.append(back);
  } else {
    document.title = `${project.name} | Vickson Nah`;
    const crumb = el('nav', 'breadcrumb');
    crumb.setAttribute('aria-label', 'Breadcrumb');
    const toPortfolio = el('a', '', 'Portfolio');
    toPortfolio.href = 'portfolio.html';
    const toCategory = el('a', '', categoryLabel(project.category));
    toCategory.href = `portfolio.html#${project.category}`;
    crumb.append(toPortfolio, el('span', '', ' / '), toCategory, el('span', '', ' / '), el('span', '', project.name));

    const hero = el('header', 'case-hero');
    const heroCopy = el('div', 'case-hero-copy');
    heroCopy.append(el('p', 'tech section-kicker', categoryLabel(project.category)));
    heroCopy.append(el('h1', 'case-title', project.name));
    heroCopy.append(el('p', 'case-summary', project.summary));
    const facts = el('dl', 'case-facts');
    [['Context', project.context], ['My role', project.role], ['Status', project.status || 'Completed']].forEach(([term, value]) => {
      if (!value) return;
      const row = el('div');
      row.append(el('dt', '', term), el('dd', '', value));
      facts.append(row);
    });
    heroCopy.append(facts);
    const actions = el('div', 'case-actions');
    project.links.forEach((link) => {
      const a = el('a', 'project-link', `${link.label} ↗`);
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noreferrer';
      actions.append(a);
    });
    if (project.note) actions.append(el('p', 'case-note', project.note));
    heroCopy.append(actions);
    hero.append(heroCopy, makeThumb(project, true));

    const body = el('div', 'case-body');
    const section = (title, ...content) => {
      const block = el('section', 'case-section panel');
      block.append(el('h2', '', title), ...content);
      body.append(block);
      return block;
    };
    const list = (items) => { const ul = el('ul'); items.forEach((item) => ul.append(el('li', '', item))); return ul; };

    section('The problem', el('p', '', project.problem));
    section('Overview', el('p', '', project.overview));
    if (project.pipeline) {
      const flow = el('ol', 'pipeline');
      project.pipeline.forEach((stepName) => flow.append(el('li', '', stepName)));
      section('Pipeline', flow);
    }
    section('How I approached it', list(project.approach));
    if (project.testTable) {
      const table = el('table', 'test-table');
      const head = el('thead');
      const headRow = el('tr');
      ['Test case', 'Scenario', 'Result'].forEach((h) => headRow.append(el('th', '', h)));
      head.append(headRow);
      const tbody = el('tbody');
      project.testTable.forEach(([caseId, scenario, result]) => {
        const row = el('tr');
        row.append(el('td', 'tech', caseId), el('td', '', scenario), el('td', result === 'Passed' ? 'pass' : 'fail', result));
        tbody.append(row);
      });
      table.append(head, tbody);
      const wrap = el('div', 'table-wrap');
      wrap.append(table);
      section('Test results', wrap);
    }
    const challengeList = el('div', 'challenges');
    project.challenges.forEach((challenge) => {
      const item = el('div', 'challenge');
      item.append(el('p', 'challenge-issue', challenge.issue), el('p', 'challenge-fix', challenge.fix));
      challengeList.append(item);
    });
    section('Challenges & how I solved them', challengeList);
    section('Outcome', el('p', '', project.outcome));

    const skills = el('div', 'case-skills');
    const skillGroup = (label, items) => {
      const group = el('div');
      group.append(el('h3', 'tech', label));
      const tags = el('div', 'project-tags');
      items.forEach((item) => tags.append(el('span', '', item)));
      group.append(tags);
      return group;
    };
    skills.append(skillGroup('Skills', project.skills), skillGroup('Tools & technologies', project.tools));
    section('Skills used', skills);
    if (project.references?.length) section('References', list(project.references));

    caseRoot.append(crumb, hero);
    if (project.gallery.length) {
      const gallery = el('section', 'case-gallery');
      gallery.setAttribute('aria-label', 'Screenshots');
      gallery.append(el('h2', 'section-title', 'Screens & artwork'));
      const grid = el('div', 'gallery-grid');
      project.gallery.forEach((shot, shotIndex) => {
        const figure = el('figure');
        const button = el('button', 'gallery-item');
        button.type = 'button';
        button.setAttribute('aria-label', `Enlarge: ${shot.caption}`);
        const img = el('img');
        img.src = shot.src;
        img.alt = shot.caption;
        img.loading = 'lazy';
        button.append(img);
        button.addEventListener('click', () => openLightbox(project.gallery, shotIndex));
        figure.append(button, el('figcaption', '', shot.caption));
        grid.append(figure);
      });
      gallery.append(grid);
      caseRoot.append(gallery);
    }
    caseRoot.append(body);

    const pager = el('nav', 'case-pager');
    pager.setAttribute('aria-label', 'More projects');
    const prev = PROJECTS[(index - 1 + PROJECTS.length) % PROJECTS.length];
    const next = PROJECTS[(index + 1) % PROJECTS.length];
    [[prev, '← Previous'], [next, 'Next →']].forEach(([target, label]) => {
      const a = el('a', 'panel pager-link');
      a.href = projectUrl(target);
      a.append(el('span', 'tech', label), el('strong', '', target.name));
      pager.append(a);
    });
    caseRoot.append(pager);
  }
}

// Lightbox for project galleries.
const lightbox = document.getElementById('lightbox');
let lightboxItems = [];
let lightboxIndex = 0;
function showLightbox() {
  const item = lightboxItems[lightboxIndex];
  lightbox.querySelector('img').src = item.src;
  lightbox.querySelector('img').alt = item.caption;
  lightbox.querySelector('figcaption').textContent = `${item.caption} (${lightboxIndex + 1} of ${lightboxItems.length})`;
}
function openLightbox(items, index) {
  if (!lightbox) return;
  lightboxItems = items;
  lightboxIndex = index;
  showLightbox();
  lightbox.showModal();
}
if (lightbox) {
  const move = (direction) => { lightboxIndex = (lightboxIndex + direction + lightboxItems.length) % lightboxItems.length; showLightbox(); };
  lightbox.querySelector('.lightbox-close')?.addEventListener('click', () => lightbox.close());
  lightbox.querySelector('.lightbox-prev')?.addEventListener('click', () => move(-1));
  lightbox.querySelector('.lightbox-next')?.addEventListener('click', () => move(1));
  lightbox.addEventListener('click', (event) => { if (event.target === lightbox) lightbox.close(); });
  lightbox.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft') move(-1);
    if (event.key === 'ArrowRight') move(1);
  });
}

// ---------------------------------------------------------------------------
// About page: show the profile photo if one has been added, else initials.
// ---------------------------------------------------------------------------
document.querySelectorAll('.profile-photo img').forEach((img) => {
  const fallback = () => img.closest('.profile-photo')?.classList.add('no-photo');
  if (img.complete && img.naturalWidth === 0) fallback();
  img.addEventListener('error', fallback);
});

// Contact page: confirmation after the form service redirects back.
const sentNotice = document.getElementById('form-sent');
if (sentNotice && new URLSearchParams(location.search).has('sent')) sentNotice.hidden = false;
