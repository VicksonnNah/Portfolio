// The starfield background, hero parallax and comet cursor live in js/motion.js.

const year = document.getElementById('year');
if (year) year.textContent = new Date().getFullYear();

// The hero mouse tilt is now part of the depth parallax in js/motion.js.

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

// A "Back" button for pages you go into (the case studies). Coming from
// another page of this site it acts like the browser's back button, so you
// land where you were (Home, or Portfolio at the same scroll position);
// otherwise it is a plain link to the Portfolio page.
function makeBackButton() {
  const pages = { 'index.html': 'Home', '': 'Home', 'portfolio.html': 'Portfolio', 'about.html': 'About', 'contact.html': 'Contact' };
  let from = null;
  let fromPage = 'portfolio.html';
  try {
    const referrer = new URL(document.referrer);
    const page = referrer.pathname.split('/').pop();
    if (referrer.origin === location.origin && page in pages) { from = pages[page]; fromPage = page || 'index.html'; }
  } catch { /* no referrer */ }
  const back = el('a', 'back-button');
  back.href = fromPage; // what a new tab (ctrl-click) or a no-history visit opens
  back.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  back.append(el('span', '', `Back to ${from || 'Portfolio'}`));
  if (from && history.length > 1) {
    back.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // new tab etc.: follow the link
      event.preventDefault();
      history.back();
    });
  }
  return back;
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
// Home page: featured projects marquee. One row of cards drifting right to
// left and looping forever. It eases to a stop over a card, while a card has
// keyboard focus and while a finger is on it (touch users can drag the row).
// With reduced motion it is a normal row that scrolls by hand.
// ---------------------------------------------------------------------------
const marquee = document.getElementById('project-marquee');
const marqueeTrack = document.getElementById('marquee-track');
if (marquee && marqueeTrack && PROJECTS.length) {
  const SPEED = 34;          // px per second
  const EASE_TIME = 0.1;     // s; speed changes settle in about 3x this (~300 ms)
  const TOUCH_RESUME = 2500; // ms after a finger lifts before drifting again
  const CATEGORY_COLOURS = { web: '#67e8f9', ai: '#c4b5fd', devops: '#fcd34d', design: '#6ee7b7' };
  const featured = PROJECTS.filter((project) => project.featured);
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function makeMarqueeCard(project, copy) {
    const card = el('a', 'marquee-card');
    card.href = projectUrl(project);
    card.style.setProperty('--cat', CATEGORY_COLOURS[project.category] || '#67e8f9');
    const media = el('div', 'marquee-media');
    media.append(makeThumb(project));
    const body = el('div', 'marquee-body');
    body.append(el('p', 'marquee-cat', categoryLabel(project.category)));
    body.append(el('h3', '', project.name));
    body.append(el('p', 'marquee-summary', project.summary));
    card.append(media, body);
    if (copy) {
      // Loop copies: seen and clickable, but screen readers and the Tab key
      // only meet each project once.
      card.setAttribute('aria-hidden', 'true');
      card.tabIndex = -1;
    }
    return card;
  }
  const addSet = (copy) => featured.forEach((project) => marqueeTrack.append(makeMarqueeCard(project, copy)));

  if (still) {
    marquee.classList.add('is-static');
    addSet(false);
  } else {
    // Sets: [copy][originals][copy ...]. The row drifts through the
    // originals and wraps by exactly one set width, so the loop never jumps.
    addSet(true);
    addSet(false);
    addSet(true);
    let setWidth = 0;
    let offset = 0;
    let speed = SPEED;
    let hovered = false;
    let focused = false;
    let touching = false;
    let resumeAt = 0;
    let focusTarget = null;
    let visible = true;
    let frame = 0;
    let last = 0;
    let drag = null;
    let suppressClick = false;

    function measure() {
      const cards = marqueeTrack.children;
      setWidth = cards[featured.length].offsetLeft - cards[0].offsetLeft;
      // Enough trailing copies to cover the widest view.
      const sets = marqueeTrack.children.length / featured.length;
      if (setWidth && (sets - 2) * setWidth < marquee.clientWidth) addSet(true);
      if (!offset) offset = -setWidth;
      wrap();
    }
    function wrap() {
      if (!setWidth) return;
      // Shift a glide target along with the row so it is not lost on a wrap.
      while (offset <= -2 * setWidth) { offset += setWidth; if (focusTarget !== null) focusTarget += setWidth; }
      while (offset > 0) { offset -= setWidth; if (focusTarget !== null) focusTarget -= setWidth; }
    }
    function render() { marqueeTrack.style.transform = `translate3d(${offset.toFixed(2)}px, 0, 0)`; }

    function step(now) {
      frame = 0;
      const dt = Math.min(0.05, (now - (last || now)) / 1000);
      last = now;
      const paused = hovered || focused || touching || now < resumeAt;
      speed += ((paused ? 0 : SPEED) - speed) * (1 - Math.exp(-dt / EASE_TIME));
      if (focusTarget !== null) {
        offset += (focusTarget - offset) * (1 - Math.exp(-dt / 0.12));
        if (Math.abs(focusTarget - offset) < 0.5) { offset = focusTarget; focusTarget = null; }
      } else if (!drag) {
        offset -= speed * dt;
      }
      wrap();
      render();
      if (visible && !document.hidden) frame = requestAnimationFrame(step);
      else last = 0;
    }
    const start = () => { if (!frame && visible && !document.hidden) frame = requestAnimationFrame(step); };

    // Pause while the pointer is over any card (eased, not frozen).
    marqueeTrack.addEventListener('pointerover', (event) => { if (event.pointerType === 'mouse') hovered = !!event.target.closest('.marquee-card'); });
    marquee.addEventListener('pointerleave', () => { hovered = false; });

    // Keyboard: pause, and bring the focused card into view.
    marquee.addEventListener('focusin', (event) => {
      focused = true;
      marquee.scrollLeft = 0; // the browser may scroll the clipped row itself; the transform does that job
      const card = event.target.closest('.marquee-card');
      if (!card) return;
      const pad = Math.max(24, (marquee.clientWidth - card.offsetWidth) / 2);
      focusTarget = Math.min(0, Math.max(-(marqueeTrack.scrollWidth - marquee.clientWidth), pad - card.offsetLeft));
      start();
    });
    marquee.addEventListener('focusout', (event) => { if (!marquee.contains(event.relatedTarget)) focused = false; });

    // Touch and pen: drag the row by hand, with a little momentum.
    marquee.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse') return;
      touching = true;
      focusTarget = null;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, startOffset: offset, moved: 0, lastX: event.clientX, lastT: event.timeStamp, v: 0, horizontal: null };
    });
    marquee.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (drag.horizontal === null && Math.abs(dx) + Math.abs(dy) > 6) drag.horizontal = Math.abs(dx) > Math.abs(dy);
      if (!drag.horizontal) return; // vertical swipe: let the page scroll
      drag.moved = Math.max(drag.moved, Math.abs(dx));
      offset = drag.startOffset + dx;
      const dt = Math.max(1, event.timeStamp - drag.lastT);
      drag.v = (event.clientX - drag.lastX) / dt; // px per ms
      drag.lastX = event.clientX; drag.lastT = event.timeStamp;
      wrap();
      // Keep the start point consistent after a wrap.
      drag.startOffset = offset - dx;
      render();
    });
    const endDrag = (event) => {
      if (!drag || event.pointerId !== drag.id) return;
      if (drag.moved > 8) suppressClick = true;
      // A flick carries on a little: aim ahead and let the focus easing glide there.
      if (drag.horizontal && Math.abs(drag.v) > 0.2) focusTarget = offset + drag.v * 260;
      drag = null;
      touching = false;
      resumeAt = performance.now() + TOUCH_RESUME;
      start();
    };
    marquee.addEventListener('pointerup', endDrag);
    marquee.addEventListener('pointercancel', endDrag);
    marquee.addEventListener('click', (event) => {
      if (suppressClick) { event.preventDefault(); suppressClick = false; }
    }, true);

    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; start(); }).observe(marquee);
    document.addEventListener('visibilitychange', start);
    let resizeTimer = 0;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => { const ratio = setWidth ? offset / setWidth : 0; measure(); offset = ratio * setWidth; wrap(); render(); }, 150); });
    measure();
    render();
    // Card widths depend on web fonts; measure again once they have loaded.
    document.fonts?.ready.then(() => { measure(); render(); });
    start();
  }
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

    const topbar = el('div', 'case-topbar');
    topbar.append(makeBackButton(), crumb);
    caseRoot.append(topbar, hero);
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
